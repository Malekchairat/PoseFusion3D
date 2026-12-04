"""Multimodal SMPL fitting: partial depth point cloud + 2D RGB keypoints.

Energy minimised over (betas, global_orient, body_pose, transl):

  E = w_d   * mean_i rho( d(p_i, M) )              depth: scan -> model (every observed point)
    + w_m   * mean_v rho( d(v, P) ) [v visible]    depth: model -> scan (vertices facing the sensor)
    + w_2d  * mean_j c_j rho( ||pi(J_j) - x_j||^2 ) RGB: reprojection of the 3D joints
                                                     onto the detected 2D keypoints
    + w_p   * ||theta||^2                          pose regularisation
    + w_a   * sum relu(-s_k * theta_k)^2           joint limits (knees / elbows)
    + w_b   * ||beta||^2                           shape regularisation

rho is the Geman-McClure robust function, which caps the influence of outliers
and of points with no counterpart (occlusions). The depth terms constrain the
surface where it is seen; the 2D term constrains the joints, including limbs
whose surface is hidden or poorly sampled. Optimisation runs in three stages,
from coarse (rigid) to fine.
"""
import time
from dataclasses import dataclass, field, replace

import numpy as np
import torch
from scipy.spatial import cKDTree

from .synth import sample_pose

# (body_pose index, sign): bending direction of knees and elbows, as in SMPLify
_ANGLE_LIMITS = [((4 - 1) * 3 + 0, 1.0),    # left knee  x >= 0
                 ((5 - 1) * 3 + 0, 1.0),    # right knee x >= 0
                 ((18 - 1) * 3 + 1, -1.0),  # left elbow y <= 0
                 ((19 - 1) * 3 + 1, 1.0)]   # right elbow y >= 0


def geman_mcclure(sq_dist, sigma):
    return sq_dist / (sq_dist + sigma ** 2)


@dataclass
class FitConfig:
    use_depth: bool = True       # depth point-cloud terms
    use_2d: bool = False         # RGB 2D keypoint reprojection term
    robust: bool = True          # Geman-McClure (True) or plain L2 (False)
    use_priors: bool = True      # pose / shape / joint-limit priors
    rigid_only: bool = False     # only stage 1 (rigid alignment)
    sigma: float = 0.04          # robust scale for 3D distances (m)
    sigma_2d: float = 0.05       # robust scale for 2D errors (normalised image units)
    w_model: float = 0.3
    w_2d: float = 0.5
    prior_posture: str = None    # None: pose prior towards the rest pose; "seated": towards the
                                 # seated template (context prior, e.g. a driver in a car)
    stages: list = field(default_factory=lambda: [
        # (iterations, learning rate, w_pose, w_shape, w_angle, free params)
        (60, 0.03, 0.0, 0.0, 0.0, ("global_orient", "transl")),
        (150, 0.02, 2e-2, 5e-3, 1.0, ("global_orient", "transl", "body_pose", "betas")),
        (100, 0.01, 5e-3, 1e-3, 1.0, ("global_orient", "transl", "body_pose", "betas")),
    ])


class _Observation:
    """Tensors and search structures prepared once per fit."""

    def __init__(self, scan_np, obs, device):
        cam = obs["camera"]
        self.scan_np = np.asarray(scan_np, dtype=np.float32)
        self.scan = torch.as_tensor(self.scan_np, device=device)
        self.tree = cKDTree(self.scan_np)
        self.cam_center = torch.as_tensor(cam.center, dtype=torch.float32, device=device)
        self.R = torch.as_tensor(cam.R, dtype=torch.float32, device=device)
        self.t = torch.as_tensor(cam.t, dtype=torch.float32, device=device)
        self.K = cam.K
        self.kp = torch.as_tensor(obs["keypoints2d"], dtype=torch.float32, device=device)
        self.kp_vis = torch.as_tensor(obs["kp_visible"], dtype=torch.bool, device=device)
        self.obs = obs

    def project(self, X):
        Xc = X @ self.R.T + self.t
        u = self.K[0, 0] * Xc[:, 0] / Xc[:, 2] + self.K[0, 2]
        v = self.K[1, 1] * Xc[:, 1] / Xc[:, 2] + self.K[1, 2]
        return torch.stack([u, v], dim=1)


