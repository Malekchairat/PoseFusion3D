import { useCallback, useEffect, useRef, useState } from "react";
import CabinScene from "./CabinScene.jsx";
import { InsightPanel } from "./Insights.jsx";
import { Icon, Silhouette } from "./Icons.jsx";
import { api } from "../api.js";

export const DEFAULT_PARAMS = { seed: 1, stature: 0, build: -0.5, lean: 0, seat: 0, arm: 0, turn: 0,
                                camera: 0.75, light: "jour", objects: [] };

export const OCCUPANTS = [
  { key: "petit", label: "Petite taille", stature: -1.7, build: -0.8 },
  { key: "moyen", label: "Taille moyenne", stature: 0, build: -0.5 },
  { key: "grand", label: "Grande taille", stature: 1.7, build: -0.4 },
  { key: "large", label: "Carrure large", stature: 0.4, build: 1.2 },
];

export const SCENARIOS = [
  { key: "normal", label: "Conduite normale", patch: {} },
  { key: "lean", label: "Penché sur le volant", patch: { lean: 1, seat: 0.04 } },
  { key: "phone", label: "Au téléphone", patch: { arm: 1, turn: 0.3 } },
  { key: "close", label: "Siège trop avancé", patch: { seat: 0.06, lean: 0.55 } },
  { key: "look", label: "Regarde le passager", patch: { turn: 1 } },
  { key: "relax", label: "Très incliné", patch: { lean: -1 } },
  { key: "jacket", label: "Veste sur les genoux", patch: { objects: [{ kind: "veste", pos: [0.02, -0.34, 0.26] }] } },
];

const OBJECT_DEFAULTS = {
  veste: { label: "Veste", pos: [0.02, -0.34, 0.26] },
  sac: { label: "Sac", pos: [0.06, -0.26, 0.3] },
  carton: { label: "Carton", pos: [0.0, -0.2, 0.32] },
  telephone: { label: "Téléphone", pos: [-0.12, 0.2, 0.42] },
};

const LIGHTS = [
  { key: "jour", label: "Jour", icon: Icon.sun },
  { key: "nuit", label: "Nuit", icon: Icon.moon },
  { key: "soleil", label: "Soleil rasant", icon: Icon.glare },
];

const BODY_KEYS = ["seed", "stature", "build", "lean", "seat", "arm", "turn"];

