import { useMemo, useRef } from "react";
import { useFrame } from "@react-three/fiber";
import { RoundedBox } from "@react-three/drei";
import * as THREE from "three";

const LEATHER = "#1c212c";
const TRIM = "#11151d";
const STATUS = { safe: "#34d399", warn: "#fbbf24", danger: "#f87171", idle: "#22d3ee" };

/** Quaternion that turns +Z into the given normal. */
function useAlign(normal) {
  return useMemo(() => {
    const n = new THREE.Vector3(...normal).normalize();
    return new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 0, 1), n);
  }, [normal]);
}

export function SteeringWheel({ wheel, status = "idle" }) {
  const q = useAlign(wheel.normal);
  const glow = STATUS[status] || STATUS.idle;
  const ring = useRef();
  useFrame(({ clock }) => {
    if (ring.current) ring.current.material.emissiveIntensity = 1.4 + 0.6 * Math.sin(clock.elapsedTime * 3);
  });
  return (
    <group position={wheel.center} quaternion={q}>
      <mesh>
        <torusGeometry args={[wheel.radius, wheel.tube * 1.35, 20, 72]} />
        <meshStandardMaterial color="#151922" roughness={0.45} metalness={0.2} />
      </mesh>
      {/* hub = airbag, its ring shows the airbag decision */}
      <mesh position={[0, 0, -0.01]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.075, 0.08, 0.05, 40]} />
        <meshStandardMaterial color="#1b2029" roughness={0.6} />
      </mesh>
      <mesh ref={ring} position={[0, 0, -0.037]}>
        <torusGeometry args={[0.062, 0.006, 10, 48]} />
        <meshStandardMaterial color={glow} emissive={glow} emissiveIntensity={1.6} toneMapped={false} />
      </mesh>
      {[0, Math.PI, -Math.PI / 2].map((a, i) => (
        <mesh key={i} rotation={[0, 0, a]} position={[Math.cos(a) * wheel.radius * 0.55, Math.sin(a) * wheel.radius * 0.55, 0]}>
          <boxGeometry args={[wheel.radius * 0.8, 0.032, 0.014]} />
          <meshStandardMaterial color="#1a1f28" roughness={0.5} metalness={0.3} />
        </mesh>
      ))}
      {/* column towards the dashboard */}
      <mesh position={[0, 0, -0.2]} rotation={[Math.PI / 2, 0, 0]}>
        <cylinderGeometry args={[0.05, 0.035, 0.36, 20]} />
        <meshStandardMaterial color={TRIM} roughness={0.7} />
      </mesh>
    </group>
  );
}

export function Seat({ seat, offset = 0 }) {
  const cushionTop = seat.cushion_y;
  return (
    <group position={[0, 0, offset]}>
      <RoundedBox args={[0.56, 0.13, 0.56]} radius={0.05} smoothness={4} position={[0, cushionTop - 0.07, 0.13]}>
        <meshStandardMaterial color={LEATHER} roughness={0.75} />
      </RoundedBox>
      <group position={[0, cushionTop, seat.back_z - 0.05]} rotation={[-0.2, 0, 0]}>
        <RoundedBox args={[0.56, 0.86, 0.13]} radius={0.06} smoothness={4} position={[0, 0.45, 0]}>
          <meshStandardMaterial color={LEATHER} roughness={0.75} />
        </RoundedBox>
        {/* side bolsters with a light seam */}
        {[-0.25, 0.25].map((x) => (
          <mesh key={x} position={[x, 0.45, 0.068]}>
            <boxGeometry args={[0.006, 0.72, 0.004]} />
            <meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={0.6} toneMapped={false} />
          </mesh>
        ))}
        <RoundedBox args={[0.28, 0.17, 0.11]} radius={0.05} smoothness={4} position={[0, 0.98, -0.01]}>
          <meshStandardMaterial color={LEATHER} roughness={0.75} />
        </RoundedBox>
      </group>
      {/* rails */}
      {[-0.2, 0.2].map((x) => (
        <mesh key={x} position={[x, cushionTop - 0.2, 0.1]}>
          <boxGeometry args={[0.03, 0.06, 0.7]} />
          <meshStandardMaterial color="#0c0f15" metalness={0.6} roughness={0.4} />
        </mesh>
      ))}
    </group>
  );
}

function Dashboard() {
  return (
    <group>
      <RoundedBox args={[2.0, 0.3, 0.55]} radius={0.08} smoothness={4} position={[-0.15, 0.16, 1.02]}>
        <meshStandardMaterial color="#141822" roughness={0.8} />
      </RoundedBox>
      <RoundedBox args={[2.0, 0.42, 0.3]} radius={0.06} smoothness={4} position={[-0.15, -0.12, 0.98]}>
        <meshStandardMaterial color="#0f131b" roughness={0.85} />
      </RoundedBox>
      {/* ambient light strip */}
      <mesh position={[-0.15, 0.05, 0.745]}>
        <boxGeometry args={[1.9, 0.006, 0.006]} />
        <meshStandardMaterial color="#22d3ee" emissive="#22d3ee" emissiveIntensity={2} toneMapped={false} />
      </mesh>
      {/* instrument cluster behind the wheel */}
      <mesh position={[0, 0.27, 0.8]} rotation={[-0.5, 0, 0]}>
        <planeGeometry args={[0.36, 0.11]} />
        <meshStandardMaterial color="#0b2a3a" emissive="#0e7490" emissiveIntensity={0.7} toneMapped={false} />
      </mesh>
      {/* centre screen */}
      <mesh position={[-0.46, 0.3, 0.84]} rotation={[-0.35, 0.18, 0]}>
        <planeGeometry args={[0.3, 0.19]} />
        <meshStandardMaterial color="#0b1f33" emissive="#1e3a8a" emissiveIntensity={0.6} toneMapped={false} />
      </mesh>
      {/* centre console */}
      <RoundedBox args={[0.24, 0.28, 0.9]} radius={0.05} smoothness={4} position={[-0.42, -0.52, 0.35]}>
        <meshStandardMaterial color="#12161f" roughness={0.8} />
      </RoundedBox>
      <mesh position={[-0.42, -0.34, 0.45]}>
        <sphereGeometry args={[0.035, 20, 20]} />
        <meshStandardMaterial color="#2a303c" metalness={0.7} roughness={0.3} />
      </mesh>
    </group>
  );
}