def _energy(model, params, ob, cfg, w_pose, w_shape, w_angle, stage_idx):
    verts, joints = model(params["betas"], params["global_orient"],
                          params["body_pose"], params["transl"])
    rho = (lambda x: geman_mcclure(x, cfg.sigma)) if cfg.robust else (lambda x: x)
    zero = torch.zeros((), device=verts.device)
    e_data = e_model = e_2d = zero

    if cfg.use_depth:
        # closest-point correspondences, recomputed at every iteration (ICP-like);
        # searched without gradient (KD-tree), then the distances are differentiated
        v_np = verts.detach().cpu().numpy()
        nn_scan = torch.as_tensor(cKDTree(v_np).query(ob.scan_np, workers=-1)[1])
        e_data = rho((ob.scan - verts[nn_scan]).pow(2).sum(1)).mean()

        # model -> scan, only for vertices facing the sensor (they should be seen)
        if stage_idx > 0 and cfg.w_model > 0:
            with torch.no_grad():
                normals = _vertex_normals(verts, model.faces_t)
                facing = ((normals * (ob.cam_center - verts)).sum(1) > 0).nonzero().squeeze(1)
            if len(facing):
                nn_model = torch.as_tensor(
                    ob.tree.query(v_np[facing.numpy()], workers=-1)[1])
                e_model = rho((verts[facing] - ob.scan[nn_model]).pow(2).sum(1)).mean()

    if cfg.use_2d and ob.kp_vis.any():
        err = (ob.project(joints) - ob.kp) / float(ob.K[0, 0])   # normalised image units
        sq = err.pow(2).sum(1)[ob.kp_vis]
        e_2d = (geman_mcclure(sq, cfg.sigma_2d) if cfg.robust else sq).mean()

    if cfg.prior_posture:
        e_pose = (params["body_pose"] - _prior_mean(cfg.prior_posture, verts.device)).pow(2).sum()
    else:
        e_pose = params["body_pose"].pow(2).sum()
    e_shape = params["betas"].pow(2).sum()
    e_angle = sum(torch.relu(-s * params["body_pose"][0, i]) ** 2 for i, s in _ANGLE_LIMITS)
    if not cfg.use_priors:
        w_pose = w_shape = w_angle = 0.0

    total = (e_data + cfg.w_model * e_model + cfg.w_2d * e_2d
             + w_pose * e_pose + w_shape * e_shape + w_angle * e_angle)
    terms = {k: float(v.detach()) for k, v in (
        ("data", e_data), ("model", e_model), ("kp2d", e_2d), ("pose", e_pose),
        ("shape", e_shape), ("angle", torch.as_tensor(e_angle)))}
    terms["fit"] = terms["data"] + cfg.w_2d * terms["kp2d"]   # observation terms only
    return total, terms, verts


def _vertex_normals(verts, faces):
    v0, v1, v2 = verts[faces[:, 0]], verts[faces[:, 1]], verts[faces[:, 2]]
    fn = torch.cross(v1 - v0, v2 - v0, dim=1)
    vn = torch.zeros_like(verts).index_add_(0, faces[:, 0], fn)
    vn = vn.index_add_(0, faces[:, 1], fn).index_add_(0, faces[:, 2], fn)
    return vn / (vn.norm(dim=1, keepdim=True) + 1e-9)


_PRIOR_CACHE = {}


def _prior_mean(kind, device):
    if (kind, device) not in _PRIOR_CACHE:
        _PRIOR_CACHE[(kind, device)] = torch.as_tensor(mean_pose(kind), dtype=torch.float32,
                                                       device=device)[None]
    return _PRIOR_CACHE[(kind, device)]


def mean_pose(kind):
    """Pose template without random variation, used to initialise the fit."""
    class _Zero:
        def normal(self, mu, sd, size):
            return np.zeros(size)
    return sample_pose(kind, _Zero())[1]


