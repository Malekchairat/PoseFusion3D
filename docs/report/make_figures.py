"""Figures for the project report, produced from a real run of the pipeline.

    python docs/report/make_figures.py
"""
import os
import sys

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
sys.path.insert(0, ROOT)

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd
from mpl_toolkits.mplot3d.art3d import Poly3DCollection

from posefusion.body_model import BodyModel
from posefusion.fitting import FitConfig, fit_scan
from posefusion.metrics import evaluate, per_vertex_error
from posefusion.pointcloud import clean_scan
from posefusion.sensors import capture
from posefusion.synth import sample_subject

OUT = os.path.join(os.path.dirname(__file__), "fig")
os.makedirs(OUT, exist_ok=True)
INK, MUTED, AMBER, CYAN, PINK, GREEN = "#1f2937", "#6b7280", "#f59e0b", "#0891b2", "#db2777", "#059669"
plt.rcParams.update({"font.family": "Segoe UI", "font.size": 10, "axes.edgecolor": "#d1d5db",
                     "axes.labelcolor": INK, "xtick.color": MUTED, "ytick.color": MUTED,
                     "axes.spines.top": False, "axes.spines.right": False})
PARENTS = [-1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14, 16, 17, 18, 19, 20, 21]
REGIONS = {"Tête": [12, 15], "Tronc": [0, 3, 6, 9, 13, 14], "Bras G": [16, 18, 20, 22],
           "Bras D": [17, 19, 21, 23], "Jambe G": [1, 4, 7, 10], "Jambe D": [2, 5, 8, 11]}


def save(fig, name):
    fig.savefig(os.path.join(OUT, name), dpi=200, bbox_inches="tight", facecolor="white")
    plt.close(fig)
    print("  ", name)


def draw_mesh(ax, verts, faces, values=None, color="#93c5fd", alpha=1.0, vmax=80):
    # matplotlib 3D: x right, y depth, z up  <-  SMPL: x, -z, y
    V = verts[:, [0, 2, 1]] * np.array([1, -1, 1])
    tris = V[faces]
    normal = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])
    normal /= np.linalg.norm(normal, axis=1, keepdims=True) + 1e-9
    shade = 0.55 + 0.45 * np.clip(normal @ np.array([0.3, -0.8, 0.5]) / 1.0, 0, 1)
    if values is not None:
        base = plt.cm.turbo(np.clip(values[faces].mean(1) / vmax, 0, 1))[:, :3]
    else:
        base = np.tile(matplotlib.colors.to_rgb(color), (len(faces), 1))
    col = np.clip(base * shade[:, None], 0, 1)
    pc = Poly3DCollection(tris, facecolors=col, edgecolors="none", alpha=alpha)
    ax.add_collection3d(pc)
    return V


def frame3d(ax, V, elev=8, azim=-70):
    c = (V.max(0) + V.min(0)) / 2
    r = (V.max(0) - V.min(0)).max() / 2 * 0.62
    ax.set_xlim(c[0] - r, c[0] + r); ax.set_ylim(c[1] - r, c[1] + r); ax.set_zlim(c[2] - r, c[2] + r)
    ax.set_box_aspect((1, 1, 1)); ax.view_init(elev=elev, azim=azim); ax.set_axis_off()


