import { useEffect, useState } from "react";

export default function Loader({ steps, slow = false }) {
  const [i, setI] = useState(0);
  const [t, setT] = useState(0);
  useEffect(() => {
    const per = slow ? 9000 : 3500;
    const a = setInterval(() => setI((x) => Math.min(x + 1, steps.length - 1)), per);
    const b = setInterval(() => setT((x) => x + 1), 1000);
    return () => { clearInterval(a); clearInterval(b); };
  }, [steps.length, slow]);
  return (
    <div className="loader">
      <div className="spinner" />
      <ol>
        {steps.map((s, k) => (
          <li key={k} className={k < i ? "done" : k === i ? "now" : ""}>{k < i ? "✓" : k === i ? "●" : "○"} {s}</li>
        ))}
      </ol>
      <span className="muted">{t} s</span>
    </div>
  );
}
