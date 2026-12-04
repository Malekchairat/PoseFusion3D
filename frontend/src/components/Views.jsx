import { useRef, useState } from "react";
import { Bar, BarChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import Controls, { DEFAULTS } from "./Controls.jsx";
import Workspace from "./Workspace.jsx";
import Loader from "./Loader.jsx";
import { Info } from "./Steps.jsx";
import { api } from "../api.js";
import { METRICS } from "../explain.js";

function Empty({ title, children }) {
  return (
    <div className="empty">
      <div className="empty-icon">◎</div>
      <h3>{title}</h3>
      <p>{children}</p>
    </div>
  );
}

/* ───────────── Simulator ───────────── */
export function SimulatorView({ faces }) {
  const [params, setParams] = useState({ ...DEFAULTS });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function run() {
    setBusy(true); setError(null);
    try { setResult(await api.simulate(params)); } catch (e) { setError(e.message); }
    setBusy(false);
  }

  return (
    <div className="layout">
      <Controls params={params} setParams={setParams} onRun={run} busy={busy} />
      <main className="main">
        {error && <div className="error">{error}</div>}
        {busy && <Loader steps={["Simulation du capteur RGB-D", "Nettoyage du nuage (Open3D)",
                                 "Test des hypothèses de posture", "Optimisation multimodale (310 itérations)"]} />}
        {!busy && !result && (
          <Empty title="Simulez une capture en habitacle">
            Réglez la personne et le capteur à gauche, puis lancez la reconstruction. Le simulateur crée un corps
            virtuel, le « filme » avec une caméra de profondeur et une caméra couleur, puis reconstruit le corps
            entier à partir de ces mesures partielles.
          </Empty>
        )}
        {!busy && result && <Workspace faces={faces} result={result} methodKey={Object.keys(result.fits)[0]} />}
      </main>
    </div>
  );
}

/* ───────────── Compare ───────────── */
const ORDER = ["fusion", "depth", "robust", "L2", "rgb2d", "icp"];
const DESC = {
  fusion: "Profondeur + RGB 2D + priors (méthode proposée)",
  depth: "Profondeur seule, robuste + priors",
  robust: "Profondeur seule, robuste, sans priors",
  L2: "Profondeur seule, moindres carrés, sans priors",
  rgb2d: "Caméra couleur seule (type SMPLify)",
  icp: "Alignement rigide du corps moyen (Open3D)",
};

export function CompareView({ faces }) {
  const [params, setParams] = useState({ ...DEFAULTS, occlusion: 0.3, noise: 0.02 });
  const [result, setResult] = useState(null);
  const [selected, setSelected] = useState("fusion");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function run() {
    setBusy(true); setError(null);
    try { setResult(await api.compare(params)); } catch (e) { setError(e.message); }
    setBusy(false);
  }

  const rows = result ? ORDER.map((k) => ({ key: k, ...result.fits[k] })) : [];
  const best = (m) => Math.min(...rows.map((r) => r.metrics[m]));
  const chart = rows.map((r) => ({ name: r.key, MPJPE: r.metrics.MPJPE_mm, "PA-MPJPE": r.metrics.PA_MPJPE_mm, V2V: r.metrics.V2V_mm }));

  return (
    <div className="layout">
      <Controls params={params} setParams={setParams} onCompare={run} busy={busy} showMethod={false} />
      <main className="main">
        {error && <div className="error">{error}</div>}
        {busy && <Loader steps={["Simulation de la scène", "ICP rigide (Open3D)", "Profondeur L2 / robuste",
                                 "Profondeur + priors", "RGB 2D seul", "Fusion profondeur + RGB"]} slow />}
        {!busy && !result && (
          <Empty title="Étude d'ablation interactive">
            La même scène est reconstruite par six variantes de la méthode, de la plus simple (alignement rigide) à
            la méthode complète. On voit ainsi ce qu'apporte chaque composant : fonction robuste, priors,
            et fusion des deux capteurs. Compter environ une minute.
          </Empty>
        )}
        {!busy && result && (
          <>
            <div className="card compare">
              <div className="compare-table">
                <table>
                  <thead>
                    <tr><th>Méthode</th>
                      {["MPJPE_mm", "PA_MPJPE_mm", "V2V_mm", "time_s"].map((m) => (
                        <th key={m}>{METRICS[m].label} <Info text={METRICS[m].text} /></th>))}
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((r) => (
                      <tr key={r.key} className={selected === r.key ? "sel" : ""} onClick={() => setSelected(r.key)}>
                        <td><b>{r.label}</b><br /><span className="muted">{DESC[r.key]}</span></td>
                        {["MPJPE_mm", "PA_MPJPE_mm", "V2V_mm", "time_s"].map((m) => (
                          <td key={m} className={m !== "time_s" && r.metrics[m] === best(m) ? "best" : ""}>
                            {r.metrics[m].toFixed(1)}</td>))}
                      </tr>
                    ))}
                  </tbody>
                </table>
                <p className="muted">Cliquez sur une ligne pour l'afficher en 3D. En vert : meilleur score. Une seule
                  scène peut s'écarter des tendances moyennes (l'optimisation peut rester bloquée dans un minimum
                  local) : les résultats sur 144 ajustements sont dans l'onglet « La méthode ».</p>
              </div>
              <div style={{ height: 260 }}>
                <ResponsiveContainer>
                  <BarChart data={chart} margin={{ right: 10 }}>
                    <CartesianGrid stroke="#1e293b" vertical={false} />
                    <XAxis dataKey="name" stroke="#64748b" fontSize={11} />
                    <YAxis stroke="#64748b" fontSize={11} width={40} unit=" mm" />
                    <Tooltip contentStyle={{ background: "#0f172a", border: "1px solid #334155", borderRadius: 8, fontSize: 12 }}
                             formatter={(v) => `${v.toFixed(1)} mm`} />
                    <Legend wrapperStyle={{ fontSize: 11 }} />
                    <Bar dataKey="MPJPE" fill="#f5a524" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="PA-MPJPE" fill="#22d3ee" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="V2V" fill="#c084fc" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
            <Workspace faces={faces} result={result} methodKey={selected} />
          </>
        )}
      </main>
    </div>
  );
}

