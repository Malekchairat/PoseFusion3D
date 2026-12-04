import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Cell, ReferenceArea, ResponsiveContainer,
  Tooltip, XAxis, YAxis, Legend,
} from "recharts";
import { METRICS, TERMS, STAGES, POSES } from "../explain.js";
import { turboCss } from "../colormap.js";

const axis = { stroke: "#64748b", fontSize: 11 };
const tip = { contentStyle: { background: "#0f172a", border: "1px solid #334155", borderRadius: 8, fontSize: 12 } };

export function Info({ text }) {
  return <span className="info" tabIndex={0}>?<span className="info-pop">{text}</span></span>;
}

export function MetricCard({ k, value, hint }) {
  const m = METRICS[k] || { label: k, unit: "" };
  return (
    <div className="metric">
      <div className="metric-v">{value == null ? "—" : value.toFixed(k === "time_s" ? 1 : 1)}<small>{m.unit}</small></div>
      <div className="metric-k">{m.label} {m.text && <Info text={m.text} />}</div>
      {hint && <div className="metric-hint">{hint}</div>}
    </div>
  );
}

/* 1 ─ Capture */
export function StepCapture({ result }) {
  const c = result.capture;
  if (result.mode === "upload") {
    return (
      <div className="step-grid">
        <div>
          <h4>Fichier importé</h4>
          <p>{c.n_raw.toLocaleString("fr")} points lus. Préparation automatique (Open3D) :</p>
          <ul className="log">{result.log.map((l, i) => <li key={i}>{l}</li>)}</ul>
        </div>
        <div className="explain">
          <h4>Pourquoi ces étapes ?</h4>
          <p>Un vrai scan contient le sol, les murs ou le siège. On retire les <b>grands plans</b> (RANSAC),
            puis on garde l'<b>amas de points</b> qui correspond à la personne (DBSCAN). Le nuage est enfin
            remis en mètres, orienté (haut = +Y, face = +Z) et sous-échantillonné.</p>
        </div>
      </div>
    );
  }
  const [W, H] = c.image_size;
  const kp = c.keypoints2d, vis = c.kp_visible;
  const key = Object.keys(c.kp_fit)[0];
  const fitKp = c.kp_fit[key];
  const parents = result.parents;
  return (
    <div className="step-grid three">
      <figure className="sensor-img">
        <div className="img-wrap">
          <img src={c.depth_png} alt="image de profondeur" />
        </div>
        <figcaption>
          <b>Image de profondeur</b> (caméra ToF/LiDAR simulée, {c.sensor_resolution.join("×")} px, recadrée sur la personne). Jaune = proche, violet = loin.
          La bande grise est l'<b>occultant</b> (volant/tableau de bord) : aucune mesure derrière.
        </figcaption>
      </figure>
      <figure className="sensor-img">
        <div className="img-wrap">
          <img src={c.depth_png} alt="" style={{ opacity: 0.35, filter: "grayscale(1)" }} />
          <svg viewBox={`0 0 ${W} ${H}`} className="overlay">
            {parents.map((p, j) => p >= 0 && (
              <line key={j} x1={fitKp[p][0]} y1={fitKp[p][1]} x2={fitKp[j][0]} y2={fitKp[j][1]}
                    stroke="#f472b6" strokeWidth={1.4} />
            ))}
            {kp.map((p, i) => (
              <g key={i} transform={`translate(${p[0]},${p[1]})`}>
                <path d="M-3,-3L3,3M3,-3L-3,3" stroke={vis[i] ? "#f5a524" : "#475569"} strokeWidth={vis[i] ? 1.6 : 1} />
              </g>
            ))}
          </svg>
        </div>
        <figcaption>
          <b>Modalité RGB</b> : articulations 2D détectées <span className="dot amber" /> (grises = occultées ou
          manquées), et squelette estimé reprojeté <span className="dot pink" />.
          {" "}{vis.filter(Boolean).length}/24 articulations visibles.
        </figcaption>
      </figure>
      <div className="explain">
        <h4>Ce que voit le capteur</h4>
        <p>Une seule vue, de face : le dos n'est jamais mesuré. Le capteur ajoute un <b>bruit de profondeur</b> et
          des <b>pixels aberrants</b> ({c.n_outliers_injected} ici). Chaque pixel est ensuite <b>rétroprojeté</b> en
          point 3D : x = (u − cx)·z / f.</p>
        <p>La caméra couleur, elle, ne donne pas de profondeur, mais localise bien les <b>articulations</b>.
          Combiner les deux, c'est la <b>fusion multimodale</b>.</p>
      </div>
    </div>
  );
}

