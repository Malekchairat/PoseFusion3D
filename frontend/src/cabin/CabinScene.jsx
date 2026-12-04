import { useEffect, useMemo, useRef, useState } from "react";
import { Canvas, useFrame, useThree } from "@react-three/fiber";
import { OrbitControls, RoundedBox, Html } from "@react-three/drei";
import * as THREE from "three";
import CarInterior, { dotTexture } from "./CarInterior.jsx";

export const MANNEQUIN = "#c9d1dc";
export const HOLO = "#5eead4";

/* ---------------------------------------------------------------- helpers */
export function railPoint(rail, s) {
  const [a, b, c] = rail;
  const u = 1 - s;
  return [0, 1, 2].map((k) => u * u * a[k] + 2 * u * s * b[k] + s * s * c[k]);
}

function useBodyGeometry(faces) {
  return useMemo(() => {
    if (!faces) return null;
    const g = new THREE.BufferGeometry();
    g.setIndex(new THREE.Uint32BufferAttribute(faces.flat(), 1));
    g.setAttribute("position", new THREE.Float32BufferAttribute(new Float32Array(6890 * 3), 3));
    return g;
  }, [faces]);
}

function setVerts(geometry, verts) {
  const a = geometry.attributes.position.array;
  for (let i = 0; i < verts.length; i++) { a[3 * i] = verts[i][0]; a[3 * i + 1] = verts[i][1]; a[3 * i + 2] = verts[i][2]; }
  geometry.attributes.position.needsUpdate = true;
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
}

/* ---------------------------------------------------------------- bodies */
function Body({ faces, verts, kind = "real", opacity = 1 }) {
  const geometry = useBodyGeometry(faces);
  useEffect(() => { if (geometry && verts) setVerts(geometry, verts); }, [geometry, verts]);
  if (!geometry || !verts) return null;
  if (kind === "ghost") {
    return (
      <mesh geometry={geometry} renderOrder={3}>
        <meshBasicMaterial color="#e2e8f0" wireframe transparent opacity={0.12 * opacity} depthWrite={false} />
      </mesh>
    );
  }
  if (kind === "holo") {
    return (
      <group>
        <mesh geometry={geometry}>
          <meshStandardMaterial color={HOLO} emissive="#0f766e" emissiveIntensity={0.55} roughness={0.35}
                                metalness={0.1} transparent opacity={0.9 * opacity} />
        </mesh>
        <mesh geometry={geometry}>
          <meshBasicMaterial color="#a5f3fc" wireframe transparent opacity={0.08 * opacity} depthWrite={false} />
        </mesh>
      </group>
    );
  }
  return (
    <mesh geometry={geometry}>
      <meshStandardMaterial color={MANNEQUIN} roughness={0.62} metalness={0.02} transparent={opacity < 1}
                            opacity={opacity} depthWrite={opacity > 0.5} />
    </mesh>
  );
}

/** Reconstruction replayed: the hologram morphs through the optimisation snapshots. */
function Rebuild({ faces, snapshots, final, progress }) {
  const geometry = useBodyGeometry(faces);
  const tmp = useMemo(() => [], []);
  useFrame(() => {
    if (!geometry || !snapshots?.length) return;
    const frames = [...snapshots, final];
    const x = Math.min(Math.max(progress.current, 0), 0.9999) * (frames.length - 1);
    const i = Math.floor(x), f = x - i, A = frames[i], B = frames[i + 1];
    for (let k = 0; k < A.length; k++) {
      tmp[k] = [A[k][0] + (B[k][0] - A[k][0]) * f, A[k][1] + (B[k][1] - A[k][1]) * f, A[k][2] + (B[k][2] - A[k][2]) * f];
    }
    tmp.length = A.length;
    setVerts(geometry, tmp);
  });
  if (!geometry) return null;
  return (
    <group>
      <mesh geometry={geometry}>
        <meshStandardMaterial color={HOLO} emissive="#0f766e" emissiveIntensity={0.7} transparent opacity={0.75} />
      </mesh>
      <mesh geometry={geometry}>
        <meshBasicMaterial color="#a5f3fc" wireframe transparent opacity={0.12} depthWrite={false} />
      </mesh>
    </group>
  );
}