/* ───────────── Upload ───────────── */
export function UploadView({ faces }) {
  const [file, setFile] = useState(null);
  const [opts, setOpts] = useState({ unit: "auto", up: "+y", yaw: 0, method: "depth", depth_scale: 0.001, fx: "", fy: "", cx: "", cy: "" });
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [drag, setDrag] = useState(false);
  const input = useRef();
  const isDepth = file?.name.toLowerCase().endsWith(".png");
  const set = (k) => (e) => setOpts({ ...opts, [k]: e.target.value });

  async function run() {
    if (!file) return;
    setBusy(true); setError(null);
    const form = new FormData();
    form.append("file", file);
    Object.entries(opts).forEach(([k, v]) => form.append(k, v === "" ? 0 : v));
    try { setResult(await api.upload(form)); } catch (e) { setError(e.message); }
    setBusy(false);
  }

  return (
    <div className="layout">
      <aside className="controls">
        <section>
          <h5>Scan 3D incomplet</h5>
          <div className={`drop ${drag ? "drag" : ""}`} onClick={() => input.current.click()}
               onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)}
               onDrop={(e) => { e.preventDefault(); setDrag(false); setFile(e.dataTransfer.files[0]); }}>
            <input ref={input} type="file" hidden accept=".ply,.pcd,.xyz,.pts,.obj,.stl,.off,.npy,.png"
                   onChange={(e) => setFile(e.target.files[0])} />
            <div className="drop-icon">⇪</div>
            {file ? <b>{file.name}</b> : <span>Glissez un fichier ici ou cliquez</span>}
            <small>Nuage ou maillage : .ply .pcd .xyz .obj .stl · Image de profondeur 16 bits : .png</small>
          </div>
        </section>
        <section>
          <h5>Préparation</h5>
          <label className="field">Unités
            <select value={opts.unit} onChange={set("unit")}>
              <option value="auto">Détection automatique</option><option value="m">mètres</option>
              <option value="cm">centimètres</option><option value="mm">millimètres</option>
            </select>
          </label>
          {!isDepth && (
            <>
              <label className="field">Axe vertical du fichier
                <Info text="La plupart des exports (Polycam, glTF, Blender en Y-up) utilisent +Y. Les scanners et Blender (Z-up) utilisent souvent +Z." />
                <select value={opts.up} onChange={set("up")}>
                  {["+y", "-y", "+z", "-z"].map((u) => <option key={u}>{u}</option>)}
                </select>
              </label>
              <label className="field">Rotation autour de la verticale : {opts.yaw}°
                <Info text="La personne doit faire face au capteur (+Z). Si le corps reconstruit est de dos, tournez de 180°." />
                <input type="range" min={-180} max={180} step={15} value={opts.yaw} onChange={set("yaw")} />
              </label>
            </>
          )}
          {isDepth && (
            <div className="intr">
              <label className="field">Échelle de profondeur (m par unité)
                <input type="number" step="0.0001" value={opts.depth_scale} onChange={set("depth_scale")} /></label>
              <p className="muted">Intrinsèques de la caméra (laisser vide = estimation, champ de vision 70°) :</p>
              <div className="row4">
                {["fx", "fy", "cx", "cy"].map((k) => (
                  <input key={k} placeholder={k} type="number" value={opts[k]} onChange={set(k)} />))}
              </div>
            </div>
          )}
          <label className="field">Méthode
            <select value={opts.method} onChange={set("method")}>
              <option value="depth">Profondeur + priors (recommandé)</option>
              <option value="robust">Profondeur robuste, sans priors</option>
              <option value="icp">ICP rigide (Open3D)</option>
            </select>
          </label>
        </section>
        <div className="actions">
          <button className="primary" disabled={!file || busy} onClick={run}>{busy ? "Reconstruction…" : "Reconstruire le corps entier"}</button>
        </div>
        <p className="muted tiny">Le fichier est traité localement sur cet ordinateur, rien n'est envoyé en ligne.</p>
      </aside>
      <main className="main">
        {error && <div className="error">{error}</div>}
        {busy && <Loader steps={["Lecture du fichier", "Retrait du sol et des murs (RANSAC)", "Isolement de la personne (DBSCAN)", "Ajustement SMPL"]} />}
        {!busy && !result && (
          <Empty title="Reconstruire un corps à partir d'un vrai scan">
            Importez un scan partiel d'une personne (par exemple un scan LiDAR d'iPhone exporté depuis Polycam en .ply,
            un nuage de Kinect, ou une image de profondeur). Le sol et les murs sont retirés automatiquement, puis le
            modèle SMPL est ajusté pour reconstruire le corps complet, y compris les zones non vues.
          </Empty>
        )}
        {!busy && result && <Workspace faces={faces} result={result} methodKey={Object.keys(result.fits)[0]} />}
      </main>
    </div>
  );
}
