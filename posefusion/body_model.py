"""SMPL body model wrapper.

Loads an SMPL model file (.pkl or .npz) without needing the `chumpy`
package (which does not install on recent Python / NumPy), then builds a
`smplx.SMPL` layer from it.
"""
import os
import pickle

import numpy as np
import torch
import smplx
from smplx.utils import Struct

NUM_JOINTS = 24  # SMPL kinematic joints (pelvis + 23)

JOINT_NAMES = [
    "pelvis", "l_hip", "r_hip", "spine1", "l_knee", "r_knee", "spine2",
    "l_ankle", "r_ankle", "spine3", "l_foot", "r_foot", "neck", "l_collar",
    "r_collar", "head", "l_shoulder", "r_shoulder", "l_elbow", "r_elbow",
    "l_wrist", "r_wrist", "l_hand", "r_hand",
]


class _ChumpyStub:
    """Stands in for chumpy objects while unpickling an SMPL .pkl."""

    def __init__(self, *args, **kwargs):
        pass

    def __setstate__(self, state):
        self.__dict__.update(state if isinstance(state, dict) else {})

    def to_array(self):
        if "x" in self.__dict__:
            return np.asarray(self.__dict__["x"])
        for value in self.__dict__.values():
            if isinstance(value, np.ndarray):
                return value
        raise ValueError("Could not read a chumpy array from the SMPL file")


class _SMPLUnpickler(pickle.Unpickler):
    def find_class(self, module, name):
        if module.startswith("chumpy"):
            return _ChumpyStub
        return super().find_class(module, name)


def _load_model_dict(path):
    if path.endswith(".npz"):
        return dict(np.load(path, allow_pickle=True))
    with open(path, "rb") as f:
        data = _SMPLUnpickler(f, encoding="latin1").load()
    out = {}
    for key, value in data.items():
        out[key] = value.to_array() if isinstance(value, _ChumpyStub) else value
    return out


class BodyModel:
    """Thin wrapper around smplx.SMPL returning vertices and 24 joints."""

    def __init__(self, model_path, device="cpu"):
        if not os.path.exists(model_path):
            raise FileNotFoundError(
                f"SMPL model not found: {model_path}\n"
                "Download it from https://smpl.is.tue.mpg.de (free registration) "
                "and put it in models/SMPL_NEUTRAL.pkl -- see README.md.\n"
                "To test the code without SMPL, run: python tools/make_mock_smpl.py"
            )
        data = _load_model_dict(model_path)
        self.device = device
        kwargs = {}
        if np.asarray(data["v_template"]).shape[0] != 6890:
            # non-standard mesh (the test mock): extra landmark joints are unused
            from smplx.vertex_ids import vertex_ids
            kwargs["vertex_ids"] = {k: 0 for k in vertex_ids["smplh"]}
        self.layer = smplx.SMPL(model_path="", data_struct=Struct(**data), **kwargs).to(device)
        self.layer.eval()
        for p in self.layer.parameters():
            p.requires_grad_(False)
        self.faces = np.asarray(self.layer.faces, dtype=np.int64)
        self.num_verts = int(self.layer.v_template.shape[0])

    def __call__(self, betas, global_orient, body_pose, transl):
        out = self.layer(
            betas=betas,
            global_orient=global_orient,
            body_pose=body_pose,
            transl=transl,
            return_verts=True,
        )
        return out.vertices[0], out.joints[0, :NUM_JOINTS]

    @torch.no_grad()
    def forward_np(self, params):
        """params: dict of numpy arrays (betas 10, global_orient 3, body_pose 69, transl 3)."""
        t = {k: torch.as_tensor(v, dtype=torch.float32, device=self.device)[None]
             for k, v in params.items()}
        v, j = self(t["betas"], t["global_orient"], t["body_pose"], t["transl"])
        return v.cpu().numpy(), j.cpu().numpy()
