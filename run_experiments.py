"""Experiments and ablation study.

Robustness to occlusion and to sensor noise, for six variants:
  icp       rigid point-to-plane ICP of the mean body (Open3D baseline)
  L2        depth only, plain least squares, no priors
  robust    depth only, Geman-McClure, no priors
  depth     depth only, Geman-McClure + pose/shape/joint-limit priors
  rgb2d     RGB 2D keypoints only + priors (SMPLify-like, no depth)
  fusion    depth + RGB 2D keypoints + priors (proposed)

    python run_experiments.py              # ~3 subjects per condition
    python run_experiments.py --quick      # fast check
"""
import argparse
import os

import matplotlib
matplotlib.use("Agg")
import matplotlib.pyplot as plt
import numpy as np
import pandas as pd

from posefusion.body_model import BodyModel
from posefusion.fitting import FitConfig, fit_scan
from posefusion.metrics import evaluate
from posefusion.pointcloud import clean_scan, icp_baseline
from posefusion.sensors import capture
from posefusion.synth import sample_subject

METHODS = {
    "icp": None,
    "L2": FitConfig(robust=False, use_priors=False),
    "robust": FitConfig(use_priors=False),
    "depth": FitConfig(),
    "rgb2d": FitConfig(use_depth=False, use_2d=True),
    "fusion": FitConfig(use_2d=True),
}
COLORS = {"icp": "#9aa5b1", "L2": "#e8a33d", "robust": "#3d8fe8", "depth": "#2fb36b",
          "rgb2d": "#c792ea", "fusion": "#e5534b"}


def conditions(quick):
    occ = [0.0, 0.3] if quick else [0.0, 0.15, 0.3, 0.45]
    noise = [0.0, 0.03] if quick else [0.0, 0.01, 0.02, 0.04]
    conds = [("occlusion", o, 0.01) for o in occ] + [("noise", 0.15, n) for n in noise]
    return conds


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="models/SMPL_NEUTRAL.pkl")
    ap.add_argument("--subjects", type=int, default=3)
    ap.add_argument("--quick", action="store_true")
    ap.add_argument("--out", default="outputs/experiments")
    args = ap.parse_args()
    if args.quick:
        args.subjects = 1
    os.makedirs(args.out, exist_ok=True)
    model = BodyModel(args.model)

    rows = []
    for sweep, occ, noise in conditions(args.quick):
        for s in range(args.subjects):
            rng = np.random.default_rng(1000 + s)          # same subjects in every condition
            gt, kind = sample_subject(rng, ["standing", "seated"][s % 2])
            gt_v, gt_j = model.forward_np(gt)
            raw, obs = capture(gt_v, gt_j, model.faces, rng, occ, noise, 0.03)
            scan, _ = clean_scan(raw)
            for name, cfg in METHODS.items():
                fit = icp_baseline(model, scan) if cfg is None else fit_scan(model, scan, obs, cfg)
                m = evaluate(fit, gt_v, gt_j, scan)
                rows.append(dict(sweep=sweep, occlusion=occ, noise_mm=noise * 1000,
                                 subject=s, pose=kind, method=name, **m))
                print(f"[{sweep} occ={occ:.2f} noise={noise*1000:.0f}mm s{s} {name:6s}] "
                      f"MPJPE={m['MPJPE_mm']:.1f}  PA={m['PA_MPJPE_mm']:.1f}  "
                      f"V2V={m['V2V_mm']:.1f}  t={m['time_s']:.1f}s")

    df = pd.DataFrame(rows)
    df.to_csv(f"{args.out}/results.csv", index=False)
    metrics = ["MPJPE_mm", "PA_MPJPE_mm", "V2V_mm", "scan_to_mesh_mm", "time_s"]
    summary = df.groupby(["sweep", "occlusion", "noise_mm", "method"])[metrics].mean().round(1)
    summary.to_csv(f"{args.out}/summary.csv")
    overall = df.groupby("method")[metrics].agg(["mean", "std"]).round(1)
    overall = overall.reindex(list(METHODS))
    with open(f"{args.out}/summary.md", "w", encoding="utf-8") as f:
        f.write("# Résultats moyens par méthode (toutes conditions)\n\n")
        f.write(overall.to_markdown() + "\n\n# Détail par condition\n\n")
        f.write(summary.to_markdown() + "\n")
    print(overall)

    for sweep, xcol, xlabel in (("occlusion", "occlusion", "taux d'occultation"),
                                ("noise", "noise_mm", "bruit capteur σ (mm)")):
        sub = df[df.sweep == sweep]
        fig, axes = plt.subplots(1, 3, figsize=(13, 3.8))
        for ax, metric, title in zip(axes, ["MPJPE_mm", "PA_MPJPE_mm", "V2V_mm"],
                                     ["MPJPE (mm)", "PA-MPJPE (mm)", "V2V (mm)"]):
            for name in METHODS:
                g = sub[sub.method == name].groupby(xcol)[metric]
                mean, std = g.mean(), g.std().fillna(0)
                ax.plot(mean.index, mean.values, "o-", color=COLORS[name], label=name, lw=2)
                ax.fill_between(mean.index, mean - std, mean + std, color=COLORS[name], alpha=0.12)
            ax.set_title(title); ax.set_xlabel(xlabel); ax.grid(alpha=0.3)
        axes[0].legend()
        fig.tight_layout()
        fig.savefig(f"{args.out}/robustness_{sweep}.png", dpi=150)
        plt.close(fig)
    print(f"Results in {os.path.abspath(args.out)}")


if __name__ == "__main__":
    main()
