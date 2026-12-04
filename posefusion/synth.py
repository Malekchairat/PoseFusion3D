"""Ground-truth subjects: SMPL shape and posture (standing, or seated like a driver).

The simulated sensor observations are produced in sensors.py.
"""
import numpy as np


def _set(pose, joint, axis, value):
    # body_pose holds joints 1..23, 3 axis-angle values each
    pose[(joint - 1) * 3 + axis] = value


def sample_pose(kind, rng, variability=0.08):
    """Return (global_orient[3], body_pose[69]) for a 'standing' or 'seated' body."""
    pose = np.zeros(69)
    if kind == "standing":
        _set(pose, 16, 2, -1.2)   # left shoulder: arm down
        _set(pose, 17, 2, 1.2)    # right shoulder: arm down
        _set(pose, 18, 1, -0.3)   # elbows slightly bent
        _set(pose, 19, 1, 0.3)
    elif kind == "seated":
        _set(pose, 1, 0, -1.45)   # hips flexed (thighs forward)
        _set(pose, 2, 0, -1.45)
        _set(pose, 4, 0, 1.35)    # knees bent (shins down)
        _set(pose, 5, 0, 1.35)
        _set(pose, 3, 0, 0.15)    # trunk slightly reclined
        _set(pose, 16, 1, -0.9)   # arms forward (hands on the wheel)
        _set(pose, 17, 1, 0.9)
        _set(pose, 16, 2, -0.6)
        _set(pose, 17, 2, 0.6)
        _set(pose, 18, 1, -0.7)   # elbows bent
        _set(pose, 19, 1, 0.7)
    else:
        raise ValueError(kind)
    pose += rng.normal(0.0, variability, size=69)   # natural variability
    global_orient = rng.normal(0.0, 0.05, size=3)   # small body rotation
    return global_orient, pose


def sample_subject(rng, kind=None):
    kind = kind or rng.choice(["standing", "seated"])
    global_orient, body_pose = sample_pose(kind, rng)
    return {
        "betas": np.clip(rng.normal(0.0, 1.0, size=10), -2.5, 2.5),
        "global_orient": global_orient,
        "body_pose": body_pose,
        "transl": np.zeros(3),
    }, kind