function ScanPoints({ points, reveal }) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(points.flat(), 3));
    return g;
  }, [points]);
  useFrame(() => {
    geometry.setDrawRange(0, Math.floor(points.length * Math.min(1, Math.max(0, reveal.current))));
  });
  return (
    <points geometry={geometry} renderOrder={4}>
      <pointsMaterial size={0.02} map={dotTexture()} color="#67e8f9" sizeAttenuation transparent opacity={0.95} depthWrite={false} toneMapped={false} />
    </points>
  );
}

/** A glowing scan line sweeping the occupant while the car analyses the scene. */
function ScanSweep({ center }) {
  const ref = useRef();
  useFrame(({ clock }) => {
    const t = (clock.elapsedTime * 0.7) % 1;
    if (ref.current) {
      ref.current.position.y = center[1] + 0.75 - t * 1.6;
      ref.current.material.opacity = 0.35 * Math.sin(Math.PI * t);
    }
  });
  return (
    <mesh ref={ref} position={center} rotation={[-Math.PI / 2, 0, 0]} renderOrder={5}>
      <planeGeometry args={[0.9, 1.0]} />
      <meshBasicMaterial color="#22d3ee" transparent opacity={0.3} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

/* ---------------------------------------------------------------- dashboard camera */
function DashCamera({ position, target, active }) {
  const group = useRef();
  const cone = useRef();
  const dir = useMemo(() => new THREE.Vector3(...target).sub(new THREE.Vector3(...position)), [position, target]);
  const len = dir.length();
  const q = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.clone().normalize()), [dir]);
  useFrame(({ clock }) => {
    if (cone.current) cone.current.material.opacity = active ? 0.09 + 0.05 * Math.sin(clock.elapsedTime * 4) : 0.035;
  });
  return (
    <group ref={group} position={position}>
      <group quaternion={q}>
        <mesh position={[0, -len / 2, 0]} ref={cone}>
          <coneGeometry args={[len * 0.62, len, 40, 1, true]} />
          <meshBasicMaterial color="#22d3ee" transparent opacity={0.05} side={THREE.DoubleSide} depthWrite={false} toneMapped={false} />
        </mesh>
        <mesh rotation={[Math.PI, 0, 0]}>
          <capsuleGeometry args={[0.022, 0.04, 6, 16]} />
          <meshStandardMaterial color="#0b0f16" metalness={0.5} roughness={0.3} />
        </mesh>
        <mesh position={[0, -0.04, 0]}>
          <sphereGeometry args={[0.011, 16, 16]} />
          <meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={2.5} toneMapped={false} />
        </mesh>
      </group>
    </group>
  );
}

/* ---------------------------------------------------------------- objects */
function ObjectMesh({ kind, size }) {
  if (kind === "telephone") {
    return (
      <group>
        <RoundedBox args={size} radius={0.008}><meshStandardMaterial color="#0d0f14" metalness={0.4} roughness={0.3} /></RoundedBox>
        <mesh position={[0, 0, size[2] / 2 + 0.001]}>
          <planeGeometry args={[size[0] * 0.85, size[1] * 0.9]} />
          <meshStandardMaterial color="#60a5fa" emissive="#3b82f6" emissiveIntensity={1.2} toneMapped={false} />
        </mesh>
      </group>
    );
  }
  const look = {
    veste: { color: "#283a5c", roughness: 0.95, r: 0.03 },
    sac: { color: "#7c4a2a", roughness: 0.7, r: 0.04 },
    carton: { color: "#b08a5a", roughness: 0.9, r: 0.01 },
  }[kind] || { color: "#64748b", roughness: 0.8, r: 0.02 };
  return (
    <RoundedBox args={size} radius={look.r} smoothness={3}>
      <meshStandardMaterial color={look.color} roughness={look.roughness} />
    </RoundedBox>
  );
}