/* 2 ─ Cleaning */
export function StepCleaning({ result }) {
  const c = result.capture;
  const kept = c.n_raw - c.n_removed;
  const pct = (100 * c.n_removed) / Math.max(c.n_raw, 1);
  return (
    <div className="step-grid">
      <div>
        <div className="kpis">
          <div className="kpi"><b>{c.n_raw.toLocaleString("fr")}</b><span>points mesurés</span></div>
          <div className="kpi red"><b>{c.n_removed.toLocaleString("fr")}</b><span>retirés ({pct.toFixed(1)} %)</span></div>
          <div className="kpi amber"><b>{kept.toLocaleString("fr")}</b><span>utilisés pour l'ajustement</span></div>
        </div>
        <div className="bar-split">
          <div style={{ width: `${100 - pct}%` }} className="amber" />
          <div style={{ width: `${pct}%` }} className="red" />
        </div>
        <p className="muted">Active le calque « Points retirés » dans la vue 3D pour les voir en rouge.</p>
      </div>
      <div className="explain">
        <h4>Retrait statistique des aberrants (Open3D)</h4>
        <p>Pour chaque point, on calcule sa distance moyenne à ses <b>20 voisins</b>. Si elle dépasse la moyenne
          de <b>plus de 2 écarts-types</b>, le point est isolé : c'est probablement un pixel aberrant, on le retire.</p>
        {result.mode === "simulate" && (
          <p className="muted">Ici {c.n_outliers_injected} pixels aberrants ont été injectés ; le nettoyage en a retiré
            une partie. Les autres sont gérés par la fonction robuste pendant l'optimisation.</p>
        )}
      </div>
    </div>
  );
}

/* 3 ─ Hypotheses */
export function StepHypotheses({ fit }) {
  if (!fit.hypotheses) {
    return <p className="muted">Pas de sélection d'hypothèse pour cette méthode (initialisation : {POSES[fit.init] || fit.init}).</p>;
  }
  const data = Object.entries(fit.hypotheses).map(([k, v]) => ({ name: POSES[k], score: v, chosen: k === fit.init }));
  return (
    <div className="step-grid">
      <div style={{ height: 200 }}>
        <ResponsiveContainer>
          <BarChart data={data} layout="vertical" margin={{ left: 30, right: 20 }}>
            <CartesianGrid stroke="#1e293b" horizontal={false} />
            <XAxis type="number" {...axis} />
            <YAxis type="category" dataKey="name" {...axis} width={120} />
            <Tooltip {...tip} formatter={(v) => v.toFixed(4)} />
            <Bar dataKey="score" radius={[0, 6, 6, 0]}>
              {data.map((d, i) => <Cell key={i} fill={d.chosen ? "#34d399" : "#475569"} />)}
            </Bar>
          </BarChart>
        </ResponsiveContainer>
      </div>
      <div className="explain">
        <h4>Pourquoi deux hypothèses ?</h4>
        <p>L'optimisation est <b>locale</b> : elle améliore une solution de départ, mais peut rester bloquée si
          on part trop loin. On essaie donc deux postures de départ, on fait un <b>alignement rigide</b> rapide de
          chacune, et on garde celle qui explique le mieux les mesures (score le plus bas).</p>
        <p>Choisie : <b className="green">{POSES[fit.init]}</b>.</p>
      </div>
    </div>
  );
}

/* 4 ─ Optimisation */
export function StepOptimization({ fit, frameIter }) {
  const terms = Object.keys(TERMS).filter((t) => fit.history.some((h) => (h[t] || 0) > 1e-6));
  const last = fit.history[fit.history.length - 1]?.iter ?? 0;
  const starts = [...fit.stage_starts, last + 1];
  return (
    <div className="step-grid wide-left">
      <div style={{ height: 270 }}>
        <ResponsiveContainer>
          <AreaChart data={fit.history} margin={{ left: 0, right: 16, top: 10 }}>
            <CartesianGrid stroke="#1e293b" />
            {fit.stage_starts.map((s, i) => (
              <ReferenceArea key={i} x1={s} x2={starts[i + 1] - 1} fill={i % 2 ? "#1e293b" : "#0f172a"}
                             fillOpacity={0.6} label={{ value: STAGES[i]?.name, fill: "#94a3b8", fontSize: 11, position: "insideTop" }} />
            ))}
            {frameIter != null && <ReferenceArea x1={frameIter} x2={frameIter + 2} fill="#f8fafc" fillOpacity={0.5} />}
            <XAxis dataKey="iter" type="number" domain={[0, last]} {...axis} />
            <YAxis {...axis} width={44} />
            <Tooltip {...tip} formatter={(v, n) => [v.toFixed(4), TERMS[n]?.label || n]} labelFormatter={(l) => `itération ${l}`} />
            <Legend formatter={(n) => TERMS[n]?.label || n} wrapperStyle={{ fontSize: 11 }} />
            {terms.map((t) => (
              <Area key={t} dataKey={t} stackId="1" stroke={TERMS[t].color} fill={TERMS[t].color} fillOpacity={0.35} isAnimationActive={false} />
            ))}
          </AreaChart>
        </ResponsiveContainer>
      </div>
      <div className="explain terms">
        <h4>Ce que minimise l'optimisation</h4>
        <p className="muted">L'énergie totale est la somme des termes ci-dessous (déjà pondérés). Chaque itération
          modifie les 85 paramètres du corps (forme β, pose θ, translation) dans la direction qui la fait
          baisser (descente de gradient, PyTorch).</p>
        {terms.map((t) => (
          <div key={t} className="term"><span className="sw" style={{ background: TERMS[t].color }} />
            <div><b>{TERMS[t].label}</b><br /><span>{TERMS[t].text}</span></div></div>
        ))}
        <div className="stages">{STAGES.map((s) => <div key={s.name}><b>{s.name}</b> — {s.text}</div>)}</div>
      </div>
    </div>
  );
}

