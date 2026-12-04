"""Evaluation metrics (all distances returned in millimetres)."""
import numpy as np
from scipy.spatial import cKDTree


def mpjpe(pred_joints, gt_joints):
    """Mean Per Joint Position Error, after aligning the pelvis."""
    p = pred_joints - pred_joints[:1]
    g = gt_joints - gt_joints[:1]
    return 1000 * np.linalg.norm(p - g, axis=1).mean()


def procrustes_align(pred, gt):
    """Similarity transform (rotation, scale, translation) aligning pred to gt."""
    mu_p, mu_g = pred.mean(0), gt.mean(0)
    p, g = pred - mu_p, gt - mu_g
    u, s, vt = np.linalg.svd(p.T @ g)
    d = np.sign(np.linalg.det(u @ vt))
    D = np.diag([1, 1, d])
    R = u @ D @ vt
    scale = (s * np.diag(D)).sum() / (p ** 2).sum()
    return scale * p @ R + mu_g


def pa_mpjpe(pred_joints, gt_joints):
    """MPJPE after Procrustes alignment: pose error independent of global rotation/scale."""
    aligned = procrustes_align(pred_joints, gt_joints)
    return 1000 * np.linalg.norm(aligned - gt_joints, axis=1).mean()


def v2v(pred_verts, gt_verts):
    """Mean vertex-to-vertex error (same SMPL topology)."""
    return 1000 * np.linalg.norm(pred_verts - gt_verts, axis=1).mean()


def per_vertex_error(pred_verts, gt_verts):
    return 1000 * np.linalg.norm(pred_verts - gt_verts, axis=1)


def scan_to_mesh(scan, verts, inlier_thresh=0.1):
    """Mean distance from observed (inlier) points to the fitted surface vertices."""
    d, _ = cKDTree(verts).query(scan)
    return 1000 * d[d < inlier_thresh].mean()


def per_joint_error(pred_joints, gt_joints):
    p = pred_joints - pred_joints[:1]
    g = gt_joints - gt_joints[:1]
    return 1000 * np.linalg.norm(p - g, axis=1)


def evaluate(fit, gt_verts, gt_joints, scan):
    out = {
        "MPJPE_mm": mpjpe(fit["joints"], gt_joints),
        "PA_MPJPE_mm": pa_mpjpe(fit["joints"], gt_joints),
        "V2V_mm": v2v(fit["verts"], gt_verts),
        "scan_to_mesh_mm": scan_to_mesh(scan, fit["verts"]),
        "time_s": fit["time_s"],
        "iterations": fit["iterations"],
        "final_energy": fit["history"][-1]["total"],
    }
    return {k: float(v) for k, v in out.items()}
