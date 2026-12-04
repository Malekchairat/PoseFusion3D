import { useEffect, useState } from "react";
import { Icon } from "./Icons.jsx";

const fmt = (x, d = 0) => x.toLocaleString("fr-FR", { maximumFractionDigits: d, minimumFractionDigits: d });

function Card({ level = "idle", icon, label, title, children, why, className = "" }) {
  const [open, setOpen] = useState(false);
  return (
    <div className={`ins-card lvl-${level} ${className}`}>
      <div className="ins-head">
        <div className="ins-icon">{icon}</div>
        <div className="ins-titles">
          <span>{label}</span>
          <b>{title}</b>
        </div>
        <i className="ins-dot" />
      </div>
      {children && <div className="ins-body">{children}</div>}
      {why && (
        <>
          <button className="why" onClick={() => setOpen(!open)}>{open ? "Masquer" : "Pourquoi ?"}</button>
          {open && <p className="why-text">{why}</p>}
        </>
      )}
    </div>
  );
}

function DistanceGauge({ cm }) {
  // 0 cm (on the wheel) ... 60 cm; zones: < 22 danger, 22-32 warn, > 32 safe
  const x = Math.min(cm, 60) / 60 * 100;
  return (
    <div className="gauge">
      <div className="gauge-bar"><span className="z1" /><span className="z2" /><span className="z3" /></div>
      <div className="gauge-pin" style={{ left: `${x}%` }} />
      <div className="gauge-legend"><span>volant</span><span>{fmt(cm)} cm</span><span>loin</span></div>
    </div>
  );
}

/** Seconds since the analysis started, with a progress bar: there is nothing to click, it continues by itself. */
function Progress({ phase }) {
  const [t, setT] = useState(0);
  useEffect(() => {
    if (phase !== "scanning") return;
    const t0 = Date.now();
    setT(0);
    const id = setInterval(() => setT((Date.now() - t0) / 1000), 200);
    return () => clearInterval(id);
  }, [phase]);
  const pct = phase === "story" ? 100 : Math.min(92, (t / 8) * 92);
  return (
    <div className="dash-progress">
      <div className="bar"><i style={{ width: `${pct}%` }} /></div>
      <small>
        {phase === "story" ? "Reconstruction terminée, les résultats arrivent…"
          : t < 12 ? `Analyse en cours · ${Math.floor(t)} s · rien à faire, la suite s'affiche toute seule`
          : `Encore un peu de patience · ${Math.floor(t)} s (plus d'objets = un peu plus long)`}
      </small>
    </div>
  );
}

