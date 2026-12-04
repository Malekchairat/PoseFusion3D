import { useEffect, useLayoutEffect, useState } from "react";

export const TOUR = [
  { sel: ".cabin-stage", title: "Bienvenue dans l'habitacle",
    text: "Voici un conducteur dans sa voiture, de nuit. Une petite caméra (le point bleu) l'observe depuis le tableau de bord." },
  { sel: ".cabin-stage", title: "Attrapez le conducteur",
    text: "Les points lumineux se déplacent à la souris ou au doigt : la tête pour le pencher, la main rose pour lâcher le volant, le point violet pour bouger le siège, le point bleu pour déplacer la caméra." },
  { sel: ".story-steps", title: "Ce qui se passe ensuite",
    text: "À chaque changement, la caméra observe, PoseFusion reconstruit le corps entier en 3D, puis la voiture en tire des conclusions." },
  { sel: ".dash-panel", title: "L'écran de bord",
    text: "Ici, la voiture explique ce qu'elle a compris : airbag, posture, mains, morphologie. Cliquez sur « Pourquoi ? » pour comprendre chaque résultat." },
  { sel: ".dock", title: "Essayez des situations",
    text: "Choisissez un autre occupant, une situation du quotidien, posez une veste sur ses genoux ou passez en conduite de nuit." },
];

export default function Tour({ open, onClose }) {
  const [step, setStep] = useState(0);
  const [rect, setRect] = useState(null);
  useEffect(() => { if (open) setStep(0); }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const update = () => {
      const el = document.querySelector(TOUR[step].sel);
      setRect(el ? el.getBoundingClientRect() : null);
    };
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [open, step]);
  if (!open || !rect) return null;
  const s = TOUR[step];
  const last = step === TOUR.length - 1;
  const pad = 8;
  const below = rect.top + rect.height / 2 < window.innerHeight / 2;
  const big = rect.height > window.innerHeight * 0.55;
  const bubble = big
    ? { top: rect.bottom - 230, left: rect.left + 24 }
    : below ? { top: rect.bottom + 14, left: Math.min(rect.left, window.innerWidth - 380) }
      : { top: rect.top - 14, left: Math.min(rect.left, window.innerWidth - 380), transform: "translateY(-100%)" };
  return (
    <div className="tour">
      <div className="tour-hole" style={{ top: rect.top - pad, left: rect.left - pad, width: rect.width + 2 * pad, height: rect.height + 2 * pad }} />
      <div className="tour-bubble" style={bubble}>
        <span className="tour-count">{step + 1} / {TOUR.length}</span>
        <h4>{s.title}</h4>
        <p>{s.text}</p>
        <div className="tour-actions">
          <button className="btn-ghost sm" onClick={onClose}>Passer</button>
          <button className="btn-primary sm" onClick={() => (last ? onClose() : setStep(step + 1))}>{last ? "C'est parti" : "Suivant"}</button>
        </div>
      </div>
    </div>
  );
}
