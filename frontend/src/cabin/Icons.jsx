const S = { fill: "none", stroke: "currentColor", strokeWidth: 1.8, strokeLinecap: "round", strokeLinejoin: "round" };

export const Icon = {
  airbag: (p) => (
    <svg viewBox="0 0 24 24" {...p}><circle cx="12" cy="12" r="8.5" {...S} /><circle cx="12" cy="12" r="3.2" {...S} />
      <path d="M12 3.5v5M12 15.5v5M3.5 12h5M15.5 12h5" {...S} /></svg>),
  posture: (p) => (
    <svg viewBox="0 0 24 24" {...p}><circle cx="11" cy="4.5" r="2" {...S} /><path d="M11 7.5l1.5 6.5h5l1.5 6M12.5 14l-3 6M10.8 8.5L8 12.5l3.5 1" {...S} />
      <path d="M5 20h6" {...S} /></svg>),
  wheel: (p) => (
    <svg viewBox="0 0 24 24" {...p}><circle cx="12" cy="12" r="8.5" {...S} /><circle cx="12" cy="13" r="2.2" {...S} />
      <path d="M3.8 11.2c3-1.5 13.4-1.5 16.4 0M12 15.2v5.2" {...S} /></svg>),
  person: (p) => (
    <svg viewBox="0 0 24 24" {...p}><circle cx="12" cy="5" r="2.5" {...S} /><path d="M7 21v-6l-1.5-1V10a3 3 0 013-3h7a3 3 0 013 3v4L17 15v6" {...S} /></svg>),
  eye: (p) => (
    <svg viewBox="0 0 24 24" {...p}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" {...S} /><circle cx="12" cy="12" r="3" {...S} /></svg>),
  check: (p) => (
    <svg viewBox="0 0 24 24" {...p}><path d="M12 2.8l7.5 3v5.6c0 4.6-3.2 8.3-7.5 9.8-4.3-1.5-7.5-5.2-7.5-9.8V5.8z" {...S} /><path d="M8.5 12l2.4 2.4 4.6-4.8" {...S} /></svg>),
  camera: (p) => (
    <svg viewBox="0 0 24 24" {...p}><rect x="3" y="7" width="14" height="10" rx="2.5" {...S} /><path d="M17 10.5l4-2.5v8l-4-2.5" {...S} /></svg>),
  sun: (p) => (
    <svg viewBox="0 0 24 24" {...p}><circle cx="12" cy="12" r="4" {...S} /><path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5.3 5.3l1.8 1.8M16.9 16.9l1.8 1.8M5.3 18.7l1.8-1.8M16.9 7.1l1.8-1.8" {...S} /></svg>),
  moon: (p) => (
    <svg viewBox="0 0 24 24" {...p}><path d="M20 14.5A8 8 0 019.5 4a8 8 0 1010.5 10.5z" {...S} /></svg>),
  glare: (p) => (
    <svg viewBox="0 0 24 24" {...p}><circle cx="7" cy="8" r="3" {...S} /><path d="M10 11l10 9M11.5 8.5L21 12M8.5 12l3 9" {...S} /></svg>),
  play: (p) => (<svg viewBox="0 0 24 24" {...p}><path d="M8 5.5v13l10-6.5z" fill="currentColor" /></svg>),
  help: (p) => (
    <svg viewBox="0 0 24 24" {...p}><circle cx="12" cy="12" r="9" {...S} /><path d="M9.5 9.5a2.5 2.5 0 114 2c-1 .6-1.5 1.2-1.5 2.3M12 17h.01" {...S} /></svg>),
  hand: (p) => (
    <svg viewBox="0 0 24 24" {...p}><path d="M8 13V5.5a1.5 1.5 0 013 0V11m0-1.5V4a1.5 1.5 0 013 0v6m0-4.5a1.5 1.5 0 013 0V13c0 4-2.5 7.5-6.5 7.5-2.4 0-4-1.2-5.3-3.2L4 14a1.5 1.5 0 012.5-1.7L8 14" {...S} /></svg>),
};

/** Small seated silhouettes for the occupant picker (scaled by stature / build). */
export function Silhouette({ stature = 0, build = 0, active }) {
  const h = 1 + stature * 0.09, w = 1 + build * 0.16;
  return (
    <svg viewBox="0 0 40 48" className={`silhouette ${active ? "on" : ""}`}>
      <g transform={`translate(20 46) scale(${w} ${h}) translate(-20 -46)`}>
        <circle cx="19" cy="9" r="4.2" fill="currentColor" />
        <path d="M14 15.5h8.5a3 3 0 013 3V31h7a2.5 2.5 0 012.5 2.5V45h-4.5V35.5H17a4 4 0 01-4-4V16.5a1 1 0 011-1z" fill="currentColor" />
      </g>
    </svg>
  );
}