/** Live preview of the true body while the user drags: one request at a time, latest wins. */
function usePreview(params) {
  const [preview, setPreview] = useState(null);
  const busy = useRef(false), pending = useRef(null);
  const key = JSON.stringify(BODY_KEYS.map((k) => params[k]));
  useEffect(() => {
    const body = Object.fromEntries(BODY_KEYS.map((k) => [k, params[k]]));
    const run = (b) => {
      busy.current = true;
      api.cockpitPreview(b).then(setPreview).catch(() => {}).finally(() => {
        busy.current = false;
        if (pending.current) { const n = pending.current; pending.current = null; run(n); }
      });
    };
    if (busy.current) pending.current = body; else run(body);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return preview;
}

export default function CabinView({ faces, layout, params, setParams }) {
  const preview = usePreview(params);
  const [result, setResult] = useState(null);
  const [phase, setPhase] = useState("idle");
  const [showTruth, setShowTruth] = useState(false);
  const [error, setError] = useState(null);
  const [active, setActive] = useState("normal");
  const reqId = useRef(0), timer = useRef(null), paramsRef = useRef(params);
  paramsRef.current = params;

  const analyse = useCallback((delay = 450) => {
    clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      const id = ++reqId.current;
      setPhase("scanning"); setError(null);
      try {
        const r = await api.cockpitAnalyse(paramsRef.current);
        if (id !== reqId.current) return;
        setResult(r); setPhase("story");
      } catch (e) {
        if (id === reqId.current) { setError(e.message); setPhase("idle"); }
      }
    }, delay);
  }, []);

  useEffect(() => { analyse(300); }, [analyse]);   // first analysis on arrival

  const apply = (patch, key) => {
    setParams((p) => ({ ...p, lean: 0, seat: 0, arm: 0, turn: 0, objects: [], ...patch }));
    if (key) setActive(key);
    analyse();
  };
  const setOccupant = (o) => { setParams((p) => ({ ...p, stature: o.stature, build: o.build })); analyse(); };
  const addObject = (kind) => {
    setParams((p) => ({ ...p, objects: [...p.objects.filter((o) => o.kind !== kind), { kind, pos: OBJECT_DEFAULTS[kind].pos }] }));
    setActive(null); analyse();
  };
  const removeObject = (kind) => { setParams((p) => ({ ...p, objects: p.objects.filter((o) => o.kind !== kind) })); analyse(); };
  const setLight = (light) => { setParams((p) => ({ ...p, light })); analyse(); };
  const setCamera = (s) => { setParams((p) => ({ ...p, camera: s })); analyse(); };

  const stepOf = phase === "scanning" ? 1 : phase === "story" ? 2 : phase === "result" ? 3 : 0;
  const occ = OCCUPANTS.find((o) => Math.abs(o.stature - params.stature) < 0.01 && Math.abs(o.build - params.build) < 0.01);

  return (
    <div className="cabin-page">
      <div className="cabin-stage">
        <CabinScene faces={faces} layout={layout} params={params} setParams={setParams}
                    onCommit={() => { setActive(null); analyse(); }} preview={preview} result={result}
                    phase={phase} onStoryDone={() => setPhase("result")} showTruth={showTruth}
                    editable={phase !== "scanning"} />
        <div className="story-steps">
          {["La caméra observe", "PoseFusion reconstruit", "La voiture comprend"].map((s, k) => (
            <div key={s} className={`story-step ${stepOf === k + 1 ? "on" : ""} ${stepOf > k + 1 ? "done" : ""}`}>
              <span>{k + 1}</span>{s}
            </div>
          ))}
        </div>
        <div className="stage-hint"><Icon.hand width="16" height="16" /> Glissez pour tourner autour · Attrapez les points lumineux</div>
        {error && <div className="stage-error">{error}</div>}
      </div>

      <InsightPanel result={result} phase={phase} showTruth={showTruth} setShowTruth={setShowTruth} />

      <div className="dock">
        <section className="dock-occupants">
          <h6>Occupant</h6>
          <div className="occ-row">
            {OCCUPANTS.map((o) => (
              <button key={o.key} className={`occ ${occ?.key === o.key ? "on" : ""}`} onClick={() => setOccupant(o)} title={o.label}>
                <Silhouette stature={o.stature} build={o.build} active={occ?.key === o.key} />
                <span>{o.label}</span>
              </button>
            ))}
          </div>
        </section>
        <div className="dock-right">
          <section className="dock-scenarios">
            <h6>Situation</h6>
            <div className="chips">
              {SCENARIOS.map((s) => (
                <button key={s.key} className={`chip ${active === s.key ? "on" : ""}`} onClick={() => apply(s.patch, s.key)}>{s.label}</button>
              ))}
            </div>
          </section>
          <div className="dock-row">
            <section className="dock-objects">
              <h6>Objets</h6>
              <div className="chips">
                {Object.entries(OBJECT_DEFAULTS).map(([k, o]) => {
                  const on = params.objects.some((x) => x.kind === k);
                  return (
                    <button key={k} className={`chip obj ${on ? "on" : ""}`} onClick={() => (on ? removeObject(k) : addObject(k))}>
                      {on ? "✕ " : "+ "}{o.label}
                    </button>
                  );
                })}
              </div>
            </section>
            <section className="dock-env">
              <h6>Conditions et caméra</h6>
              <div className="env-row">
                <div className="seg">
                  {LIGHTS.map((l) => (
                    <button key={l.key} className={params.light === l.key ? "on" : ""} onClick={() => setLight(l.key)}>
                      <l.icon width="15" height="15" />{l.label}
                    </button>
                  ))}
                </div>
                <div className="seg cam">
                  {[["Montant", 0], ["Volant", 0.5], ["Rétroviseur", 1]].map(([l, s]) => (
                    <button key={l} className={Math.abs(params.camera - s) < 0.12 ? "on" : ""} onClick={() => setCamera(s)}>
                      <Icon.camera width="15" height="15" />{l}
                    </button>
                  ))}
                </div>
              </div>
            </section>
          </div>
        </div>
      </div>
    </div>
  );
}
