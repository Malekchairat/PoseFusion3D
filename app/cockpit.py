"""In-cabin scenario: a driver seen by a dashboard camera, and what the car can understand.

This module reuses the PoseFusion library as is (SMPL body model, simulated RGB-D sensor,
Open3D cleaning, multimodal fitting, metrics). It only adds a car layout around the body and
turns the reconstructed body into plain-language information (airbag distance, posture,
hands on the wheel, body size, confidence), each one computed on the *reconstructed* body.
In simulation the true body is known, so each piece of information is also checked against
the truth.
"""
import time

import numpy as np
import torch
import trimesh

import engine
from posefusion.fitting import FitConfig, fit_scan
from posefusion.metrics import evaluate, per_vertex_error, scan_to_mesh
from posefusion.sensors import capture
from posefusion.synth import sample_pose

# ------------------------------------------------------------------ car layout (metres)
# Occupant frame: y up, the driver faces +z, the driver's left is +x (door side).
WHEEL = {"center": [0.0, 0.13, 0.50], "normal": [0.0, 0.42, -0.91], "radius": 0.20, "tube": 0.018}
SEAT = {"cushion_y": -0.42, "back_z": -0.17}
CAMERA_RAIL = [[0.50, 0.60, 0.62], [0.0, 0.34, 0.86], [-0.42, 0.72, 0.62]]   # door pillar, column, mirror
CAMERA_SPOTS = {"pillar": 0.0, "column": 0.5, "mirror": 1.0}

OBJECTS = {   # name -> (size x, y, z) of a box; dragged around by the user
    "veste": [0.46, 0.07, 0.36],
    "sac": [0.30, 0.26, 0.18],
    "telephone": [0.08, 0.15, 0.02],
    "carton": [0.40, 0.32, 0.30],
}
LIGHT = {   # sensor conditions -> (depth noise m, flying pixels ratio, keypoint noise px)
    "jour": (0.006, 0.01, 2.0),
    "nuit": (0.015, 0.03, 4.0),
    "soleil": (0.030, 0.06, 6.0),
}
FAST = FitConfig(use_2d=True, prior_posture="seated", stages=[
    (30, 0.03, 0.0, 0.0, 0.0, ("global_orient", "transl")),
    (70, 0.02, 2e-2, 5e-3, 1.0, ("global_orient", "transl", "body_pose", "betas")),
    (40, 0.01, 5e-3, 1e-3, 1.0, ("global_orient", "transl", "body_pose", "betas")),
])
VARIANTS = {   # for "why fusion?": same scene, three ways of sensing it
    "rgb": ("Caméra couleur seule", FitConfig(use_depth=False, use_2d=True, prior_posture="seated", stages=FAST.stages)),
    "depth": ("Capteur de profondeur seul", FitConfig(prior_posture="seated", stages=FAST.stages)),
    "fusion": ("Les deux (PoseFusion)", FAST),
}


def _idx(joint, axis):
    return (joint - 1) * 3 + axis


def camera_position(s):
    """Point on the dashboard camera rail (quadratic Bezier), s in [0, 1]."""
    a, b, c = (np.array(p) for p in CAMERA_RAIL)
    s = float(np.clip(s, 0, 1))
    return (1 - s) ** 2 * a + 2 * (1 - s) * s * b + s ** 2 * c


def layout():
    return {"wheel": WHEEL, "seat": SEAT, "camera_rail": CAMERA_RAIL, "camera_spots": CAMERA_SPOTS,
            "objects": OBJECTS, "lights": list(LIGHT)}


