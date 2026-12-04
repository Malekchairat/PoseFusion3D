"""Glue between the PoseFusion library and the web interface.

Every function returns plain JSON-serialisable dicts that describe one run
step by step (capture, cleaning, hypotheses, optimisation, evaluation), so
the interface can explain what happened.
"""
import base64
import os
import threading
import time

import cv2
import numpy as np
import trimesh
from scipy.spatial import cKDTree

from posefusion.body_model import BodyModel, JOINT_NAMES
from posefusion.fitting import FitConfig, fit_scan
from posefusion.metrics import evaluate, per_joint_error, per_vertex_error, scan_to_mesh
from posefusion.pointcloud import icp_baseline, prepare_real_scan, to_o3d, load_points
from posefusion.sensors import capture, look_at_camera
from posefusion.synth import sample_pose

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PARENTS = [-1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14, 16, 17, 18, 19, 20, 21]
REGIONS = {
    "Tête et cou": [12, 15], "Tronc": [0, 3, 6, 9, 13, 14],
    "Bras gauche": [16, 18, 20, 22], "Bras droit": [17, 19, 21, 23],
    "Jambe gauche": [1, 4, 7, 10], "Jambe droite": [2, 5, 8, 11],
}
METHODS = {
    "fusion": ("Fusion profondeur + RGB", FitConfig(use_2d=True)),
    "depth": ("Profondeur + priors", FitConfig()),
    "robust": ("Profondeur robuste, sans priors", FitConfig(use_priors=False)),
    "L2": ("Profondeur L2, sans priors", FitConfig(robust=False, use_priors=False)),
    "rgb2d": ("RGB 2D seul + priors", FitConfig(use_depth=False, use_2d=True)),
    "icp": ("ICP rigide (Open3D)", None),
}

_model = None
_lock = threading.Lock()   # the SMPL layer is shared: one fit at a time


def model():
    global _model
    if _model is None:
        _model = BodyModel(os.path.join(ROOT, "models", "SMPL_NEUTRAL.pkl"))
        _model.vertex_region = _vertex_regions(_model)
    return _model


def _vertex_regions(m):
    owner = m.layer.lbs_weights.argmax(1).cpu().numpy()
    region_of_joint = {j: r for r, js in enumerate(REGIONS.values()) for j in js}
    return np.array([region_of_joint[j] for j in owner])


def _r(a, nd=4):
    return np.round(np.asarray(a, dtype=np.float64), nd).tolist()


def faces():
    return model().faces.tolist()


def body_measures(betas):
    """Height (cm) and weight estimate (kg) of a body in T-pose (volume x 985 kg/m3)."""
    v, _ = model().forward_np({"betas": np.asarray(betas, float), "global_orient": np.zeros(3),
                               "body_pose": np.zeros(69), "transl": np.zeros(3)})
    mesh = trimesh.Trimesh(v, model().faces, process=False)
    return {"height_cm": float(np.ptp(v[:, 1]) * 100), "weight_kg": float(abs(mesh.volume) * 985)}


# ---------------------------------------------------------------- scene building

def _subject(p):
    rng = np.random.default_rng(int(p.get("seed", 0)))
    betas = np.clip(rng.normal(0.0, 0.7, size=10), -2, 2)
    betas[0] = float(p.get("stature", 0.0))
    betas[1] = -float(p.get("build", 0.0))
    go, pose = sample_pose(p.get("pose", "seated"), rng, float(p.get("variability", 0.08)))
    return {"betas": betas, "global_orient": go, "body_pose": pose, "transl": np.zeros(3)}, rng


def _cam_offset(p):
    az, el = np.radians(float(p.get("azimuth", 13))), np.radians(float(p.get("elevation", 8)))
    d = float(p.get("distance", 2.3))
    return np.array([d * np.cos(el) * np.sin(az), d * np.sin(el), d * np.cos(el) * np.cos(az)])


def _clean_with_mask(points):
    _, keep = to_o3d(points).remove_statistical_outlier(20, 2.0)
    mask = np.zeros(len(points), bool)
    mask[np.asarray(keep, dtype=np.int64)] = True
    return mask


def _crop_box(depth, margin=14):
    """Bounding box of the measured pixels, with a margin (x0, y0, x1, y1)."""
    vv, uu = np.nonzero(depth > 0)
    if not len(vv):
        return 0, 0, depth.shape[1], depth.shape[0]
    H, W = depth.shape
    return (max(int(uu.min()) - margin, 0), max(int(vv.min()) - margin, 0),
            min(int(uu.max()) + margin + 1, W), min(int(vv.max()) + margin + 1, H))