def _init_params(model, ob, cfg, init_kind, device):
    params = {
        "betas": torch.zeros(1, 10, device=device),
        "global_orient": torch.zeros(1, 3, device=device),
        "body_pose": torch.zeros(1, 69, device=device),
        "transl": torch.zeros(1, 3, device=device),
    }
    if init_kind is not None:
        params["body_pose"][0] = torch.as_tensor(mean_pose(init_kind), dtype=torch.float32)
    with torch.no_grad():
        verts, joints = model(params["betas"], params["global_orient"],
                              params["body_pose"], params["transl"])
        if cfg.use_depth:
            target = ob.scan.mean(0)
            params["transl"][0] = target - verts.mean(0)
        else:
            # RGB only: depth guessed from the apparent torso length (similar triangles)
            vis = ob.kp_vis.numpy()
            kp = ob.kp.numpy()
            f = float(ob.K[0, 0])
            depth = 2.5
            if vis[0] and vis[12]:
                torso_3d = float((joints[12] - joints[0]).norm())
                depth = f * torso_3d / max(np.linalg.norm(kp[12] - kp[0]), 1.0)
            uv = kp[vis].mean(0)
            cam = ob.obs["camera"]
            target = torch.as_tensor(cam.backproject(uv[:1], uv[1:], np.array([depth]))[0],
                                     dtype=torch.float32)
            params["transl"][0] = target - joints[vis].mean(0)
    for p in params.values():
        p.requires_grad_(True)
    return params


def fit_scan(model, scan_np, obs, cfg=None, init_kind="auto", snapshot_every=25,
             device="cpu"):
    """Fit SMPL to one RGB-D observation (partial scan + 2D keypoints).

    init_kind: None (T-pose), 'standing' or 'seated' -- or 'auto' to try both
    and keep the hypothesis that explains the observations best.
    Returns a dict with the fitted parameters, vertices, joints, loss history,
    mesh snapshots for the animation and run time.
    """
    cfg = cfg or FitConfig()
    if not hasattr(model, "faces_t"):
        model.faces_t = torch.as_tensor(model.faces, device=device)

    if init_kind == "auto":
        # cheap rigid alignment of each posture hypothesis, keep the best one
        t0 = time.perf_counter()
        rigid = replace(cfg, rigid_only=True)
        scores = {k: fit_scan(model, scan_np, obs, rigid, k, 10 ** 9, device)
                  ["history"][-1]["fit"] for k in ("standing", "seated")}
        best = min(scores, key=scores.get)
        result = fit_scan(model, scan_np, obs, cfg, best, snapshot_every, device)
        result["hypotheses"] = scores
        result["time_s"] = time.perf_counter() - t0
        return result

    t0 = time.perf_counter()
    ob = _Observation(scan_np, obs, device)
    params = _init_params(model, ob, cfg, init_kind, device)
    history, snapshots, it = [], [], 0
    stages = cfg.stages[:1] if cfg.rigid_only else cfg.stages

    for s_idx, (n_iter, lr, w_pose, w_shape, w_angle, free) in enumerate(stages):
        opt = torch.optim.Adam([params[k] for k in free], lr=lr)
        for _ in range(n_iter):
            opt.zero_grad()
            total, terms, verts = _energy(model, params, ob, cfg, w_pose, w_shape,
                                          w_angle, s_idx)
            total.backward()
            opt.step()
            terms.update(total=total.item(), stage=s_idx, iter=it)
            history.append(terms)
            if it % snapshot_every == 0:
                snapshots.append(verts.detach().cpu().numpy().copy())
            it += 1

    with torch.no_grad():
        verts, joints = model(params["betas"], params["global_orient"],
                              params["body_pose"], params["transl"])
    snapshots.append(verts.cpu().numpy())
    return {
        "params": {k: v.detach().cpu().numpy()[0] for k, v in params.items()},
        "verts": verts.cpu().numpy(),
        "joints": joints.cpu().numpy(),
        "history": history,
        "snapshots": snapshots,
        "time_s": time.perf_counter() - t0,
        "iterations": it,
        "init": init_kind,
    }
