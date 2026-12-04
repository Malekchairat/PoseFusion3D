import { useEffect, useState } from "react";
import { api } from "../api.js";
import { Info } from "./Steps.jsx";

export const DEFAULTS = {
  seed: 0, pose: "seated", stature: 0, build: 0, variability: 0.08,
  occlusion: 0.25, noise: 0.01, outliers: 0.03, azimuth: 13, elevation: 8, distance: 2.3,
  use_rgb: true, method: "fusion",
};

function Slider({ label, info, value, min, max, step, fmt, onChange }) {
  return (
    <div className="slider">
      <div className="slider-top">
        <span>{label} {info && <Info text={info} />}</span>
        <b>{fmt ? fmt(value) : value}</b>
      </div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(+e.target.value)} />
    </div>
  );
}

export default function Controls({ params, setParams, onRun, onCompare, busy, showMethod = true }) {
  const set = (k) => (v) => setParams({ ...params, [k]: v });
  const [measures, setMeasures] = useState(null);

  useEffect(() => {
    const id = setTimeout(() => api.measures(params).then(setMeasures).catch(() => {}), 250);
    return () => clearTimeout(id);
  }, [params.stature, params.build, params.seed]);  // eslint-disable-line

  return (
    <aside className="controls">
      <section>
        <h5>Personne virtuelle</h5>
        <div className="seg">
          {[["seated", "Assis (conducteur)"], ["standing", "Debout"]].map(([k, l]) => (
            <button key={k} className={params.pose === k ? "on" : ""} onClick={() => set("pose")(k)}>{l}</button>
          ))}
        </div>
        <Slider label="Stature" info="Coefficient de forme β₀ du modèle SMPL : agit surtout sur la taille." value={params.stature}
                min={-2} max={2} step={0.1} fmt={(v) => v.toFixed(1)} onChange={set("stature")} />
        <Slider label="Corpulence" info="Coefficient de forme β₁ (signe inversé) : mince ↔ fort." value={params.build}
                min={-2} max={2} step={0.1} fmt={(v) => v.toFixed(1)} onChange={set("build")} />
        <Slider label="Variabilité de posture" info="Écart-type (radians) ajouté aux angles articulaires autour de la posture de base."
                value={params.variability} min={0} max={0.25} step={0.01} fmt={(v) => v.toFixed(2)} onChange={set("variability")} />
        <div className="row">
          <Slider label="Graine aléatoire" info="Change les autres coefficients de forme et les petites variations de posture."
                  value={params.seed} min={0} max={50} step={1} onChange={set("seed")} />
          <button className="ghost small" title="Personne aléatoire" onClick={() => set("seed")(Math.floor(Math.random() * 51))}>🎲</button>
        </div>
        {measures && <div className="measure-pill">≈ {measures.height_cm.toFixed(0)} cm · {measures.weight_kg.toFixed(0)} kg</div>}
      </section>

      <section>
        <h5>Capteur en habitacle</h5>
        <Slider label="Occultation (volant)" info="Part de la hauteur du corps cachée par une bande horizontale devant le capteur."
                value={params.occlusion} min={0} max={0.5} step={0.05} fmt={(v) => `${Math.round(v * 100)} %`} onChange={set("occlusion")} />
        <Slider label="Bruit de profondeur" info="Écart-type du bruit gaussien ajouté à chaque mesure de profondeur."
                value={params.noise} min={0} max={0.05} step={0.005} fmt={(v) => `${Math.round(v * 1000)} mm`} onChange={set("noise")} />
        <Slider label="Pixels aberrants" info="Part de pixels avec une profondeur aléatoire (flying pixels)."
                value={params.outliers} min={0} max={0.15} step={0.01} fmt={(v) => `${Math.round(v * 100)} %`} onChange={set("outliers")} />
        <Slider label="Azimut du capteur" value={params.azimuth} min={-60} max={60} step={1} fmt={(v) => `${v}°`} onChange={set("azimuth")} />
        <Slider label="Élévation" value={params.elevation} min={-20} max={40} step={1} fmt={(v) => `${v}°`} onChange={set("elevation")} />
        <Slider label="Distance" value={params.distance} min={1.2} max={3.5} step={0.1} fmt={(v) => `${v.toFixed(1)} m`} onChange={set("distance")} />
      </section>

      {showMethod && (
        <section>
          <h5>Méthode</h5>
          <label className="toggle">
            <input type="checkbox" checked={params.use_rgb}
                   onChange={(e) => setParams({ ...params, use_rgb: e.target.checked, method: e.target.checked ? "fusion" : "depth" })} />
            <span>Fusion avec la caméra RGB (points clés 2D)</span>
          </label>
        </section>
      )}

      <div className="actions">
        {onRun && <button className="primary" disabled={busy} onClick={onRun}>{busy ? "Reconstruction…" : "Reconstruire en 3D"}</button>}
        {onCompare && <button className="primary" disabled={busy} onClick={onCompare}>{busy ? "Calcul des 6 méthodes…" : "Comparer les 6 méthodes"}</button>}
        <button className="ghost" onClick={() => setParams({ ...DEFAULTS })}>Réinitialiser</button>
      </div>
    </aside>
  );
}