def _depth_png(depth, occluder):
    valid = depth > 0
    img = np.zeros((*depth.shape, 3), np.uint8)
    lo, hi = (float(depth[valid].min()), float(depth[valid].max())) if valid.any() else (0.0, 1.0)
    if valid.any():
        norm = np.zeros(depth.shape, np.uint8)
        norm[valid] = (255 * (1 - (depth[valid] - lo) / max(hi - lo, 1e-6))).astype(np.uint8)
        col = cv2.applyColorMap(norm, cv2.COLORMAP_VIRIDIS)
        img[valid] = col[valid]
    if occluder is not None:
        img[occluder] = (0.45 * img[occluder] + 0.55 * np.array([115, 103, 92])).astype(np.uint8)
    img = cv2.resize(img, None, fx=3, fy=3, interpolation=cv2.INTER_NEAREST)
    ok, buf = cv2.imencode(".png", img)
    return "data:image/png;base64," + base64.b64encode(buf).decode(), lo, hi


def _sensor_geometry(cam, depth, occluder):
    """Camera frustum and occluder quad in 3D, for the viewer."""
    W, H = cam.width, cam.height
    z = 0.35
    corners = cam.backproject(np.array([0, W, W, 0.]), np.array([0, 0, H, H], float),
                              np.full(4, z))
    geo = {"center": _r(cam.center), "frustum": _r(corners), "occluder": None}
    rows = np.where(occluder.any(1))[0] if occluder is not None else []
    if len(rows) and (depth > 0).any():
        zo = float(np.median(depth[depth > 0])) - 0.35
        cols = np.where((depth > 0).any(0))[0]
        a, b = float(cols[0]) - 10, float(cols[-1]) + 10
        quad = cam.backproject(np.array([a, b, b, a]),
                               np.array([rows[0], rows[0], rows[-1], rows[-1]], float),
                               np.full(4, zo))
        geo["occluder"] = _r(quad)
    return geo