/* ---------------------------------------------------------------- drag handles */
function Draggable({ planeNormal, onStart, onDrag, onEnd, enabled = true, children }) {
  const { controls, camera, gl } = useThree();
  const drag = useRef(null);
  const down = (e) => {
    if (!enabled) return;
    e.stopPropagation();
    e.target.setPointerCapture(e.pointerId);
    if (controls) controls.enabled = false;
    const n = planeNormal ? new THREE.Vector3(...planeNormal) : camera.getWorldDirection(new THREE.Vector3()).negate();
    drag.current = { plane: new THREE.Plane().setFromNormalAndCoplanarPoint(n, e.point.clone()), start: e.point.clone() };
    gl.domElement.style.cursor = "grabbing";
    onStart?.();
  };
  const move = (e) => {
    if (!drag.current) return;
    const p = new THREE.Vector3();
    if (e.ray.intersectPlane(drag.current.plane, p)) onDrag(p, drag.current.start, e.ray);
  };
  const up = (e) => {
    if (!drag.current) return;
    e.target.releasePointerCapture(e.pointerId);
    drag.current = null;
    if (controls) controls.enabled = true;
    gl.domElement.style.cursor = "";
    onEnd?.();
  };
  return (
    <group onPointerDown={down} onPointerMove={move} onPointerUp={up}
           onPointerOver={() => { if (enabled) gl.domElement.style.cursor = "grab"; }}
           onPointerOut={() => { if (!drag.current) gl.domElement.style.cursor = ""; }}>
      {children}
    </group>
  );
}

function Handle({ position, color = "#fbbf24", label, hint }) {
  const ref = useRef();
  const [hover, setHover] = useState(false);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.scale.setScalar(1 + 0.18 * Math.sin(clock.elapsedTime * 3.2));
  });
  return (
    <group position={position} onPointerOver={() => setHover(true)} onPointerOut={() => setHover(false)}>
      <mesh renderOrder={10}>
        <sphereGeometry args={[0.026, 20, 20]} />
        <meshBasicMaterial color={color} depthTest={false} transparent opacity={0.95} toneMapped={false} />
      </mesh>
      <mesh ref={ref} renderOrder={9}>
        <sphereGeometry args={[0.046, 20, 20]} />
        <meshBasicMaterial color={color} depthTest={false} transparent opacity={0.22} toneMapped={false} />
      </mesh>
      {(hover || label) && (
        <Html center distanceFactor={2.2} position={[0, 0.07, 0]} style={{ pointerEvents: "none" }}>
          <div className={`handle-tag ${hover ? "on" : ""}`}>{hover ? hint : label}</div>
        </Html>
      )}
    </group>
  );
}

/* ---------------------------------------------------------------- the scene */
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));

// Forward lean limit: just past the "hors position" threshold for an average driver,
// beyond it the spine bends in a way no one really sits.
const LEAN_MAX = 1.65;

const AIRBAG_COLORS = { safe: "#34d399", warn: "#fbbf24", danger: "#f87171" };

/** The airbag made visible: the two risk zones around the wheel hub (32 cm and 22 cm, demonstration
 *  thresholds), and after an analysis a line from the hub to the closest point of the reconstructed body. */
function AirbagZones({ wheel, airbag }) {
  const q = useMemo(() => new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0),
    new THREE.Vector3(...wheel.normal).negate().normalize()), [wheel]);
  const line = useMemo(() => {
    if (!airbag?.point) return null;
    return new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(...wheel.center), new THREE.Vector3(...airbag.point)]);
  }, [airbag, wheel]);
  const col = airbag ? AIRBAG_COLORS[airbag.level] : null;
  // label on the dashboard side of the wheel: the driver is on the other side, so it never hides the face
  const tag = airbag?.point && [wheel.center[0], wheel.center[1] + 0.06, wheel.center[2] + 0.17];
  return (
    <group>
      {/* half-domes facing the driver */}
      <group position={wheel.center} quaternion={q}>
        {[[0.32, "#fbbf24", 0.07], [0.22, "#f87171", 0.11]].map(([r, c, o]) => (
          <mesh key={r} renderOrder={2}>
            <sphereGeometry args={[r, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2]} />
            <meshBasicMaterial color={c} transparent opacity={o} side={THREE.DoubleSide} depthWrite={false} />
          </mesh>
        ))}
      </group>
      {line && (
        <>
          <line geometry={line} onUpdate={(l) => l.computeLineDistances()}>
            <lineDashedMaterial color={col} dashSize={0.02} gapSize={0.012} toneMapped={false} />
          </line>
          <mesh position={airbag.point}>
            <sphereGeometry args={[0.014, 16, 16]} />
            <meshBasicMaterial color={col} toneMapped={false} />
          </mesh>
          <Html center position={tag} distanceFactor={2.2} style={{ pointerEvents: "none" }}>
            <div className={`airbag-tag ${airbag.level}`}>Airbag ↔ {Math.round(airbag.distance_cm)} cm</div>
          </Html>
        </>
      )}
    </group>
  );
}

