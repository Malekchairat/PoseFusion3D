"""Point-cloud processing with Open3D: cleaning and an ICP baseline."""
import time

import numpy as np
import open3d as o3d

from .fitting import mean_pose


def to_o3d(points):
    pcd = o3d.geometry.PointCloud()
    pcd.points = o3d.utility.Vector3dVector(np.asarray(points, dtype=np.float64))
    return pcd


def clean_scan(points, nb_neighbors=20, std_ratio=2.0):
    """Statistical outlier removal: drops points whose mean distance to their
    neighbours is abnormally large (flying pixels, isolated noise)."""
    _, keep = to_o3d(points).remove_statistical_outlier(nb_neighbors, std_ratio)
    keep = np.asarray(keep, dtype=np.int64)
    return np.asarray(points)[keep], len(points) - len(keep)


def icp_baseline(model, scan, max_dist=0.10, iters=60):
    """Rigid baseline: point-to-plane ICP (Open3D) of the mean SMPL body.

    The partial scan is registered onto the complete body (partial -> complete is
    the well-posed direction). Both posture hypotheses (standing / seated) are
    tried; the one with the lowest inlier RMSE is kept.
    """
    t0 = time.perf_counter()
    src = to_o3d(scan)
    best = None
    for kind in ("standing", "seated"):
        params = {"betas": np.zeros(10), "global_orient": np.zeros(3),
                  "body_pose": mean_pose(kind), "transl": np.zeros(3)}
        verts, joints = model.forward_np(params)
        mesh = o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(verts.astype(np.float64)),
                                         o3d.utility.Vector3iVector(model.faces.astype(np.int32)))
        mesh.compute_vertex_normals()
        tgt = to_o3d(verts)
        tgt.normals = mesh.vertex_normals
        init = np.eye(4)
        init[:3, 3] = verts.mean(0) - scan.mean(0)
        reg = o3d.pipelines.registration.registration_icp(
            src, tgt, max_dist, init,
            o3d.pipelines.registration.TransformationEstimationPointToPlane(),
            o3d.pipelines.registration.ICPConvergenceCriteria(max_iteration=iters))
        score = reg.inlier_rmse if reg.fitness > 0.3 else np.inf
        if best is None or score < best[0]:
            best = (score, kind, reg, verts, joints)

    score, kind, reg, verts, joints = best
    T = np.linalg.inv(reg.transformation)            # body -> scan frame
    apply = lambda X: X @ T[:3, :3].T + T[:3, 3]
    rmse = float(reg.inlier_rmse)
    return {
        "verts": apply(verts), "joints": apply(joints), "init": kind,
        "history": [{"total": rmse, "data": rmse, "model": 0.0, "kp2d": 0.0, "pose": 0.0,
                     "shape": 0.0, "angle": 0.0, "stage": 0, "iter": 0}],
        "snapshots": [apply(verts)], "time_s": time.perf_counter() - t0,
        "iterations": iters, "fitness": float(reg.fitness),
    }


def load_points(path):
    """Read a point cloud (.ply .pcd .xyz .pts) or a mesh (.obj .ply .stl), returns (N,3)."""
    ext = path.lower().rsplit(".", 1)[-1]
    if ext == "npy":
        return np.load(path)[:, :3].astype(np.float64)
    if ext in ("obj", "stl", "off", "glb", "gltf"):
        mesh = o3d.io.read_triangle_mesh(path)
        if len(mesh.triangles):
            return np.asarray(mesh.sample_points_uniformly(60000).points)
        return np.asarray(mesh.vertices)
    pts = np.asarray(o3d.io.read_point_cloud(path).points)
    if len(pts) == 0 and ext == "ply":                  # a .ply mesh without vertex-only data
        mesh = o3d.io.read_triangle_mesh(path)
        pts = np.asarray(mesh.sample_points_uniformly(60000).points)
    return pts


_UP = {"+y": np.eye(3),
       "-y": np.diag([1.0, -1.0, -1.0]),
       "+z": np.array([[1.0, 0, 0], [0, 0, 1.0], [0, -1.0, 0]]),
       "-z": np.array([[1.0, 0, 0], [0, 0, -1.0], [0, 1.0, 0]])}