def main():
    model = BodyModel(os.path.join(ROOT, "models", "SMPL_NEUTRAL.pkl"))
    F = model.faces
    rng = np.random.default_rng(2)
    gt, kind = sample_subject(rng, "seated")
    gt_v, gt_j = model.forward_np(gt)
    raw, obs = capture(gt_v, gt_j, F, rng, 0.25, 0.01, 0.03)
    scan, n_removed = clean_scan(raw)
    fit = fit_scan(model, scan, obs, FitConfig(use_2d=True))
    m = evaluate(fit, gt_v, gt_j, scan)
    err = per_vertex_error(fit["verts"], gt_v)
    print("scène d'illustration :", {k: round(v, 1) for k, v in m.items()})

    # 1. capture: depth + keypoints
    depth = obs["depth"].copy(); occ = obs["occluder"]
    vv, uu = np.nonzero(depth > 0)
    y0, y1, x0, x1 = vv.min() - 12, vv.max() + 12, uu.min() - 12, uu.max() + 12
    d = np.where(depth > 0, depth, np.nan)[y0:y1, x0:x1]
    fig, axes = plt.subplots(1, 2, figsize=(7.6, 4.2))
    axes[0].imshow(d, cmap="viridis_r")
    axes[0].imshow(np.where(occ[y0:y1, x0:x1], 1.0, np.nan), cmap="Greys", alpha=0.45, vmin=0, vmax=2)
    axes[0].set_title("Image de profondeur + occultant", color=INK, fontsize=10)
    kp = obs["keypoints2d"] - [x0, y0]; vis = obs["kp_visible"]
    axes[1].imshow(d, cmap="Greys_r", alpha=0.35)
    uv = obs["camera"].project(fit["joints"])[0] - [x0, y0]
    for j, p in enumerate(PARENTS):
        if p >= 0:
            axes[1].plot(uv[[p, j], 0], uv[[p, j], 1], color=PINK, lw=1.6)
    axes[1].scatter(kp[vis, 0], kp[vis, 1], marker="x", s=36, color=AMBER, lw=2, label="détectés", zorder=5)
    axes[1].scatter(kp[~vis, 0], kp[~vis, 1], marker="x", s=26, color="#9ca3af", lw=1.2, label="cachés / manqués", zorder=5)
    axes[1].plot([], [], color=PINK, label="squelette estimé")
    axes[1].legend(loc="lower center", fontsize=8, frameon=False, ncol=3, bbox_to_anchor=(0.5, -0.12))
    axes[1].set_title("Points clés 2D (caméra couleur)", color=INK, fontsize=10)
    for a in axes:
        a.set_xticks([]); a.set_yticks([])
        for s in a.spines.values(): s.set_visible(False)
    save(fig, "capture.png")

    # 2. result 3D: scan / fit coloured by error / overlay
    fig = plt.figure(figsize=(9, 3.9))
    fig.subplots_adjust(left=0, right=1, top=0.92, bottom=0.08, wspace=-0.05)
    ax = fig.add_subplot(131, projection="3d")
    P = scan[:, [0, 2, 1]] * np.array([1, -1, 1])
    ax.scatter(P[:, 0], P[:, 1], P[:, 2], s=1.2, c=AMBER, depthshade=False)
    frame3d(ax, gt_v[:, [0, 2, 1]] * np.array([1, -1, 1])); ax.set_title("Nuage partiel mesuré", fontsize=10, color=INK)
    ax = fig.add_subplot(132, projection="3d")
    V = draw_mesh(ax, fit["verts"], F, err)
    frame3d(ax, V); ax.set_title("Corps reconstruit (couleur = erreur)", fontsize=10, color=INK)
    ax = fig.add_subplot(133, projection="3d")
    draw_mesh(ax, gt_v, F, color="#d1d5db", alpha=0.35)
    V = draw_mesh(ax, fit["verts"], F, color="#60a5fa", alpha=0.75)
    frame3d(ax, V); ax.set_title("Superposé au vrai corps (gris)", fontsize=10, color=INK)
    cax = fig.add_axes([0.40, 0.07, 0.2, 0.022])
    cb = fig.colorbar(plt.cm.ScalarMappable(cmap="turbo", norm=plt.Normalize(0, 80)), cax=cax, orientation="horizontal")
    cb.set_label("erreur (mm)", fontsize=8); cb.ax.tick_params(labelsize=7)
    save(fig, "result3d.png")

    # 3. optimisation snapshots
    snaps = fit["snapshots"]
    picks = [(0, "départ"), (2, "fin étape 1 (rigide)"), (8, "fin étape 2"), (len(snaps) - 1, "résultat final")]
    fig = plt.figure(figsize=(9, 3.2))
    fig.subplots_adjust(left=0, right=1, top=0.9, bottom=0, wspace=-0.08)
    for k, (i, lab) in enumerate(picks):
        ax = fig.add_subplot(1, 4, k + 1, projection="3d")
        ax.scatter(P[:, 0], P[:, 1], P[:, 2], s=0.4, c=AMBER, depthshade=False, alpha=0.6)
        V = draw_mesh(ax, snaps[i], F, per_vertex_error(snaps[i], gt_v))
        frame3d(ax, gt_v[:, [0, 2, 1]] * np.array([1, -1, 1]), elev=10, azim=-60)
        ax.set_title(lab, fontsize=9, color=INK)
    save(fig, "optim_steps.png")

    # 4. energy terms
    cfg = FitConfig(use_2d=True)
    H = fit["history"]
    it = np.array([h["iter"] for h in H])
    terms = {"Nuage → modèle": ([h["data"] for h in H], AMBER),
             "Modèle → nuage": ([cfg.w_model * h["model"] for h in H], CYAN),
             "Points clés 2D": ([cfg.w_2d * h["kp2d"] for h in H], "#8b5cf6")}
    wp = [cfg.stages[h["stage"]][2] * h["pose"] for h in H]
    ws = [cfg.stages[h["stage"]][3] * h["shape"] + cfg.stages[h["stage"]][4] * h["angle"] for h in H]
    terms["Prior de pose"] = (wp, GREEN); terms["Prior de forme + limites"] = (ws, "#60a5fa")
    fig, ax = plt.subplots(figsize=(8, 3.2))
    ax.stackplot(it, *[v for v, _ in terms.values()], colors=[c for _, c in terms.values()], alpha=0.75,
                 labels=list(terms))
    for s, lab in zip([0, 60, 210], ["1 · rigide", "2 · pose + forme", "3 · raffinement"]):
        ax.axvline(s, color="#9ca3af", ls="--", lw=0.8)
        ax.text(s + 4, ax.get_ylim()[1] * 0.92, lab, fontsize=8.5, color=MUTED)
    ax.set_xlabel("itération"); ax.set_ylabel("énergie (pondérée)")
    ax.legend(fontsize=8, frameon=False, loc="upper right", bbox_to_anchor=(1.0, 0.82))
    ax.set_xlim(0, it.max())
    save(fig, "energy.png")

    # 5. error per region
    owner = model.layer.lbs_weights.argmax(1).cpu().numpy()
    reg = {n: err[np.isin(owner, js)].mean() for n, js in REGIONS.items()}
    fig, ax = plt.subplots(figsize=(4.6, 2.8))
    ax.bar(list(reg), list(reg.values()), color=[plt.cm.turbo(min(v / 80, 1)) for v in reg.values()], width=0.6)
    ax.set_ylabel("erreur moyenne (mm)")
    save(fig, "regions.png")

    # 6. ablation summary from the 144-fit experiment
    df = pd.read_csv(os.path.join(ROOT, "outputs", "experiments", "results.csv"))
    order = ["icp", "L2", "robust", "depth", "fusion"]
    names = ["ICP rigide", "L2", "Robuste", "Robuste\n+ priors", "Fusion\n+ RGB"]
    g = df.groupby("method")[["MPJPE_mm", "PA_MPJPE_mm", "V2V_mm"]].mean().loc[order]
    fig, ax = plt.subplots(figsize=(7, 3))
    x = np.arange(len(order)); w = 0.26
    for k, (col, c, lab) in enumerate([("MPJPE_mm", AMBER, "MPJPE"), ("PA_MPJPE_mm", CYAN, "PA-MPJPE"), ("V2V_mm", "#8b5cf6", "V2V")]):
        b = ax.bar(x + (k - 1) * w, g[col], w, color=c, label=lab)
        ax.bar_label(b, fmt="%.0f", fontsize=7, color=MUTED, padding=1)
    ax.set_xticks(x, names); ax.set_ylabel("erreur moyenne (mm)")
    ax.legend(frameon=False, fontsize=8)
    save(fig, "ablation.png")

    for name in ("robustness_occlusion.png", "robustness_noise.png"):
        src = os.path.join(ROOT, "outputs", "experiments", name)
        with open(src, "rb") as f, open(os.path.join(OUT, name), "wb") as g2:
            g2.write(f.read())
    with open(os.path.join(OUT, "illustration_metrics.txt"), "w", encoding="utf-8") as f:
        f.write(str({k: round(v, 1) for k, v in m.items()}) + f"\nremoved={n_removed}\n")


if __name__ == "__main__":
    main()
