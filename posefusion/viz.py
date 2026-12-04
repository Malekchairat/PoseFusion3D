"""Interactive HTML viewer (Plotly): opens in any web browser, no 3D software needed."""
import html

import numpy as np
import plotly.graph_objects as go

from .body_model import JOINT_NAMES
from .metrics import per_vertex_error, per_joint_error

PARENTS = [-1, 0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 9, 9, 12, 13, 14, 16, 17, 18, 19, 20, 21]

_SCENE = dict(
    xaxis=dict(visible=False), yaxis=dict(visible=False), zaxis=dict(visible=False),
    aspectmode="data", bgcolor="#0f1419",
    camera=dict(up=dict(x=0, y=1, z=0), eye=dict(x=0.9, y=0.4, z=1.6)),
)


def _mesh(verts, faces, name, color=None, intensity=None, opacity=1.0, showscale=False):
    kw = dict(x=verts[:, 0], y=verts[:, 1], z=verts[:, 2],
              i=faces[:, 0], j=faces[:, 1], k=faces[:, 2],
              name=name, showlegend=True, opacity=opacity, flatshading=False,
              lighting=dict(ambient=0.45, diffuse=0.8, specular=0.2, roughness=0.6),
              lightposition=dict(x=100, y=200, z=300))
    if intensity is not None:
        kw.update(intensity=intensity, colorscale="Turbo", cmin=0,
                  cmax=float(np.percentile(intensity, 98)), showscale=showscale,
                  colorbar=dict(title="erreur (mm)", x=0.02, len=0.6))
    else:
        kw.update(color=color)
    return go.Mesh3d(**kw)


def _skeleton(joints, name, color):
    xs, ys, zs = [], [], []
    for j, p in enumerate(PARENTS):
        if p < 0:
            continue
        for a in (p, j):
            xs.append(joints[a, 0]); ys.append(joints[a, 1]); zs.append(joints[a, 2])
        xs.append(None); ys.append(None); zs.append(None)
    return go.Scatter3d(x=xs, y=ys, z=zs, mode="lines+markers", name=name,
                        line=dict(color=color, width=6), marker=dict(size=3, color=color),
                        visible="legendonly")


