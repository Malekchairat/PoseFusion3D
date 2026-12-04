"""Build a crude SMPL-compatible *mock* body (models/MOCK_SMPL.npz).

ONLY for checking that the installation and the code run before the real
SMPL model is downloaded. It is a stick figure (cylinders + spheres) with the
SMPL skeleton; results obtained with it are not meaningful.
"""
import os

import numpy as np
import trimesh

PARENTS = [-1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14, 16, 17, 18, 19, 20, 21]
JOINTS = np.array([
    [0, 0, 0], [0.06, -0.09, 0], [-0.06, -0.09, 0], [0, 0.11, 0], [0.1, -0.47, 0],
    [-0.1, -0.47, 0], [0, 0.24, 0], [0.08, -0.87, -0.03], [-0.08, -0.87, -0.03],
    [0, 0.29, 0], [0.11, -0.93, 0.1], [-0.11, -0.93, 0.1], [0, 0.5, 0], [0.08, 0.4, 0],
    [-0.08, 0.4, 0], [0, 0.6, 0.03], [0.18, 0.42, 0], [-0.18, 0.42, 0], [0.43, 0.4, 0],
    [-0.43, 0.4, 0], [0.68, 0.41, 0], [-0.68, 0.41, 0], [0.76, 0.40, 0], [-0.76, 0.40, 0],
], dtype=float)
TORSO = {3, 6, 9, 12}


def main(out="models/MOCK_SMPL.npz"):
    parts, owners, sphere_of = [], [], {}
    for j, p in enumerate(PARENTS):
        sph = trimesh.creation.icosphere(subdivisions=1, radius=0.1 if j == 15 else 0.05)
        sph.apply_translation(JOINTS[j])
        sphere_of[j] = len(parts)
        parts.append(sph); owners.append(j)
        if p >= 0:
            r = 0.1 if j in TORSO else 0.045
            cyl = trimesh.creation.cylinder(radius=r, segment=[JOINTS[p], JOINTS[j]], sections=12)
            cyl = cyl.subdivide()
            parts.append(cyl); owners.append(p)

    verts, faces, weights_idx, offset, ranges = [], [], [], 0, []
    for mesh, owner in zip(parts, owners):
        verts.append(mesh.vertices); faces.append(mesh.faces + offset)
        weights_idx += [owner] * len(mesh.vertices)
        ranges.append((offset, offset + len(mesh.vertices)))
        offset += len(mesh.vertices)
    v = np.vstack(verts); f = np.vstack(faces); V = len(v)

    weights = np.zeros((V, 24)); weights[np.arange(V), weights_idx] = 1.0
    J_reg = np.zeros((24, V))
    for j in range(24):
        a, b = ranges[sphere_of[j]]
        J_reg[j, a:b] = 1.0 / (b - a)

    rng = np.random.default_rng(0)
    shapedirs = rng.normal(0, 0.003, size=(V, 3, 10))
    shapedirs[:, :, 0] = v * 0.06                       # beta0: overall size
    shapedirs[:, 0, 1] = v[:, 0] * 0.08                 # beta1: width
    shapedirs[:, 2, 1] = v[:, 2] * 0.08

    os.makedirs(os.path.dirname(out), exist_ok=True)
    np.savez(out, v_template=v, f=f, weights=weights, J_regressor=J_reg,
             shapedirs=shapedirs, posedirs=np.zeros((V, 3, 207)),
             kintree_table=np.array([[4294967295] + PARENTS[1:], list(range(24))]))
    print(f"Mock model written to {out} ({V} vertices). For testing only.")


if __name__ == "__main__":
    main()