def occupant(p):
    """SMPL parameters of the driver from the interface settings (no numbers shown to the user)."""
    rng = np.random.default_rng(int(p.get("seed", 1)))
    betas = np.clip(rng.normal(0.0, 0.25, size=10), -0.8, 0.8)
    betas[0] = float(p.get("stature", 0.0))
    betas[1] = -float(p.get("build", 0.0))
    go, pose = sample_pose("seated", rng, variability=0.03)
    # arms reaching the steering wheel
    pose[_idx(16, 2)] += 0.5; pose[_idx(17, 2)] -= 0.5
    pose[_idx(18, 1)] -= 0.4; pose[_idx(19, 1)] += 0.4
    lean = float(np.clip(p.get("lean", 0.0), -1.0, 1.65))                       # -1 reclined ... +1 leaning on the wheel
    for j in (3, 6, 9):
        pose[_idx(j, 0)] += 0.16 * lean
    for j in (16, 17):                                     # arms stay towards the wheel
        pose[_idx(j, 0)] -= 0.25 * lean
    raise_ = float(p.get("arm", 0.0))                      # right hand leaves the wheel (phone)
    pose[_idx(17, 2)] -= 1.1 * raise_
    pose[_idx(17, 1)] += 0.5 * raise_
    pose[_idx(19, 1)] += 1.2 * raise_
    turn = float(p.get("turn", 0.0))                       # head turned towards the passenger
    pose[_idx(15, 1)] -= 0.7 * turn
    pose[_idx(12, 1)] -= 0.3 * turn
    transl = np.array([0.0, 0.0, float(p.get("seat", 0.0))])
    params = {"betas": betas, "global_orient": go * 0.3, "body_pose": pose, "transl": transl}
    return _hands_on_wheel(params, right=raise_ < 0.05)


def _grip_points():
    c = np.array(WHEEL["center"]); n = np.array(WHEEL["normal"], float); n /= np.linalg.norm(n)
    u = np.array([1.0, 0.0, 0.0]); v = np.cross(n, u); v /= np.linalg.norm(v)
    if v[1] < 0:
        v = -v
    a = np.radians(12)
    r = WHEEL["radius"] * 1.08
    return [c + r * (np.cos(a) * u + np.sin(a) * v) + 0.035 * n,      # left hand (+x)
            c + r * (-np.cos(a) * u + np.sin(a) * v) + 0.035 * n]     # right hand


_ARM = [_idx(j, a) for j in (13, 14, 16, 17, 18, 19) for a in range(3)]


def _hands_on_wheel(params, right=True, iters=60):
    """Small inverse kinematics: bend the arms so the wrists reach the wheel rim."""
    m = engine.model()
    t = {k: torch.as_tensor(v, dtype=torch.float32)[None] for k, v in params.items()}
    base = t["body_pose"].clone()
    delta = torch.zeros(1, len(_ARM), requires_grad=True)
    targets = torch.as_tensor(np.array(_grip_points()), dtype=torch.float32)
    which = [0, 1] if right else [0]
    wrists = torch.tensor([20, 21])[which]
    opt = torch.optim.Adam([delta], lr=0.05)
    idx = torch.tensor(_ARM)
    for _ in range(iters):
        opt.zero_grad()
        pose = base.clone()
        pose[0, idx] = pose[0, idx] + delta[0]
        _, j = m(t["betas"], t["global_orient"], pose, t["transl"])
        loss = (j[wrists] - targets[which]).pow(2).sum() + 1e-3 * delta.pow(2).sum()
        loss.backward()
        opt.step()
    pose = base.clone()
    pose[0, idx] = pose[0, idx] + delta.detach()[0]
    if not right:   # the raised right arm keeps its own pose
        keep = torch.tensor([_idx(j, a) for j in (14, 17, 19) for a in range(3)])
        pose[0, keep] = base[0, keep]
    params = dict(params, body_pose=pose[0].numpy().astype(np.float64))
    return params


def _wheel_mesh():
    t = trimesh.creation.torus(WHEEL["radius"], WHEEL["tube"], major_sections=48, minor_sections=10)
    hub = trimesh.creation.cylinder(0.07, 0.05, sections=24)
    spoke = trimesh.creation.box([2 * WHEEL["radius"], 0.03, 0.012])
    m = trimesh.util.concatenate([t, hub, spoke])
    n = np.array(WHEEL["normal"], float); n /= np.linalg.norm(n)
    m.apply_transform(trimesh.geometry.align_vectors([0, 0, 1], n))
    m.apply_translation(WHEEL["center"])
    return m