export function InsightPanel({ result, phase, showTruth, setShowTruth }) {
  if (phase === "scanning" || phase === "story" || !result) {
    return (
      <div className="dash-panel">
        <div className="dash-title"><span className="live" /> Écran de bord</div>
        {phase === "scanning" || phase === "story" ? (
          <div className="dash-wait">
            <div className="pulse-ring" />
            <b>{phase === "scanning" ? "La caméra observe l'habitacle…" : "PoseFusion reconstruit le corps…"}</b>
            <p>{phase === "scanning"
              ? "Elle ne voit qu'une partie du conducteur : le volant, les bras ou un objet cachent le reste."
              : "À partir des points mesurés, le modèle 3D du corps prend forme, y compris les parties cachées."}</p>
            <Progress phase={phase} />
          </div>
        ) : (
          <div className="dash-wait idle">
            <Icon.hand width="38" height="38" />
            <b>À vous de jouer</b>
            <p>Attrapez les <span className="dot-y" /> points lumineux pour bouger le conducteur, choisissez une situation en bas,
              ou déposez un objet sur ses genoux. La voiture analyse la scène automatiquement.</p>
          </div>
        )}
      </div>
    );
  }
  const i = result.insights, c = result.check;
  const okCount = [c.same_airbag, c.same_posture, c.same_hands].filter(Boolean).length;
  return (
    <div className="dash-panel">
      <div className="dash-title"><span className="live ok" /> Ce que la voiture a compris</div>

      <Card level={i.airbag.level} icon={<Icon.airbag />} label="Airbag" title={i.airbag.title}
            why={`La tête ou le buste du conducteur reconstruit est à ${fmt(i.airbag.distance_cm)} cm du centre du volant, là où se trouve l'airbag. En dessous de 32 cm, un déploiement à pleine puissance devient risqué ; en dessous de 22 cm, l'occupant est considéré « hors position ». (Seuils de démonstration.)`}>
        <p>{i.airbag.text}</p>
        <DistanceGauge cm={i.airbag.distance_cm} />
      </Card>

      <div className="ins-grid">
        <Card level={i.posture.level} icon={<Icon.posture />} label="Posture" title={i.posture.title}
              why={`L'inclinaison du buste (du bassin jusqu'au cou) est mesurée sur le corps reconstruit : ${fmt(Math.abs(i.posture.angle_deg))}° ${i.posture.angle_deg >= 0 ? "vers l'avant" : "vers l'arrière"}.`} />
        <Card level={i.hands.level} icon={<Icon.wheel />} label="Mains" title={i.hands.title}
              why="La voiture regarde si les poignets du corps reconstruit sont sur la jante du volant, même si la caméra ne voit pas bien les mains." />
      </div>

      <Card level="idle" icon={<Icon.person />} label="Occupant" title={`≈ ${fmt(i.occupant.height_cm / 100, 2)} m · ${i.occupant.size}`}
            why="Le corps reconstruit est « redressé » virtuellement pour mesurer sa taille, et son volume donne une estimation du poids. Utile pour adapter la force de l'airbag à la morphologie.">
        <p className="muted-s">Poids estimé ≈ {fmt(i.occupant.weight_kg)} kg</p>
      </Card>

      <Card level={i.confidence.level} icon={<Icon.eye />} label="Ce que la caméra voyait" title={`Fiabilité ${i.confidence.title.toLowerCase()}`}
            why="Plus la caméra voit le corps, plus la reconstruction est sûre. Quand une grande partie est cachée, PoseFusion complète avec ce qu'il sait d'un corps humain assis, mais la voiture doit rester plus prudente.">
        <div className="vis-bar"><span style={{ width: `${Math.round(i.visibility.fraction * 100)}%` }} /></div>
        <p className="muted-s">{Math.round(i.visibility.fraction * 100)} % du corps visible par la caméra</p>
      </Card>

      <Card level={okCount === 3 ? "safe" : "warn"} icon={<Icon.check />} label="Vérification" className="verify"
            title={okCount === 3 ? "Tout est juste" : `${okCount} conclusion${okCount > 1 ? "s" : ""} juste${okCount > 1 ? "s" : ""} sur 3`}
            why="Dans ce simulateur, on connaît la vraie position du conducteur. On peut donc vérifier que la voiture a tiré les bonnes conclusions, et mesurer l'écart entre le corps reconstruit et le vrai corps.">
        <ul className="checks">
          <li className={c.same_airbag ? "ok" : "ko"}>Airbag</li>
          <li className={c.same_posture ? "ok" : "ko"}>Posture</li>
          <li className={c.same_hands ? "ok" : "ko"}>Mains</li>
        </ul>
        <p className="muted-s">Écart moyen avec la vraie personne : <b>{fmt(c.joint_error_cm, 1)} cm</b></p>
        <label className="toggle">
          <input type="checkbox" checked={showTruth} onChange={(e) => setShowTruth(e.target.checked)} />
          <span /> Afficher la vraie personne en transparence
        </label>
      </Card>

      <div className="dash-next">
        <b>Et maintenant ?</b> Changez quelque chose : une autre situation en bas, attrapez la tête pour le pencher,
        ou passez en <i>Nuit</i>. La voiture refait l'analyse toute seule. Pour comparer les capteurs, ouvrez
        « Pourquoi deux capteurs ? » en haut.
      </div>
    </div>
  );
}