function Scene({ faces, layout, params, setParams, onCommit, preview, result, phase, onStoryDone,
                 showTruth, editable, showcase }) {
  const reveal = useRef(0), progress = useRef(0), clock = useRef(0);
  const base = useRef(params);
  const [live, setLive] = useState(null);   // handle position while dragging
  const seat = params.seat || 0;
  const target = preview ? [0, preview.joints[9][1] * 0.6 + preview.joints[0][1] * 0.4,
                            preview.joints[9][2] * 0.6 + preview.joints[0][2] * 0.4] : [0, 0, 0.2];
  const camPos = railPoint(layout.camera_rail, params.camera ?? 0.75);

  useEffect(() => { if (phase === "story") { reveal.current = 0; progress.current = 0; clock.current = 0; } }, [phase, result]);
  useFrame((_, dt) => {
    if (phase !== "story") return;
    clock.current += dt;
    const t = clock.current;
    reveal.current = t / 1.2;
    progress.current = (t - 1.5) / 2.6;
    if (t > 4.4) onStoryDone?.();
  });

  const start = () => { base.current = params; };
  const commit = () => { setLive(null); onCommit?.(); };
  const status = phase === "result" && result ? result.insights.airbag.level : "idle";
  const realOpacity = phase === "story" ? 0 : phase === "result" ? 0 : phase === "scanning" ? 0.55 : 1;

  const head = preview?.joints[15];
  const hand = preview?.joints[21];
  const seatHandle = [0.33, layout.seat.cushion_y - 0.04, 0.32 + seat];

  return (
    <>
      <color attach="background" args={["#04060b"]} />
      <fog attach="fog" args={["#04060b", 5, 32]} />
      <hemisphereLight args={["#c7d7f0", "#0b0f18", 0.55]} />
      <spotLight position={[0.1, 0.9, -0.05]} angle={0.75} penumbra={0.9} intensity={4} color="#ffe9cc" distance={2.2} />
      <pointLight position={[-0.4, 0.45, 0.55]} intensity={0.35} color="#60a5fa" distance={1.2} />
      <pointLight position={[0.15, 0.0, 0.55]} intensity={0.45} color="#22d3ee" distance={1.0} />
      <directionalLight position={[-2, 2, 3]} intensity={0.6} color="#9fb8ff" />

      <CarInterior layout={layout} seatOffset={seat} status={status} />
      <DashCamera position={camPos} target={target} active={phase === "scanning" || phase === "story"} />

      {preview && realOpacity > 0 && <Body faces={faces} verts={preview.verts} opacity={realOpacity} kind={showcase ? "holo" : "real"} />}
      {phase === "scanning" && preview && <ScanSweep center={target} />}
      {phase === "story" && result && (
        <>
          <ScanPoints points={result.scan} reveal={reveal} />
          <Rebuild faces={faces} snapshots={result.snapshots} final={result.verts} progress={progress} />
        </>
      )}
      {!showcase && phase !== "result" && <AirbagZones wheel={layout.wheel} />}
      {phase === "result" && result && (
        <>
          <Body faces={faces} verts={result.verts} kind="holo" />
          {!showcase && <AirbagZones wheel={layout.wheel} airbag={result.insights.airbag} />}
          {showTruth && <Body faces={faces} verts={result.truth.verts} kind="ghost" opacity={1.6} />}
        </>
      )}

      {/* objects placed in the cabin */}
      {(params.objects || []).map((o, i) => (
        <Draggable key={i} enabled={editable}
                   onStart={start}
                   onDrag={(p, s) => {
                     const b = base.current.objects[i].pos;
                     const pos = [clamp(b[0] + p.x - s.x, -0.5, 0.55), clamp(b[1] + p.y - s.y, -0.8, 0.75), clamp(b[2] + p.z - s.z, -0.1, 0.9)];
                     setParams((q) => ({ ...q, objects: q.objects.map((x, k) => (k === i ? { ...x, pos } : x)) }));
                   }}
                   onEnd={commit}>
          <group position={o.pos}><ObjectMesh kind={o.kind} size={layout.objects[o.kind]} /></group>
        </Draggable>
      ))}

      {/* handles: grab the occupant directly */}
      {editable && preview && !showcase && (
        <>
          <Draggable planeNormal={[1, 0, 0]} onStart={start} onEnd={commit}
                     onDrag={(p, s) => {
                       setLive((l) => ({ ...l, head: [head[0], p.y, p.z] }));
                       setParams((q) => ({ ...q, lean: clamp(base.current.lean + (p.z - s.z) / 0.16, -1, LEAN_MAX) }));
                     }}>
            <Handle position={live?.head || [head[0], head[1] + 0.02, head[2] + 0.02]} label="" hint="Pencher le conducteur" />
          </Draggable>
          <Draggable planeNormal={[1, 0, 0]} onStart={start} onEnd={commit}
                     onDrag={(p, s) => {
                       setLive((l) => ({ ...l, hand: [hand[0], p.y, hand[2]] }));
                       setParams((q) => ({ ...q, arm: clamp(base.current.arm + (p.y - s.y) / 0.3, 0, 1) }));
                     }}>
            <Handle position={live?.hand || hand} color="#f472b6" hint="Lâcher le volant (téléphone)" />
          </Draggable>
          <Draggable planeNormal={[0, 1, 0]} onStart={start} onEnd={commit}
                     onDrag={(p, s) => setParams((q) => ({ ...q, seat: clamp(base.current.seat + (p.z - s.z), -0.12, 0.06) }))}>
            <Handle position={seatHandle} color="#a78bfa" hint="Avancer / reculer le siège" />
          </Draggable>
          <Draggable onStart={start} onEnd={commit}
                     onDrag={(p, s, ray) => {
                       let best = 0, bd = Infinity;
                       for (let k = 0; k <= 60; k++) {
                         const pt = new THREE.Vector3(...railPoint(layout.camera_rail, k / 60));
                         const d = ray.distanceSqToPoint(pt);
                         if (d < bd) { bd = d; best = k / 60; }
                       }
                       setParams((q) => ({ ...q, camera: best }));
                     }}>
            <Handle position={camPos} color="#22d3ee" hint="Déplacer la caméra" />
          </Draggable>
        </>
      )}

      {showcase ? <Sway /> : (
        <OrbitControls makeDefault target={[0.0, -0.05, 0.22]} enableDamping minDistance={0.6} maxDistance={1.7}
                       minPolarAngle={0.5} maxPolarAngle={2.0} enablePan={false} />
      )}
    </>
  );
}

function Sway() {
  // slow cinematic drift of the camera for the home page
  useFrame(({ camera, clock }) => {
    const t = clock.elapsedTime * 0.25;
    camera.position.set(-0.85 + 0.08 * Math.sin(t), 0.74 + 0.03 * Math.sin(t * 1.7), -0.82);
    camera.lookAt(0.12, 0.02, 0.62);
  });
  return null;
}

export default function CabinScene(props) {
  const pos = props.showcase ? [-0.85, 0.74, -0.82] : [-1.0, 0.43, 0.86];
  return (
    <Canvas camera={{ position: pos, fov: props.showcase ? 62 : 56, near: 0.02, far: 60 }} dpr={[1, 2]}
            gl={{ antialias: true, toneMapping: THREE.ACESFilmicToneMapping }}>
      <Scene {...props} />
    </Canvas>
  );
}