def _history(fit, cfg):
    hist = fit["history"]
    step = max(1, len(hist) // 160)
    out = []
    for h in hist[::step]:
        if cfg is None:
            out.append({"iter": h["iter"], "stage": 0, "data": h["total"]})
            continue
        _, _, wp, ws, wa, _ = cfg.stages[h["stage"]]
        if not cfg.use_priors:
            wp = ws = wa = 0.0
        out.append({"iter": h["iter"], "stage": h["stage"],
                    "data": h["data"], "model": cfg.w_model * h["model"],
                    "kp2d": cfg.w_2d * h["kp2d"], "pose": wp * h["pose"],
                    "shape": ws * h["shape"], "angle": wa * h["angle"]})
    return out


def _stage_starts(fit):
    starts, last = [], None
    for h in fit["history"]:
        if h["stage"] != last:
            starts.append(h["iter"]); last = h["stage"]
    return starts


def _fit_payload(fit, cfg, scan, gt=None):
    m = model()
    out = {
        "verts": _r(fit["verts"]), "joints": _r(fit["joints"]),
        "snapshots": [_r(s, 3) for s in fit["snapshots"]],
        "snapshot_every": 25, "history": _history(fit, cfg), "stage_starts": _stage_starts(fit),
        "init": fit.get("init"), "hypotheses": fit.get("hypotheses"),
        "time_s": fit["time_s"], "iterations": fit["iterations"],
        "scan_to_mesh_mm": float(scan_to_mesh(scan, fit["verts"])),
    }
    if "params" in fit:
        out["betas"] = _r(fit["params"]["betas"])
        out["measures"] = body_measures(fit["params"]["betas"])
    if gt is not None:
        gt_v, gt_j = gt
        err = per_vertex_error(fit["verts"], gt_v)
        out["vertex_error"] = _r(err, 1)
        out["metrics"] = evaluate(fit, gt_v, gt_j, scan)
        out["joint_error"] = _r(per_joint_error(fit["joints"], gt_j), 1)
        out["region_error"] = {name: float(err[m.vertex_region == i].mean())
                               for i, name in enumerate(REGIONS)}
    return out


def _run_method(key, scan, obs):
    cfg = METHODS[key][1]
    with _lock:
        fit = icp_baseline(model(), scan) if cfg is None else fit_scan(model(), scan, obs, cfg)
    return fit, cfg


def simulate(p, methods=None):
    """Simulated RGB-D capture of a virtual person, then reconstruction."""
    t0 = time.perf_counter()
    m = model()
    gt, rng = _subject(p)
    gt_v, gt_j = m.forward_np(gt)
    raw, obs = capture(gt_v, gt_j, m.faces, rng, float(p.get("occlusion", 0.25)),
                       float(p.get("noise", 0.01)), float(p.get("outliers", 0.03)),
                       cam_offset=_cam_offset(p))
    keep = _clean_with_mask(raw)
    scan = raw[keep]
    if not p.get("use_rgb", True):
        obs = dict(obs, kp_visible=np.zeros(24, bool))
    cam = obs["camera"]
    x0, y0, x1, y1 = _crop_box(obs["depth"])
    png, dlo, dhi = _depth_png(obs["depth"][y0:y1, x0:x1], obs["occluder"][y0:y1, x0:x1])
    off = np.array([x0, y0])

    methods = methods or [p.get("method", "fusion" if p.get("use_rgb", True) else "depth")]
    fits = {}
    for key in methods:
        fit, cfg = _run_method(key, scan, obs)
        fits[key] = dict(_fit_payload(fit, cfg, scan, (gt_v, gt_j)), label=METHODS[key][0])

    kp_fit = {k: _r(cam.project(np.asarray(f["joints"]))[0] - off, 1) for k, f in fits.items()}
    return {
        "mode": "simulate",
        "ground_truth": {"verts": _r(gt_v), "joints": _r(gt_j), "betas": _r(gt["betas"]),
                         "pose": p.get("pose", "seated"), "measures": body_measures(gt["betas"])},
        "capture": {
            "raw_points": _r(raw), "kept_mask": keep.tolist(), "n_raw": int(len(raw)),
            "n_removed": int((~keep).sum()), "n_outliers_injected": obs["n_outliers"],
            "depth_png": png, "depth_range": [dlo, dhi], "image_size": [x1 - x0, y1 - y0],
            "sensor_resolution": [cam.width, cam.height],
            "keypoints2d": _r(obs["keypoints2d"] - off, 1), "kp_visible": obs["kp_visible"].tolist(),
            "kp_fit": kp_fit, "sensor": _sensor_geometry(cam, obs["depth"], obs["occluder"]),
        },
        "fits": fits, "parents": PARENTS, "joint_names": JOINT_NAMES,
        "regions": list(REGIONS), "elapsed_s": time.perf_counter() - t0,
    }


def reconstruct_upload(path, opts):
    """Real scan uploaded by the user: preparation, then depth-only reconstruction."""
    t0 = time.perf_counter()
    if path.lower().endswith(".png"):
        pts = _depth_image_to_points(path, opts)
        opts = dict(opts, up="+y")
    else:
        pts = load_points(path)
    if len(pts) < 200:
        raise ValueError("Le fichier contient trop peu de points (moins de 200).")
    scan, removed, log = prepare_real_scan(pts, opts.get("unit", "auto"), opts.get("up", "+y"),
                                           float(opts.get("yaw", 0.0)))
    if len(scan) < 200:
        raise ValueError("Après nettoyage, il reste trop peu de points pour reconstruire un corps.")
    center = scan.mean(0)
    cam = look_at_camera(center + np.array([0.0, 0.2, 2.3]), center)
    obs = {"camera": cam, "keypoints2d": np.zeros((24, 2), np.float32),
           "kp_visible": np.zeros(24, bool)}
    key = opts.get("method", "depth")
    fit, cfg = _run_method(key, scan, obs)
    payload = dict(_fit_payload(fit, cfg, scan), label=METHODS[key][0])
    d, _ = cKDTree(fit["verts"]).query(scan)
    return {
        "mode": "upload", "log": log,
        "capture": {"raw_points": _r(scan), "removed_points": _r(removed[:4000]),
                    "n_raw": int(len(pts)), "n_removed": int(len(removed)),
                    "point_error": _r(d * 1000, 1),
                    "sensor": {"center": _r(cam.center), "frustum": None, "occluder": None}},
        "fits": {key: payload}, "parents": PARENTS, "joint_names": JOINT_NAMES,
        "regions": list(REGIONS), "elapsed_s": time.perf_counter() - t0,
    }


def _depth_image_to_points(path, opts):
    depth = cv2.imread(path, cv2.IMREAD_UNCHANGED)
    if depth is None:
        raise ValueError("Image de profondeur illisible.")
    if depth.ndim == 3:
        depth = depth[..., 0]
    z = depth.astype(np.float64) * float(opts.get("depth_scale", 0.001))
    h, w = z.shape
    fx = float(opts.get("fx") or 0.5 * w / np.tan(np.radians(35)))
    fy = float(opts.get("fy") or fx)
    cx, cy = float(opts.get("cx") or w / 2), float(opts.get("cy") or h / 2)
    v, u = np.nonzero((z > 0.2) & (z < float(opts.get("max_depth", 4.0))))
    zz = z[v, u]
    x, y = (u - cx) / fx * zz, (v - cy) / fy * zz
    # camera frame (x right, y down, z forward) -> fitting frame (y up, body facing +z)
    return np.stack([x, -y, -zz], axis=1)


def export_obj(verts):
    mesh = trimesh.Trimesh(np.asarray(verts), model().faces, process=False)
    return mesh.export(file_type="obj")
