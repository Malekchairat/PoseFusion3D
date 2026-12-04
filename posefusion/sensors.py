"""Simulated in-cabin RGB-D sensor (OpenCV pinhole camera model).

Two modalities are produced from one ground-truth SMPL body:
  * depth   : a depth image rendered by z-buffering, degraded (occluder band such
              as a steering wheel, depth noise, flying pixels) and back-projected
              into a partial 3D point cloud, as a ToF / LiDAR sensor would give it;
  * RGB 2D  : 2D body keypoints, as a 2D pose detector (OpenPose-like) would
              output them from the colour image: pixel noise, missing joints.
Both cameras are co-located (registered RGB-D sensor).
"""
from dataclasses import dataclass

import cv2
import numpy as np
import trimesh


@dataclass
class Camera:
    K: np.ndarray        # 3x3 intrinsics
    R: np.ndarray        # 3x3 world -> camera rotation
    t: np.ndarray        # 3 world -> camera translation
    width: int
    height: int

    @property
    def center(self):
        return -self.R.T @ self.t

    def project(self, X):
        """World points (N,3) -> pixels (N,2) and depth (N,), with cv2.projectPoints."""
        rvec, _ = cv2.Rodrigues(self.R)
        uv, _ = cv2.projectPoints(X.astype(np.float64), rvec, self.t.astype(np.float64),
                                  self.K, None)
        z = (X @ self.R.T + self.t)[:, 2]
        return uv[:, 0, :], z

    def backproject(self, u, v, z):
        """Pixels + depth -> world points."""
        x = (u - self.K[0, 2]) / self.K[0, 0] * z
        y = (v - self.K[1, 2]) / self.K[1, 1] * z
        Xc = np.stack([x, y, z], axis=1)
        return (Xc - self.t) @ self.R


def look_at_camera(position, target, width=320, height=240, fov_deg=70.0):
    forward = target - position
    forward /= np.linalg.norm(forward)
    right = np.cross(forward, [0.0, 1.0, 0.0]); right /= np.linalg.norm(right)
    down = np.cross(forward, right)
    R = np.stack([right, down, forward])          # OpenCV: x right, y down, z forward
    f = 0.5 * width / np.tan(np.radians(fov_deg) / 2)
    K = np.array([[f, 0, width / 2], [0, f, height / 2], [0, 0, 1]], dtype=np.float64)
    return Camera(K, R, -R @ position, width, height)


def render_depth(cam, verts, faces, rng, n_samples=120000):
    """Z-buffer depth image of the body surface (0 = no measurement)."""
    mesh = trimesh.Trimesh(verts, faces, process=False)
    pts, _ = trimesh.sample.sample_surface(mesh, n_samples, seed=int(rng.integers(1e9)))
    uv, z = cam.project(pts)
    u, v = np.round(uv[:, 0]).astype(int), np.round(uv[:, 1]).astype(int)
    ok = (u >= 0) & (u < cam.width) & (v >= 0) & (v < cam.height) & (z > 0)
    depth = np.full((cam.height, cam.width), np.inf)
    np.minimum.at(depth, (v[ok], u[ok]), z[ok])
    depth[np.isinf(depth)] = 0.0
    # fill isolated one-pixel holes left by the sampling (median of the neighbours)
    filled = cv2.medianBlur(depth.astype(np.float32), 3)
    holes = (depth == 0) & (filled > 0)
    depth[holes] = filled[holes]
    return depth


def capture(verts, joints, faces, rng, occlusion=0.2, noise=0.01, outliers=0.03,
            kp_noise_px=3.0, kp_dropout=0.1, n_points=2000,
            cam_offset=(0.5, 0.3, 2.2), occluders=None, cam_position=None, cam_target=None):
    """Simulate one RGB-D capture. Returns (scan points, observation dict).

    occluders: optional list of (verts, faces) meshes placed in the scene (steering wheel,
    objects...). When given, they replace the synthetic band: every body pixel behind one of
    them is lost. cam_position / cam_target place the camera explicitly (in-cabin layout).
    """
    center = verts.mean(0)
    if cam_position is not None:
        cam = look_at_camera(np.asarray(cam_position, float),
                             np.asarray(center if cam_target is None else cam_target, float))
    else:
        cam = look_at_camera(center + np.asarray(cam_offset), center)
    depth = render_depth(cam, verts, faces, rng)
    body = depth > 0

    # occluder: horizontal band over the body (steering wheel / dashboard), drawn with OpenCV
    occ_mask = np.zeros(depth.shape, np.uint8)
    occ_depth = None
    rows = np.where(body.any(1))[0]
    if occluders:
        occ_depth = np.zeros(depth.shape)
        for ov, of in occluders:
            d = render_depth(cam, np.asarray(ov), np.asarray(of), rng, n_samples=40000)
            occ_depth = np.where((d > 0) & ((occ_depth == 0) | (d < occ_depth)), d, occ_depth)
        hidden = (occ_depth > 0) & ((depth == 0) | (occ_depth < depth))
        occ_mask[hidden] = 255
    elif occlusion > 0 and len(rows):
        h = int(round(occlusion * (rows[-1] - rows[0])))
        top = int(rng.integers(rows[0], max(rows[0] + 1, rows[-1] - h)))
        cv2.rectangle(occ_mask, (0, top), (cam.width - 1, top + h), 255, thickness=-1)
    depth_obs = depth.copy()
    depth_obs[occ_mask > 0] = 0.0                     # occluder segmented out
    visible_fraction = float((depth_obs > 0).sum() / max(body.sum(), 1))

    # depth noise and flying pixels
    valid = depth_obs > 0
    depth_obs[valid] += rng.normal(0.0, noise, size=valid.sum())
    vv, uu = np.nonzero(valid)
    n_out = int(outliers * valid.sum())
    if n_out:
        ys = rng.integers(vv.min(), vv.max() + 1, n_out)
        xs = rng.integers(uu.min(), uu.max() + 1, n_out)
        depth_obs[ys, xs] = rng.uniform(depth[valid].min() - 0.4,
                                        depth[valid].max() + 0.6, n_out)

    vv, uu = np.nonzero(depth_obs > 0)
    pts = cam.backproject(uu.astype(float), vv.astype(float), depth_obs[vv, uu])
    if len(pts) > n_points:
        pts = pts[rng.choice(len(pts), n_points, replace=False)]

    # RGB modality: 2D keypoints from a (simulated) 2D pose detector
    uv, zj = cam.project(joints)
    kp = uv + rng.normal(0.0, kp_noise_px, size=uv.shape)
    ui = np.clip(np.round(uv[:, 0]).astype(int), 0, cam.width - 1)
    vi = np.clip(np.round(uv[:, 1]).astype(int), 0, cam.height - 1)
    inside = (uv[:, 0] >= 0) & (uv[:, 0] < cam.width) & (uv[:, 1] >= 0) & (uv[:, 1] < cam.height)
    if occ_depth is not None:
        behind = (occ_depth[vi, ui] > 0) & (occ_depth[vi, ui] < zj)
        kp_vis = inside & ~behind & (rng.random(len(joints)) > kp_dropout)
    else:
        kp_vis = inside & (occ_mask[vi, ui] == 0) & (rng.random(len(joints)) > kp_dropout)

    obs = {
        "camera": cam, "depth": depth_obs, "occluder": occ_mask > 0,
        "keypoints2d": kp.astype(np.float32), "kp_visible": kp_vis,
        "n_points": len(pts), "n_outliers": n_out,
        "visible_fraction": visible_fraction,
    }
    return pts.astype(np.float32), obs