def viewer_figure(scan, gt_verts, gt_joints, fit, faces):
    err = per_vertex_error(fit["verts"], gt_verts)
    traces = [
        go.Scatter3d(x=scan[:, 0], y=scan[:, 1], z=scan[:, 2], mode="markers",
                     name="Nuage LiDAR partiel", marker=dict(size=1.8, color="#ffb454")),
        _mesh(fit["verts"], faces, "SMPL ajusté (couleur = erreur)", intensity=err,
              showscale=True),
        _mesh(gt_verts, faces, "Vérité terrain", color="#9aa5b1", opacity=0.25),
        _skeleton(gt_joints, "Squelette vérité terrain", "#59c2ff"),
        _skeleton(fit["joints"], "Squelette estimé", "#ff6b6b"),
    ]
    traces[2].visible = "legendonly"
    fig = go.Figure(traces)

    # animation of the optimisation: fitted mesh (trace 1) over the iterations
    snaps = fit["snapshots"]
    step = max(1, len(snaps) // 20)
    idx = list(range(0, len(snaps), step))
    if idx[-1] != len(snaps) - 1:
        idx.append(len(snaps) - 1)
    frames = []
    for n, i in enumerate(idx):
        v = snaps[i]
        frames.append(go.Frame(
            name=str(n), traces=[1],
            data=[go.Mesh3d(x=v[:, 0], y=v[:, 1], z=v[:, 2],
                            intensity=per_vertex_error(v, gt_verts))]))
    fig.frames = frames
    fig.update_layout(
        scene=_SCENE, paper_bgcolor="#0f1419", font=dict(color="#e6e1cf"),
        margin=dict(l=0, r=0, t=10, b=0), height=720,
        legend=dict(x=0.78, y=0.95, bgcolor="rgba(0,0,0,0.4)"),
        updatemenus=[dict(type="buttons", x=0.02, y=0.06, xanchor="left",
                          buttons=[dict(label="▶ Optimisation", method="animate",
                                        args=[None, dict(frame=dict(duration=180, redraw=True),
                                                         fromcurrent=False)])])],
        sliders=[dict(x=0.15, y=0.06, len=0.6, currentvalue=dict(prefix="étape "),
                      steps=[dict(label=str(n), method="animate",
                                  args=[[str(n)], dict(mode="immediate",
                                                       frame=dict(duration=0, redraw=True))])
                             for n in range(len(frames))])],
    )
    return fig


def loss_figure(history):
    it = [h["iter"] for h in history]
    fig = go.Figure()
    for key, color in (("total", "#e6e1cf"), ("data", "#ffb454"), ("model", "#59c2ff"),
                       ("kp2d", "#c792ea")):
        if not any(h.get(key, 0) > 0 for h in history):
            continue
        fig.add_trace(go.Scatter(x=it, y=[max(h[key], 1e-6) for h in history],
                                 name=key, line=dict(color=color)))
    for h0, h1 in zip(history[:-1], history[1:]):
        if h1["stage"] != h0["stage"]:
            fig.add_vline(x=h1["iter"], line_dash="dash", line_color="#5c6773")
    fig.update_layout(yaxis_type="log", height=320, paper_bgcolor="#0f1419",
                      plot_bgcolor="#141a21", font=dict(color="#e6e1cf"),
                      margin=dict(l=50, r=10, t=30, b=40),
                      title="Énergie au cours de l'optimisation (étapes : rigide → pose+forme → raffinement)",
                      xaxis_title="itération")
    return fig


def sensor_figure(obs, fit):
    """Depth image seen by the sensor + 2D keypoints (RGB modality)."""
    from plotly.subplots import make_subplots
    depth = obs["depth"].copy()
    depth[depth <= 0] = np.nan
    cam = obs["camera"]
    fit_uv, _ = cam.project(fit["joints"])
    kp, vis = obs["keypoints2d"], obs["kp_visible"]

    fig = make_subplots(1, 2, subplot_titles=(
        "Image de profondeur (capteur ToF/LiDAR simulé)",
        "Points clés 2D (modalité RGB) : détectés vs reprojetés"))
    fig.add_trace(go.Heatmap(z=depth, colorscale="Viridis", colorbar=dict(title="m", x=0.45),
                             hovertemplate="u=%{x} v=%{y} z=%{z:.2f} m<extra></extra>"), 1, 1)
    occ = np.where(obs["occluder"], 1.0, np.nan)
    fig.add_trace(go.Heatmap(z=occ, colorscale=[[0, "#5c6773"], [1, "#5c6773"]],
                             showscale=False, opacity=0.6, hoverinfo="skip",
                             name="occultant"), 1, 1)
    fig.add_trace(go.Heatmap(z=depth, colorscale="Greys", showscale=False, opacity=0.5,
                             hoverinfo="skip"), 1, 2)
    fig.add_trace(go.Scatter(x=kp[vis, 0], y=kp[vis, 1], mode="markers", name="détectés (visibles)",
                             marker=dict(color="#ffb454", size=8, symbol="x")), 1, 2)
    fig.add_trace(go.Scatter(x=kp[~vis, 0], y=kp[~vis, 1], mode="markers",
                             name="manquants / occultés",
                             marker=dict(color="#5c6773", size=7, symbol="x-open")), 1, 2)
    xs, ys = [], []
    for j, p in enumerate(PARENTS):
        if p >= 0:
            xs += [fit_uv[p, 0], fit_uv[j, 0], None]; ys += [fit_uv[p, 1], fit_uv[j, 1], None]
    fig.add_trace(go.Scatter(x=xs, y=ys, mode="lines+markers", name="squelette estimé reprojeté",
                             line=dict(color="#ff6b6b", width=2), marker=dict(size=4)), 1, 2)
    for c in (1, 2):
        fig.update_yaxes(autorange="reversed", scaleanchor=f"x{'' if c == 1 else 2}",
                         showgrid=False, row=1, col=c)
        fig.update_xaxes(showgrid=False, row=1, col=c)
    fig.update_layout(height=430, paper_bgcolor="#0f1419", plot_bgcolor="#0f1419",
                      font=dict(color="#e6e1cf"), margin=dict(l=40, r=10, t=40, b=30),
                      legend=dict(orientation="h", y=-0.08))
    return fig


def joint_error_figure(fit, gt_joints):
    err = per_joint_error(fit["joints"], gt_joints)
    fig = go.Figure(go.Bar(x=JOINT_NAMES, y=err, marker_color="#59c2ff"))
    fig.update_layout(height=300, paper_bgcolor="#0f1419", plot_bgcolor="#141a21",
                      font=dict(color="#e6e1cf"), margin=dict(l=50, r=10, t=30, b=80),
                      title="Erreur par articulation (mm)")
    return fig


def write_report(path, title, scan, gt_verts, gt_joints, fit, faces, metrics, info, obs):
    labels = {"MPJPE_mm": ("MPJPE", "mm"), "PA_MPJPE_mm": ("PA-MPJPE", "mm"),
              "V2V_mm": ("Vertex-to-vertex", "mm"), "scan_to_mesh_mm": ("Scan → maillage", "mm"),
              "time_s": ("Temps d'optimisation", "s"), "iterations": ("Itérations", "")}
    cards = "".join(
        f'<div class="card"><div class="v">{metrics[k]:.{0 if k == "iterations" else 1}f}'
        f'<span class="u"> {u}</span></div><div class="k">{html.escape(lab)}</div></div>'
        for k, (lab, u) in labels.items() if k in metrics)
    desc = " · ".join(f"{html.escape(str(k))} : {html.escape(str(v))}" for k, v in info.items())
    parts = [
        viewer_figure(scan, gt_verts, gt_joints, fit, faces).to_html(
            full_html=False, include_plotlyjs=True, auto_play=False),
        sensor_figure(obs, fit).to_html(full_html=False, include_plotlyjs=False),
        loss_figure(fit["history"]).to_html(full_html=False, include_plotlyjs=False),
        joint_error_figure(fit, gt_joints).to_html(full_html=False, include_plotlyjs=False),
    ]
    page = f"""<!DOCTYPE html><html lang="fr"><head><meta charset="utf-8">
<title>{html.escape(title)}</title>
<style>
body{{margin:0;background:#0f1419;color:#e6e1cf;font-family:Segoe UI,Arial,sans-serif}}
header{{padding:18px 28px;border-bottom:1px solid #253340}}
h1{{margin:0;font-size:22px}} .sub{{color:#8a96a3;font-size:13px;margin-top:4px}}
.cards{{display:flex;gap:12px;padding:16px 28px;flex-wrap:wrap}}
.card{{background:#141a21;border:1px solid #253340;border-radius:8px;padding:10px 16px;min-width:110px}}
.v{{font-size:22px;font-weight:600;color:#ffb454}} .u{{font-size:13px;color:#8a96a3;font-weight:400}}.k{{font-size:12px;color:#8a96a3}}
.panel{{padding:0 28px 18px}}
.hint{{color:#8a96a3;font-size:12px;padding:0 28px 8px}}
</style></head><body>
<header><h1>{html.escape(title)}</h1><div class="sub">{desc}</div></header>
<div class="cards">{cards}</div>
<div class="hint">Clic-glisser pour tourner, molette pour zoomer, clic sur la légende pour afficher/masquer
(vérité terrain, squelettes). Le bouton ▶ rejoue l'optimisation.</div>
<div class="panel">{parts[0]}</div>
<div class="panel">{parts[1]}</div>
<div class="panel">{parts[2]}</div>
<div class="panel">{parts[3]}</div>
</body></html>"""
    with open(path, "w", encoding="utf-8") as f:
        f.write(page)
