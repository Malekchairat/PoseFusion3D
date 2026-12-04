import { useMemo } from "react";
import { Canvas } from "@react-three/fiber";
import { OrbitControls, Grid, GizmoHelper, GizmoViewport } from "@react-three/drei";
import * as THREE from "three";
import { turbo } from "../colormap.js";

function useIndex(faces) {
  return useMemo(() => (faces ? new THREE.Uint32BufferAttribute(faces.flat(), 1) : null), [faces]);
}

function Body({ index, verts, colors, color = "#cbd5e1", opacity = 1, wireframe = false }) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setIndex(index);
    g.setAttribute("position", new THREE.Float32BufferAttribute(verts.flat(), 3));
    if (colors) g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    g.computeVertexNormals();
    return g;
  }, [index, verts, colors]);
  return (
    <mesh geometry={geometry} renderOrder={opacity < 1 ? 2 : 1}>
      <meshStandardMaterial
        vertexColors={!!colors} color={colors ? "#ffffff" : color} roughness={0.55} metalness={0.05}
        transparent={opacity < 1} opacity={opacity} depthWrite={opacity >= 1} wireframe={wireframe}
        side={THREE.DoubleSide}
      />
    </mesh>
  );
}

function Cloud({ points, colors, color, size = 0.012 }) {
  const geometry = useMemo(() => {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(points.flat(), 3));
    if (colors) g.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    return g;
  }, [points, colors]);
  return (
    <points geometry={geometry}>
      <pointsMaterial size={size} vertexColors={!!colors} color={colors ? "#ffffff" : color} sizeAttenuation />
    </points>
  );
}

function Skeleton({ joints, parents, color }) {
  const geometry = useMemo(() => {
    const pos = [];
    parents.forEach((p, j) => { if (p >= 0) pos.push(...joints[p], ...joints[j]); });
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }, [joints, parents]);
  return (
    <group>
      <lineSegments geometry={geometry} renderOrder={5}>
        <lineBasicMaterial color={color} depthTest={false} transparent />
      </lineSegments>
      {joints.map((j, i) => (
        <mesh key={i} position={j} renderOrder={6}>
          <sphereGeometry args={[0.014, 10, 10]} />
          <meshBasicMaterial color={color} depthTest={false} transparent />
        </mesh>
      ))}
    </group>
  );
}

function Sensor({ sensor }) {
  const lines = useMemo(() => {
    if (!sensor?.frustum) return null;
    const c = sensor.center, f = sensor.frustum, pos = [];
    for (let i = 0; i < 4; i++) pos.push(...c, ...f[i], ...f[i], ...f[(i + 1) % 4]);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    return g;
  }, [sensor]);
  const occ = useMemo(() => {
    if (!sensor?.occluder) return null;
    const q = sensor.occluder;
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute([...q[0], ...q[1], ...q[2], ...q[0], ...q[2], ...q[3]], 3));
    g.computeVertexNormals();
    return g;
  }, [sensor]);
  if (!sensor) return null;
  return (
    <group>
      <mesh position={sensor.center}>
        <boxGeometry args={[0.08, 0.05, 0.05]} />
        <meshStandardMaterial color="#22d3ee" emissive="#0e7490" />
      </mesh>
      {lines && (
        <lineSegments geometry={lines}>
          <lineBasicMaterial color="#22d3ee" transparent opacity={0.7} />
        </lineSegments>
      )}
      {occ && (
        <mesh geometry={occ}>
          <meshStandardMaterial color="#64748b" transparent opacity={0.35} side={THREE.DoubleSide} depthWrite={false} />
        </mesh>
      )}
    </group>
  );
}

/**
 * layers: { scan, removed, gt, fit, gtSkel, fitSkel, sensor }
 * scene:  { points, pointColors, removed, gt, gtJoints, fit, fitColors, fitJoints, parents, sensor, floorY }
 */
export default function Viewer3D({ faces, layers, scene }) {
  const index = useIndex(faces);
  if (!index || !scene) return null;
  const target = scene.target || [0, 0, 0];
  return (
    <Canvas camera={{ position: [target[0] + 1.3, target[1] + 0.5, target[2] + 2.4], fov: 40, near: 0.01, far: 50 }}
            dpr={[1, 2]} gl={{ antialias: true }}>
      <color attach="background" args={["#0b1018"]} />
      <hemisphereLight args={["#dbeafe", "#1e293b", 0.9]} />
      <directionalLight position={[2, 4, 3]} intensity={1.6} />
      <directionalLight position={[-3, 2, -2]} intensity={0.5} />
      <Grid position={[0, scene.floorY ?? -1.2, 0]} args={[10, 10]} cellSize={0.25} cellColor="#1e293b"
            sectionSize={1} sectionColor="#334155" fadeDistance={9} infiniteGrid />
      {layers.fit && scene.fit && <Body index={index} verts={scene.fit} colors={scene.fitColors} color="#60a5fa" />}
      {layers.gt && scene.gt && <Body index={index} verts={scene.gt} color="#e2e8f0" opacity={0.22} />}
      {layers.scan && scene.points && <Cloud points={scene.points} colors={scene.pointColors} color="#f5a524" />}
      {layers.removed && scene.removed?.length > 0 && <Cloud points={scene.removed} color="#ef4444" size={0.018} />}
      {layers.gtSkel && scene.gtJoints && <Skeleton joints={scene.gtJoints} parents={scene.parents} color="#22d3ee" />}
      {layers.fitSkel && scene.fitJoints && <Skeleton joints={scene.fitJoints} parents={scene.parents} color="#f472b6" />}
      {layers.sensor && <Sensor sensor={scene.sensor} />}
      <OrbitControls target={target} makeDefault enableDamping />
      <GizmoHelper alignment="bottom-right" margin={[60, 60]}>
        <GizmoViewport labelColor="#0b1018" axisHeadScale={0.9} />
      </GizmoHelper>
    </Canvas>
  );
}

export function errorColors(errors, cmax = 100) {
  const out = new Float32Array(errors.length * 3);
  errors.forEach((e, i) => {
    const [r, g, b] = turbo(Math.min(e / cmax, 1));
    out[3 * i] = r; out[3 * i + 1] = g; out[3 * i + 2] = b;
  });
  return out;
}
