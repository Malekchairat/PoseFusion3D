import { useEffect, useMemo, useState } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls } from "@react-three/drei";
import * as THREE from "three";
import { SteeringWheel, Seat } from "./CarInterior.jsx";
import { HOLO } from "./CabinScene.jsx";
import { SCENARIOS } from "./CabinView.jsx";
import { Icon } from "./Icons.jsx";
import { api } from "../api.js";

function MiniBody({ faces, verts, ghost }) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setIndex(new THREE.Uint32BufferAttribute(faces.flat(), 1));
    g.setAttribute("position", new THREE.Float32BufferAttribute(verts.flat(), 3));
    g.computeVertexNormals();
    return g;
  }, [faces, verts]);
  return ghost ? (
    <mesh geometry={geometry}><meshBasicMaterial color="#e2e8f0" wireframe transparent opacity={0.13} depthWrite={false} /></mesh>
  ) : (
    <mesh geometry={geometry}><meshStandardMaterial color={HOLO} emissive="#0f766e" emissiveIntensity={0.5} transparent opacity={0.9} /></mesh>
  );
}

function MiniCabin({ faces, layout, variant, truth, seat }) {
  return (
    <Canvas camera={{ position: [1.7, 0.35, 0.35], fov: 38 }} dpr={[1, 2]}>
      <color attach="background" args={["#060911"]} />
      <hemisphereLight args={["#c7d7f0", "#0b0f18", 0.8]} />
      <directionalLight position={[2, 2, 1]} intensity={1.3} />
      <Seat seat={layout.seat} offset={seat} />
      <SteeringWheel wheel={layout.wheel} status={variant.insights.airbag.level} />
      <MiniBody faces={faces} verts={variant.verts} />
      <MiniBody faces={faces} verts={truth.verts} ghost />
      <OrbitControls target={[0, 0, 0.2]} enablePan={false} minDistance={1} maxDistance={3} />
    </Canvas>
  );
}

const VERDICT = {
  rgb: "Une image couleur est plate : la caméra sait où sont les articulations dans l'image, mais pas à quelle distance. La voiture se trompe sur la position du conducteur.",
  depth: "La profondeur donne de vraies distances, mais seulement sur ce qui est visible. Les zones cachées sont devinées moins précisément.",
  fusion: "Les deux se complètent : la profondeur donne la forme et la distance, la couleur aide à placer les articulations mal vues.",
};

export default function FusionView({ faces, layout, params }) {
  const [scenario, setScenario] = useState("lean");
  const [data, setData] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const sc = SCENARIOS.find((s) => s.key === scenario);

  async function run(key) {
    setBusy(true); setError(null);
    const s = SCENARIOS.find((x) => x.key === key);
    try {
      setData(await api.cockpitCompare({ ...params, lean: 0, seat: 0, arm: 0, turn: 0, objects: [], ...s.patch }));
    } catch (e) { setError(e.message); }
    setBusy(false);
  }
  useEffect(() => { run(scenario); }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const seat = { ...params, ...sc.patch }.seat || 0;
  return (
    <div className="fusion-page">
      <div className="fusion-head">
        <span className="eyebrow">Pourquoi deux capteurs ?</span>
        <h2>La même scène, vue de trois façons</h2>
        <p>On montre exactement la même situation à trois systèmes. En transparence : la vraie personne.
          En turquoise : ce que chaque système a reconstruit. La couleur du volant indique la décision de l'airbag.</p>
        <div className="chips center">
          {SCENARIOS.filter((s) => s.key !== "jacket").map((s) => (
            <button key={s.key} className={`chip ${scenario === s.key ? "on" : ""}`} disabled={busy}
                    onClick={() => { setScenario(s.key); run(s.key); }}>{s.label}</button>
          ))}
        </div>
      </div>
      {error && <div className="stage-error static">{error}</div>}
      <div className="fusion-grid">
        {["rgb", "depth", "fusion"].map((k) => {
          const v = data?.variants[k];
          const right = v && v.check.same_airbag && v.check.same_posture && v.check.same_hands;
          return (
            <div key={k} className={`fusion-card ${k === "fusion" ? "best" : ""}`}>
              <div className="fusion-card-head">
                <b>{{ rgb: "Caméra couleur seule", depth: "Profondeur seule", fusion: "Les deux · PoseFusion" }[k]}</b>
                {v && <span className={`verdict ${right ? "ok" : "ko"}`}>{right ? "Bonne décision" : "Se trompe"}</span>}
              </div>
              <div className="fusion-canvas">
                {busy || !v ? <div className="mini-wait"><div className="pulse-ring small" />Analyse en cours…</div>
                  : <MiniCabin faces={faces} layout={layout} variant={v} truth={data.truth} seat={seat} />}
              </div>
              {v && (
                <div className="fusion-facts">
                  <div><span>Airbag</span><b className={`lvl-t ${v.insights.airbag.level}`}>{v.insights.airbag.title}</b></div>
                  <div><span>Erreur sur la distance au volant</span><b>{v.check.airbag_error_cm.toFixed(1).replace(".", ",")} cm</b></div>
                  <div><span>Écart moyen avec la vraie personne</span><b>{v.check.joint_error_cm.toFixed(1).replace(".", ",")} cm</b></div>
                </div>
              )}
              <p className="fusion-why">{VERDICT[k]}</p>
            </div>
          );
        })}
      </div>
      {data && (
        <div className="fusion-truth">
          <Icon.check width="20" height="20" />
          <span>Réalité : <b>{data.truth.insights.airbag.title}</b> · {data.truth.insights.posture.title} · {data.truth.insights.hands.title}</span>
        </div>
      )}
    </div>
  );
}