/* 5 ─ Evaluation */
export function StepEvaluation({ fit, result }) {
  if (!fit.metrics) {
    return (
      <div className="step-grid">
        <div>
          <div className="metrics">
            <MetricCard k="scan_to_mesh_mm" value={fit.scan_to_mesh_mm} />
            <MetricCard k="time_s" value={fit.time_s} />
          </div>
          {fit.measures && (
            <div className="metrics">
              <div className="metric"><div className="metric-v">{fit.measures.height_cm.toFixed(0)}<small>cm</small></div>
                <div className="metric-k">Taille estimée <Info text="Hauteur du corps estimé remis debout (T-pose). Indicatif : sensible aux zones non vues." /></div></div>
              <div className="metric"><div className="metric-v">{fit.measures.weight_kg.toFixed(0)}<small>kg</small></div>
                <div className="metric-k">Poids estimé <Info text="Volume du maillage × densité moyenne du corps (985 kg/m³). Indicatif." /></div></div>
            </div>
          )}
        </div>
        <div className="explain">
          <h4>Sans vérité terrain</h4>
          <p>Sur un scan réel, on ne connaît pas le vrai corps : on ne peut mesurer que l'<b>écart aux points</b>.
            Les points sont colorés selon cette distance dans la vue 3D. Pour une évaluation chiffrée sur du réel,
            il faut un jeu de données annoté (BEHAVE, HuMMan…).</p>
        </div>
      </div>
    );
  }
  const regions = Object.entries(fit.region_error).map(([name, v]) => ({ name, v }));
  const joints = result.joint_names.map((n, i) => ({ name: n, v: fit.joint_error[i] }));
  const gtM = result.ground_truth.measures, fm = fit.measures;
  return (
    <div>
      <div className="metrics">
        {["MPJPE_mm", "PA_MPJPE_mm", "V2V_mm", "scan_to_mesh_mm", "time_s"].map((k) => (
          <MetricCard key={k} k={k} value={k === "scan_to_mesh_mm" ? fit.scan_to_mesh_mm : fit.metrics[k]} />
        ))}
        {fm && (
          <div className="metric">
            <div className="metric-v">{fm.height_cm.toFixed(0)}<small>cm</small> · {fm.weight_kg.toFixed(0)}<small>kg</small></div>
            <div className="metric-k">Estimé · réel {gtM.height_cm.toFixed(0)} cm · {gtM.weight_kg.toFixed(0)} kg
              <Info text="Taille (T-pose) et poids (volume × 985 kg/m³) du corps estimé, comparés au vrai corps. C'est le pont vers l'analyse anthropométrique." /></div>
          </div>
        )}
      </div>
      <div className="step-grid">
        <div style={{ height: 230 }}>
          <h4>Erreur par région du corps (mm)</h4>
          <ResponsiveContainer>
            <BarChart data={regions} margin={{ left: 0, right: 10 }}>
              <CartesianGrid stroke="#1e293b" vertical={false} />
              <XAxis dataKey="name" {...axis} interval={0} />
              <YAxis {...axis} width={36} />
              <Tooltip {...tip} formatter={(v) => `${v.toFixed(1)} mm`} />
              <Bar dataKey="v" radius={[6, 6, 0, 0]}>
                {regions.map((r, i) => <Cell key={i} fill={turboCss(Math.min(r.v / 100, 1))} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
        <div style={{ height: 230 }}>
          <h4>Erreur par articulation (mm)</h4>
          <ResponsiveContainer>
            <BarChart data={joints} margin={{ left: 0, right: 10 }}>
              <CartesianGrid stroke="#1e293b" vertical={false} />
              <XAxis dataKey="name" {...axis} angle={-50} textAnchor="end" height={60} interval={0} fontSize={9} />
              <YAxis {...axis} width={36} />
              <Tooltip {...tip} formatter={(v) => `${v.toFixed(1)} mm`} />
              <Bar dataKey="v" radius={[4, 4, 0, 0]}>
                {joints.map((r, i) => <Cell key={i} fill={turboCss(Math.min(r.v / 100, 1))} />)}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>
      </div>
      <p className="muted">Lecture : les zones les plus cachées (derrière l'occultant) ou les extrémités (mains, pieds)
        ont en général la plus grande erreur. La vue 3D colore chaque sommet selon son erreur.</p>
    </div>
  );
}
