import { TERMS, STAGES } from "../explain.js";

const PIPE = [
  { t: "Capteur RGB-D", d: "Image de profondeur + image couleur, une seule vue, en habitacle", tag: "OpenCV" },
  { t: "Nuage partiel", d: "Rétroprojection des pixels en points 3D", tag: "NumPy" },
  { t: "Nettoyage", d: "Retrait des aberrants, du sol et des murs", tag: "Open3D" },
  { t: "Points clés 2D", d: "Articulations détectées dans l'image couleur", tag: "RGB" },
  { t: "Ajustement SMPL", d: "Optimisation multimodale robuste en 3 étapes", tag: "PyTorch" },
  { t: "Corps complet", d: "Maillage 6 890 sommets, 24 articulations, taille et poids", tag: "SMPL" },
];

const RESULTS = [
  ["ICP rigide (Open3D)", 55.8, 41.9, 61.6], ["Profondeur L2", 41.7, 33.0, 52.2],
  ["Profondeur robuste", 26.2, 26.1, 37.0], ["Profondeur + priors", 28.5, 20.3, 28.1],
  ["RGB 2D seul", 171.0, 95.3, 261.9], ["Fusion profondeur + RGB", 24.6, 18.2, 24.6],
];

export default function MethodView() {
  return (
    <div className="method">
      <section className="hero">
        <h1>Reconstruire un corps entier à partir d'une vue partielle</h1>
        <p>
          En habitacle, un capteur placé sur le tableau de bord ne voit que l'avant du conducteur, le volant cache une
          partie du corps et les mesures sont bruitées. <b>PoseFusion 3D</b> retrouve malgré tout la <b>morphologie</b> et
          la <b>posture</b> complètes, en ajustant un modèle statistique du corps humain (<b>SMPL</b>) sur deux
          sources complémentaires : un <b>nuage de points de profondeur</b> et des <b>articulations 2D</b> vues par une
          caméra couleur.
        </p>
      </section>

      <section className="card">
        <h3>Le pipeline</h3>
        <div className="pipe">
          {PIPE.map((p, i) => (
            <div key={i} className="pipe-step">
              <span className="pipe-tag">{p.tag}</span>
              <b>{p.t}</b>
              <span>{p.d}</span>
            </div>
          ))}
        </div>
      </section>

      <div className="two">
        <section className="card">
          <h3>Le modèle SMPL</h3>
          <p>Un maillage de <b>6 890 sommets</b> appris sur des milliers de scans, piloté par :</p>
          <ul>
            <li><b>β</b> (10 valeurs) : la forme — taille, corpulence, proportions ;</li>
            <li><b>θ</b> (72 valeurs) : les rotations des 24 articulations (axe-angle) ;</li>
            <li>une <b>translation</b> (3 valeurs).</li>
          </ul>
          <p className="muted">Les sommets suivent les articulations par <i>Linear Blend Skinning</i>. Reconstruire un corps
            revient donc à trouver 85 nombres : un problème d'optimisation.</p>
        </section>
        <section className="card">
          <h3>La fonction d'énergie</h3>
          <div className="formula">E = Σ termes pondérés, minimisée par descente de gradient (Adam, PyTorch)</div>
          {Object.values(TERMS).map((t) => (
            <div key={t.label} className="term"><span className="sw" style={{ background: t.color }} />
              <div><b>{t.label}</b><br /><span>{t.text}</span></div></div>
          ))}
          <p className="muted">ρ = Geman-McClure : ρ(r²) = r² / (r² + σ²). Quadratique pour les petites erreurs, saturée
            pour les grandes : un point aberrant pèse au plus 1.</p>
        </section>
      </div>

      <div className="two">
        <section className="card">
          <h3>Optimisation en 3 étapes</h3>
          {STAGES.map((s) => <div key={s.name} className="stage-row"><b>{s.name}</b><span>{s.text}</span></div>)}
          <p className="muted">Le problème n'est pas convexe : libérer tous les paramètres d'un coup fait tordre les membres
            pour compenser un mauvais placement global. D'où l'approche du grossier au fin et le test de deux
            postures de départ.</p>
        </section>
        <section className="card">
          <h3>Résultats (144 ajustements, données simulées)</h3>
          <table className="res">
            <thead><tr><th>Variante</th><th>MPJPE</th><th>PA-MPJPE</th><th>V2V</th></tr></thead>
            <tbody>
              {RESULTS.map((r) => (
                <tr key={r[0]} className={r[0].startsWith("Fusion") ? "best-row" : ""}>
                  <td>{r[0]}</td><td>{r[1]}</td><td>{r[2]}</td><td>{r[3]}</td></tr>))}
            </tbody>
          </table>
          <p className="muted">Erreurs moyennes en mm sur 8 conditions d'occultation et de bruit, 3 sujets. La fusion améliore
            la profondeur seule de 14 % (MPJPE). Le RGB seul échoue en 3D car la distance est ambiguë avec une seule
            caméra.</p>
        </section>
      </div>

      <section className="card">
        <h3>Limites et suite</h3>
        <div className="limits">
          <div><b>Données simulées</b><span>La prochaine étape est l'évaluation sur de vraies acquisitions annotées
            (BEHAVE, HuMMan) et en habitacle (TICaM, Drive&amp;Act).</span></div>
          <div><b>Vêtements, siège</b><span>SMPL modélise le corps nu ; le siège cache le dos et les cuisses. Pistes :
            terme de contact avec le siège, modèles habillés.</span></div>
          <div><b>Prior de pose simple</b><span>Un prior appris (GMM, VPoser) et des postures issues de capture de
            mouvement (AMASS) rendraient le système plus réaliste.</span></div>
          <div><b>Vitesse</b><span>~10 s par sujet sur CPU. Un réseau de régression pour initialiser + quelques
            itérations permettraient le temps réel.</span></div>
        </div>
      </section>
    </div>
  );
}