def prepare_real_scan(points, unit="auto", up="+y", yaw_deg=0.0, n_points=2500):
    """Bring a real scan into the fitting frame and isolate the person.

    1. units -> metres (auto, from the extent: > 400 means mm, > 8 means cm),
    2. rotation so that the vertical axis is +Y and the body faces +Z (towards the sensor),
    3. removal of large planes (floor, wall, seat back) with RANSAC,
    4. DBSCAN clustering, keeping the largest cluster (the person),
    5. statistical outlier removal and voxel down-sampling.
    Returns (points, removed_points, log).
    """
    log = []
    pts = np.asarray(points, dtype=np.float64)
    pts = pts[np.isfinite(pts).all(1)]
    extent = float((pts.max(0) - pts.min(0)).max())
    scale = {"m": 1.0, "cm": 0.01, "mm": 0.001}.get(unit)
    if scale is None:
        scale = 0.001 if extent > 400 else 0.01 if extent > 8 else 1.0
    pts = pts * scale
    log.append(f"Unités : ×{scale:g} (étendue {extent * scale:.2f} m)")

    yaw = np.radians(yaw_deg)
    Ry = np.array([[np.cos(yaw), 0, np.sin(yaw)], [0, 1, 0], [-np.sin(yaw), 0, np.cos(yaw)]])
    pts = pts @ (Ry @ _UP[up]).T
    pts -= np.median(pts, axis=0)
    removed = []

    pcd = to_o3d(pts)
    if len(pts) > 60000:
        pcd = pcd.voxel_down_sample(0.01)
    for _ in range(3):
        if len(pcd.points) < 500:
            break
        _, inliers = pcd.segment_plane(distance_threshold=0.02, ransac_n=3, num_iterations=500)
        if len(inliers) < 0.10 * len(pcd.points):
            break
        # only large planes (floor, wall): a torso is nearly flat too, but much narrower than 1.2 m
        P = np.asarray(pcd.select_by_index(inliers).points)
        axes = np.linalg.svd(P - P.mean(0), full_matrices=False)[2][:2]
        proj = (P - P.mean(0)) @ axes.T
        size = np.percentile(proj, 98, axis=0) - np.percentile(proj, 2, axis=0)
        if size.min() < 1.2:
            break
        removed.append(np.asarray(pcd.select_by_index(inliers).points))
        pcd = pcd.select_by_index(inliers, invert=True)
        log.append(f"Plan retiré (RANSAC) : {len(inliers)} points")

    # neighbourhood radius adapted to the point density (3x median spacing)
    spacing = np.median(np.asarray(pcd.compute_nearest_neighbor_distance()))
    eps = float(np.clip(3 * spacing, 0.03, 0.15))
    labels = np.asarray(pcd.cluster_dbscan(eps=eps, min_points=5))
    if labels.max() >= 0:
        # the person can be split into several clusters by an occluder: keep every
        # large cluster close to the biggest one, drop small or distant ones
        P = np.asarray(pcd.points)
        sizes = np.bincount(labels[labels >= 0])
        biggest = sizes.argmax()
        c0 = P[labels == biggest].mean(0)
        good = [k for k in range(len(sizes)) if sizes[k] >= 0.1 * sizes[biggest]
                and np.linalg.norm(P[labels == k].mean(0) - c0) < 1.0]
        keep = np.where(np.isin(labels, good))[0]
        other = np.where(~np.isin(labels, good))[0]
        if len(other):
            removed.append(P[other])
            log.append(f"DBSCAN : {len(good)} amas gardé(s) (la personne), "
                       f"{len(other)} points écartés")
        pcd = pcd.select_by_index(keep)

    pcd, keep = pcd.remove_statistical_outlier(20, 2.0)
    if len(pcd.points) > n_points:
        voxel = 0.005
        while len(pcd.voxel_down_sample(voxel).points) > n_points:
            voxel *= 1.3
        pcd = pcd.voxel_down_sample(voxel)
    out = np.asarray(pcd.points)
    log.append(f"Nuage final : {len(out)} points")
    removed = np.vstack(removed) if removed else np.zeros((0, 3))
    return out.astype(np.float32), removed.astype(np.float32), log


def show(scan, fit_verts, gt_verts, faces):
    """Native Open3D 3D window: scan (orange), fit (blue), ground truth (grey, offset)."""
    def mesh(v, color, offset=0.0):
        m = o3d.geometry.TriangleMesh(o3d.utility.Vector3dVector(v + [offset, 0, 0]),
                                      o3d.utility.Vector3iVector(faces.astype(np.int32)))
        m.compute_vertex_normals(); m.paint_uniform_color(color)
        return m
    pcd = to_o3d(scan); pcd.paint_uniform_color([1.0, 0.6, 0.2])
    o3d.visualization.draw_geometries(
        [pcd, mesh(fit_verts, [0.3, 0.55, 0.9]), mesh(gt_verts, [0.7, 0.7, 0.7], 1.0)],
        window_name="PoseFusion 3D - scan / fit / ground truth")