def _object_meshes(objects):
    out = []
    for o in objects or []:
        size = OBJECTS.get(o.get("kind"))
        if size is None:
            continue
        b = trimesh.creation.box(size)
        b.apply_transform(trimesh.transformations.rotation_matrix(float(o.get("tilt", 0.0)), [1, 0, 0]))
        b.apply_translation(o["pos"])
        out.append(b)
    return out


def insights(joints, betas, seat, visible_fraction, s2m_mm):
    """Plain-language information computed from a body (reconstructed or true)."""
    hub = np.array(WHEEL["center"])
    n = np.array(WHEEL["normal"]); n /= np.linalg.norm(n)
    head, neck, pelvis = joints[15], joints[12], joints[0]
    d_head = float(np.linalg.norm(head - hub) * 100)
    d_chest = float(np.linalg.norm(joints[9] - hub) * 100)
    dist = min(d_head, d_chest)
    closest = head if d_head <= d_chest else joints[9]
    if dist >= 32:
        airbag = ("safe", "Déploiement normal", "L'occupant est à bonne distance du volant.")
    elif dist >= 22:
        airbag = ("warn", "Déploiement adouci", "L'occupant est proche du volant : un airbag à pleine puissance pourrait le blesser.")
    else:
        airbag = ("danger", "Hors position", "L'occupant est trop près du volant : la voiture devrait l'alerter et adapter l'airbag.")

    trunk = neck - pelvis
    angle = float(np.degrees(np.arctan2(trunk[2], trunk[1])))   # 0 = upright, + = forward
    if angle > 10:
        posture = ("warn", "Penché vers l'avant")
    elif angle < -10:
        posture = ("warn", "Très incliné en arrière")
    else:
        posture = ("safe", "Position de conduite normale")

    c = np.array(WHEEL["center"])
    hands = 0
    for w in (joints[20], joints[21]):
        r = w - c
        off = r @ n
        radial = np.linalg.norm(r - off * n)
        if abs(radial - WHEEL["radius"]) < 0.10 and abs(off) < 0.12:
            hands += 1
    hands_lvl = "safe" if hands == 2 else ("warn" if hands == 1 else "danger")
    hands_txt = ["Aucune main sur le volant", "Une seule main sur le volant", "Deux mains sur le volant"][hands]

    m = engine.body_measures(betas)
    h = m["height_cm"]
    size = "petit gabarit" if h < 163 else ("grand gabarit" if h > 182 else "gabarit moyen")

    if visible_fraction > 0.6 and s2m_mm < 15:
        conf = ("safe", "Élevée")
    elif visible_fraction > 0.35 and s2m_mm < 25:
        conf = ("warn", "Moyenne")
    else:
        conf = ("danger", "Faible")
    return {
        "airbag": {"level": airbag[0], "title": airbag[1], "text": airbag[2], "distance_cm": dist,
                   "point": [round(float(v), 4) for v in closest]},
        "posture": {"level": posture[0], "title": posture[1], "angle_deg": angle},
        "hands": {"level": hands_lvl, "title": hands_txt, "count": hands},
        "occupant": {"height_cm": h, "weight_kg": m["weight_kg"], "size": size},
        "visibility": {"fraction": visible_fraction},
        "confidence": {"level": conf[0], "title": conf[1]},
    }


def preview(p):
    """Only the true body: instant feedback while the user drags things around."""
    m = engine.model()
    v, j = m.forward_np(occupant(p))
    return {"verts": engine._r(v, 3), "joints": engine._r(j, 3)}


