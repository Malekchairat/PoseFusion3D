import { useEffect, useMemo, useState } from "react";
import Viewer3D, { errorColors } from "./Viewer3D.jsx";
import { StepCapture, StepCleaning, StepHypotheses, StepOptimization, StepEvaluation } from "./Steps.jsx";
import { STAGES } from "../explain.js";
import { TURBO_GRADIENT } from "../colormap.js";
import { api } from "../api.js";

const LAYERS = [
  ["fit", "Corps estimé"], ["gt", "Vrai corps"], ["scan", "Nuage mesuré"], ["removed", "Points retirés"],
  ["fitSkel", "Squelette estimé"], ["gtSkel", "Vrai squelette"], ["sensor", "Capteur + occultant"],
];

const STEPS = [
  ["capture", "1", "Capture"], ["clean", "2", "Nettoyage"], ["hyp", "3", "Hypothèses"],
  ["opt", "4", "Optimisation"], ["eval", "5", "Évaluation"],
];

function dist(a, b) {
  const dx = a[0] - b[0], dy = a[1] - b[1], dz = a[2] - b[2];
  return Math.sqrt(dx * dx + dy * dy + dz * dz) * 1000;
}

export default function Workspace({ faces, result, methodKey }) {
  const fit = result.fits[methodKey];
  const hasGt = !!result.ground_truth;
  const nFrames = fit.snapshots.length;
  const [frame, setFrame] = useState(nFrames - 1);
  const [playing, setPlaying] = useState(false);
  const [step, setStep] = useState("eval");
  const [layers, setLayers] = useState({
    fit: true, gt: false, scan: true, removed: false, fitSkel: false, gtSkel: false, sensor: hasGt,
  });

  useEffect(() => { setFrame(nFrames - 1); setPlaying(false); }, [result, methodKey, nFrames]);

  useEffect(() => {
    if (!playing) return;
    const id = setInterval(() => {
      setFrame((f) => {
        if (f >= nFrames - 1) { setPlaying(false); return f; }
        return f + 1;
      });
    }, 220);
    return () => clearInterval(id);
  }, [playing, nFrames]);

  const iterOf = (k) => (k >= nFrames - 1 ? fit.iterations : k * fit.snapshot_every);
  const stageOf = (it) => {
    let s = 0;
    fit.stage_starts.forEach((st, i) => { if (it >= st) s = i; });
    return s;
  };

  const scene = useMemo(() => {
    const verts = fit.snapshots[frame];
    const gt = result.ground_truth?.verts;
    let fitColors = null;
    if (gt) fitColors = errorColors(verts.map((v, i) => dist(v, gt[i])));
    const c = result.capture;
    let points, removed = c.removed_points || [], pointColors = null;
    if (c.kept_mask) {
      points = c.raw_points.filter((_, i) => c.kept_mask[i]);
      removed = c.raw_points.filter((_, i) => !c.kept_mask[i]);
    } else {
      points = c.raw_points;
      if (c.point_error) pointColors = errorColors(c.point_error, 50);
    }
    const ref = gt || fit.verts;
    let ymin = Infinity; const ctr = [0, 0, 0];
    ref.forEach((v) => { ymin = Math.min(ymin, v[1]); ctr[0] += v[0]; ctr[1] += v[1]; ctr[2] += v[2]; });
    return {
      fit: verts, fitColors, gt, points, removed, pointColors,
      gtJoints: result.ground_truth?.joints, fitJoints: frame === nFrames - 1 ? fit.joints : null,
      parents: result.parents, sensor: c.sensor, floorY: ymin - 0.02,
      target: ctr.map((x) => x / ref.length),
    };
  }, [fit, frame, result, nFrames]);

  const currentIter = iterOf(frame);
  const stage = stageOf(currentIter);

  async function download() {
    const blob = await api.exportObj(fit.verts);
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `posefusion_${methodKey}.obj`;
    a.click();
  }

  return (
    <div className="workspace">
      <div className="viewer-card">
        <div className="viewer">
          <Viewer3D faces={faces} layers={layers} scene={scene} />
          <div className="layers">
            {LAYERS.filter(([k]) => hasGt || !["gt", "gtSkel"].includes(k)).map(([k, label]) => (
              <label key={k} className={layers[k] ? "on" : ""}>
                <input type="checkbox" checked={layers[k]} onChange={() => setLayers({ ...layers, [k]: !layers[k] })} />
                {label}
              </label>
            ))}
          </div>
          <div className="legend">
            <span>{hasGt ? "Erreur du corps estimé" : "Distance des points au corps"}</span>
            <div className="grad" style={{ background: TURBO_GRADIENT }} />
            <div className="ticks"><span>0</span><span>{hasGt ? "50" : "25"}</span><span>{hasGt ? "100+ mm" : "50+ mm"}</span></div>
          </div>
          <div className="viewer-badge">
            <b>{fit.label}</b>
            <span>Clic-glisser : tourner · molette : zoom · clic droit : déplacer</span>
          </div>
          <button className="ghost small export" onClick={download}>⤓ Exporter le corps (.obj)</button>
        </div>
        <div className="timeline">
          <button className="play" onClick={() => {
            if (frame >= nFrames - 1) setFrame(0);
            setPlaying(!playing);
          }}>{playing ? "❚❚" : "▶"}</button>
          <div className="timeline-main">
            <input type="range" min={0} max={nFrames - 1} value={frame}
                   onChange={(e) => { setPlaying(false); setFrame(+e.target.value); }} />
            <div className="timeline-info">
              <span>Itération <b>{currentIter}</b> / {fit.iterations}</span>
              {fit.stage_starts.length > 1 && <span className="stage-chip">{STAGES[stage]?.name} — {STAGES[stage]?.text}</span>}
            </div>
          </div>
        </div>
      </div>

      <div className="steps-card">
        <div className="steps-head">
          <h3>Comment ce résultat a été obtenu</h3>
          <div className="stepper">
            {STEPS.map(([k, n, label], i) => (
              <button key={k} className={step === k ? "active" : ""} onClick={() => setStep(k)}>
                <span className="num">{n}</span>{label}{i < STEPS.length - 1 && <span className="arrow">→</span>}
              </button>
            ))}
          </div>
        </div>
        <div className="step-body">
          {step === "capture" && <StepCapture result={result} />}
          {step === "clean" && <StepCleaning result={result} />}
          {step === "hyp" && <StepHypotheses fit={fit} />}
          {step === "opt" && <StepOptimization fit={fit} frameIter={currentIter} />}
          {step === "eval" && <StepEvaluation fit={fit} result={result} />}
        </div>
      </div>
    </div>
  );
}