function Door() {
  return (
    <group position={[0.62, 0, 0.1]}>
      <RoundedBox args={[0.08, 0.72, 1.5]} radius={0.03} smoothness={3} position={[0, -0.42, 0.15]}>
        <meshStandardMaterial color="#12161f" roughness={0.85} />
      </RoundedBox>
      <RoundedBox args={[0.1, 0.06, 0.55]} radius={0.025} smoothness={3} position={[-0.05, -0.18, 0.05]}>
        <meshStandardMaterial color={LEATHER} roughness={0.7} />
      </RoundedBox>
      <mesh position={[-0.045, -0.05, 0.15]}>
        <boxGeometry args={[0.004, 0.006, 1.3]} />
        <meshStandardMaterial color="#fbbf24" emissive="#fbbf24" emissiveIntensity={1.2} toneMapped={false} />
      </mesh>
    </group>
  );
}

function Glass() {
  // windscreen from the dashboard to the roof, and the roof itself
  const shape = useMemo(() => {
    const g = new THREE.BufferGeometry();
    const p = [-1.15, 0.31, 1.25, 0.75, 0.31, 1.25, 0.65, 0.92, 0.38, -1.05, 0.92, 0.38];
    g.setAttribute("position", new THREE.Float32BufferAttribute(p, 3));
    g.setIndex([0, 1, 2, 0, 2, 3]);
    g.computeVertexNormals();
    return g;
  }, []);
  return (
    <group>
      <mesh geometry={shape}>
        <meshPhysicalMaterial color="#9fd8ff" transparent opacity={0.07} roughness={0} side={THREE.DoubleSide} depthWrite={false} />
      </mesh>
      <mesh position={[-0.2, 0.94, -0.2]} rotation={[Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.0, 1.2]} />
        <meshStandardMaterial color="#0b0e14" side={THREE.DoubleSide} />
      </mesh>
      {/* A-pillar */}
      <mesh position={[0.7, 0.62, 0.82]} rotation={[0.85, 0, 0]}>
        <boxGeometry args={[0.06, 0.78, 0.07]} />
        <meshStandardMaterial color="#0e1118" />
      </mesh>
      {/* rear-view mirror */}
      <RoundedBox args={[0.24, 0.07, 0.03]} radius={0.015} position={[-0.42, 0.78, 0.58]}>
        <meshStandardMaterial color="#141822" metalness={0.3} />
      </RoundedBox>
      <mesh position={[-0.42, 0.86, 0.5]}>
        <cylinderGeometry args={[0.008, 0.008, 0.14]} />
        <meshStandardMaterial color="#141822" />
      </mesh>
    </group>
  );
}

/** Soft round sprite for points (bokeh lights, scan points). */
let _dot = null;
export function dotTexture() {
  if (_dot) return _dot;
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d");
  const r = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  r.addColorStop(0, "rgba(255,255,255,1)");
  r.addColorStop(0.35, "rgba(255,255,255,0.85)");
  r.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = r;
  g.fillRect(0, 0, 64, 64);
  _dot = new THREE.CanvasTexture(c);
  return _dot;
}

/** Night city lights drifting outside, as if the car were driving. */
function CityLights({ count = 260 }) {
  const ref = useRef();
  const { geometry, speeds } = useMemo(() => {
    const pos = new Float32Array(count * 3), col = new Float32Array(count * 3), speeds = new Float32Array(count);
    const palette = [[1, 0.75, 0.35], [0.55, 0.85, 1], [1, 1, 1], [1, 0.45, 0.4]];
    for (let i = 0; i < count; i++) {
      pos[3 * i] = (Math.random() - 0.5) * 18;
      pos[3 * i + 1] = -0.4 + Math.random() * 1.9;
      pos[3 * i + 2] = 3 + Math.random() * 28;
      const c = palette[Math.floor(Math.random() * palette.length)];
      col.set(c, 3 * i);
      speeds[i] = 2 + Math.random() * 3;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.BufferAttribute(col, 3));
    return { geometry: g, speeds };
  }, [count]);
  useFrame((_, dt) => {
    const p = geometry.attributes.position.array;
    for (let i = 0; i < count; i++) {
      p[3 * i + 2] -= speeds[i] * dt;
      if (p[3 * i + 2] < 2.5) p[3 * i + 2] = 31;
    }
    geometry.attributes.position.needsUpdate = true;
  });
  return (
    <points ref={ref} geometry={geometry}>
      <pointsMaterial size={0.32} map={dotTexture()} vertexColors transparent opacity={0.8} sizeAttenuation depthWrite={false} />
    </points>
  );
}

export default function CarInterior({ layout, seatOffset = 0, status }) {
  return (
    <group>
      <mesh position={[-0.2, -0.87, 0.3]} rotation={[-Math.PI / 2, 0, 0]}>
        <planeGeometry args={[2.4, 2.6]} />
        <meshStandardMaterial color="#0a0d13" roughness={0.95} />
      </mesh>
      <Seat seat={layout.seat} offset={seatOffset} />
      <SteeringWheel wheel={layout.wheel} status={status} />
      <Dashboard />
      <Door />
      <Glass />
      <CityLights />
    </group>
  );
}
