"""One subject end to end: simulated RGB-D capture -> cleaning -> multimodal SMPL fit
-> metrics -> interactive HTML report.

    python run_demo.py --pose seated --occlusion 0.25 --noise 0.01 --open
    python run_demo.py --view          # also opens a native Open3D 3D window
"""
import argparse
import json
import os
import webbrowser

import numpy as np
import trimesh

from posefusion.body_model import BodyModel
from posefusion.fitting import FitConfig, fit_scan
from posefusion.metrics import evaluate
from posefusion.pointcloud import clean_scan, show
from posefusion.sensors import capture
from posefusion.synth import sample_subject
from posefusion.viz import write_report


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--model", default="models/SMPL_NEUTRAL.pkl")
    ap.add_argument("--pose", choices=["standing", "seated"], default="seated")
    ap.add_argument("--occlusion", type=float, default=0.25, help="fraction of body height hidden")
    ap.add_argument("--noise", type=float, default=0.01, help="depth noise std (m)")
    ap.add_argument("--outliers", type=float, default=0.03, help="fraction of flying pixels")
    ap.add_argument("--no-2d", action="store_true", help="depth only (no RGB keypoints)")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--out", default="outputs/demo")
    ap.add_argument("--open", action="store_true", help="open the report in the browser")
    ap.add_argument("--view", action="store_true", help="open an Open3D 3D window")
    args = ap.parse_args()

    os.makedirs(args.out, exist_ok=True)
    rng = np.random.default_rng(args.seed)
    model = BodyModel(args.model)

    gt_params, kind = sample_subject(rng, args.pose)
    gt_verts, gt_joints = model.forward_np(gt_params)
    raw, obs = capture(gt_verts, gt_joints, model.faces, rng, args.occlusion,
                       args.noise, args.outliers)
    scan, n_removed = clean_scan(raw)
    print(f"Capture: {len(raw)} points, {n_removed} removed by Open3D cleaning, "
          f"{int(obs['kp_visible'].sum())}/24 keypoints visible, pose={kind}")

    cfg = FitConfig(use_2d=not args.no_2d)
    fit = fit_scan(model, scan, obs, cfg)
    metrics = evaluate(fit, gt_verts, gt_joints, scan)
    for k, v in metrics.items():
        print(f"  {k:16s} {v:.2f}")
    print(f"  chosen initialisation: {fit['init']}")

    trimesh.Trimesh(fit["verts"], model.faces, process=False).export(f"{args.out}/fitted.obj")
    trimesh.Trimesh(gt_verts, model.faces, process=False).export(f"{args.out}/ground_truth.obj")
    trimesh.PointCloud(scan).export(f"{args.out}/scan.ply")
    with open(f"{args.out}/metrics.json", "w") as f:
        json.dump(metrics, f, indent=2)

    report = f"{args.out}/report.html"
    write_report(report, "PoseFusion 3D : fusion profondeur + RGB pour l'estimation SMPL",
                 scan, gt_verts, gt_joints, fit, model.faces, metrics,
                 {"posture": kind, "occultation": f"{args.occlusion:.0%}",
                  "bruit": f"{args.noise * 1000:.0f} mm", "pixels aberrants": f"{args.outliers:.0%}",
                  "points": len(scan), "retirés (Open3D)": n_removed,
                  "points clés visibles": f"{int(obs['kp_visible'].sum())}/24",
                  "modalités": "profondeur" if args.no_2d else "profondeur + RGB 2D",
                  "initialisation": fit["init"]}, obs)
    print(f"Report: {os.path.abspath(report)}")
    if args.open:
        webbrowser.open("file://" + os.path.abspath(report))
    if args.view:
        show(scan, fit["verts"], gt_verts, model.faces)


if __name__ == "__main__":
    main()