def _capture(p, gt_v, gt_j, rng):
    noise, outl, kp = LIGHT.get(p.get("light", "jour"), LIGHT["jour"])
    occ = [_wheel_mesh()] + _object_meshes(p.get("objects"))
    cam_pos = camera_position(p.get("camera", 0.75))
    target = gt_j[9] * 0.6 + gt_j[0] * 0.4
    raw, obs = capture(gt_v, gt_j, engine.model().faces, rng, noise=noise, outliers=outl,
                       kp_noise_px=kp, occluders=[(o.vertices, o.faces) for o in occ],
                       cam_position=cam_pos, cam_target=target)
    keep = engine._clean_with_mask(raw)
    return raw, raw[keep], obs


def _fit(scan, obs, cfg):
    with engine._lock:
        return fit_scan(engine.model(), scan, obs, cfg, init_kind="seated", snapshot_every=10)


def _variant_payload(fit, scan, gt_v, gt_j, gt_info, obs, seat):
    info = insights(fit["joints"], fit["params"]["betas"], seat, obs["visible_fraction"],
                    float(scan_to_mesh(scan, fit["verts"])))
    met = evaluate(fit, gt_v, gt_j, scan)
    err = per_vertex_error(fit["verts"], gt_v)
    check = {
        "joint_error_cm": met["MPJPE_mm"] / 10,
        "airbag_error_cm": abs(info["airbag"]["distance_cm"] - gt_info["airbag"]["distance_cm"]),
        "height_error_cm": abs(info["occupant"]["height_cm"] - gt_info["occupant"]["height_cm"]),
        "same_airbag": info["airbag"]["level"] == gt_info["airbag"]["level"],
        "same_posture": info["posture"]["title"] == gt_info["posture"]["title"],
        "same_hands": info["hands"]["count"] == gt_info["hands"]["count"],
    }
    return {"verts": engine._r(fit["verts"], 3), "joints": engine._r(fit["joints"], 3),
            "vertex_error": engine._r(err * 1000, 0), "insights": info, "check": check,
            "metrics": met, "time_s": fit["time_s"]}


def analyse(p):
    t0 = time.perf_counter()
    m = engine.model()
    gt = occupant(p)
    gt_v, gt_j = m.forward_np(gt)
    rng = np.random.default_rng(int(p.get("seed", 1)) + 17)
    raw, scan, obs = _capture(p, gt_v, gt_j, rng)
    seat = float(p.get("seat", 0.0))
    gt_info = insights(gt_j, gt["betas"], seat, obs["visible_fraction"], 0.0)
    fit = _fit(scan, obs, FAST)
    out = _variant_payload(fit, scan, gt_v, gt_j, gt_info, obs, seat)
    out.update({
        "snapshots": [engine._r(s, 3) for s in fit["snapshots"]],
        "truth": {"verts": engine._r(gt_v, 3), "joints": engine._r(gt_j, 3), "insights": gt_info},
        "scan": engine._r(scan, 3), "n_hidden_points": int(len(raw) - len(scan)),
        "camera": {"center": engine._r(obs["camera"].center, 3),
                   "target": engine._r(gt_j[9] * 0.6 + gt_j[0] * 0.4, 3)},
        "keypoints_visible": int(obs["kp_visible"].sum()),
        "elapsed_s": time.perf_counter() - t0,
    })
    return out


def compare(p):
    """Same scene seen three ways: colour camera only, depth only, both (PoseFusion)."""
    m = engine.model()
    gt = occupant(p)
    gt_v, gt_j = m.forward_np(gt)
    rng = np.random.default_rng(int(p.get("seed", 1)) + 17)
    _, scan, obs = _capture(p, gt_v, gt_j, rng)
    seat = float(p.get("seat", 0.0))
    gt_info = insights(gt_j, gt["betas"], seat, obs["visible_fraction"], 0.0)
    out = {"truth": {"verts": engine._r(gt_v, 3), "insights": gt_info}, "variants": {}}
    for key, (label, cfg) in VARIANTS.items():
        fit = _fit(scan, obs, cfg)
        out["variants"][key] = dict(_variant_payload(fit, scan, gt_v, gt_j, gt_info, obs, seat), label=label)
    return out
