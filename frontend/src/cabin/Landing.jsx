import CabinScene from "./CabinScene.jsx";
import { DEFAULT_PARAMS } from "./CabinView.jsx";
import { Icon } from "./Icons.jsx";

export default function Landing({ faces, layout, preview, go }) {
  return (
    <div className="landing">
      <section className="hero">
        <div className="hero-scene">
          <CabinScene faces={faces} layout={layout} params={DEFAULT_PARAMS} setParams={() => {}} preview={preview}
                      phase="idle" editable={false} showcase />
        </div>
        <div className="hero-text">
          <span className="eyebrow">PoseFusion 3D · Habitacle intelligent</span>
          <h1>Une voiture qui <em>comprend</em> qui est à bord.</h1>
          <p>Les airbags et les alertes de sécurité sont réglés pour un passager « moyen ». Pourtant, chaque
            conducteur est différent, et il bouge : il se penche, prend son téléphone, recule son siège.
            PoseFusion 3D permet à la voiture de <b>voir le corps entier de son occupant</b>, même quand la caméra
            n'en aperçoit qu'une partie.</p>
          <div className="hero-cta">
            <button className="btn-primary" onClick={() => go("cabin")}><Icon.play width="16" height="16" /> Entrer dans l'habitacle</button>
            <button className="btn-ghost" onClick={() => go("fusion")}>Pourquoi deux capteurs ?</button>
          </div>
        </div>
      </section>

      <section className="story">
        <div className="story-card">
          <div className="story-num">1</div>
          <h3>Le problème</h3>
          <p>La caméra du tableau de bord ne voit qu'une partie du conducteur : le volant cache le buste, les jambes
            sont dans l'ombre, une veste peut couvrir les genoux. Avec une vue aussi partielle, impossible de savoir
            précisément comment il est assis.</p>
        </div>
        <div className="story-card">
          <div className="story-num">2</div>
          <h3>La solution</h3>
          <p>PoseFusion combine deux capteurs, une caméra de profondeur et une caméra couleur, et ajuste un
            modèle 3D du corps humain sur ce qu'ils mesurent. Les parties cachées sont complétées de façon
            réaliste, car le modèle sait à quoi ressemble un corps.</p>
        </div>
        <div className="story-card">
          <div className="story-num">3</div>
          <h3>Ce que la voiture en fait</h3>
          <p>Avec le corps entier en 3D, la voiture peut adapter l'airbag à la position et à la morphologie de
            l'occupant, repérer une posture dangereuse, et vérifier que les mains sont sur le volant.</p>
        </div>
      </section>

      <section className="uses">
        <h2>Trois situations où cela change tout</h2>
        <div className="use-grid">
          <div className="use"><Icon.airbag width="28" height="28" /><b>Un airbag adapté</b>
            <span>Un conducteur penché sur le volant ou de petite taille n'a pas besoin du même déploiement qu'un adulte bien assis.</span></div>
          <div className="use"><Icon.posture width="28" height="28" /><b>Une posture surveillée</b>
            <span>Affaissé, trop incliné, tourné vers l'arrière : la voiture peut alerter avant qu'il soit trop tard.</span></div>
          <div className="use"><Icon.wheel width="28" height="28" /><b>Les mains sur le volant</b>
            <span>Même quand la caméra voit mal les mains, le corps reconstruit indique où elles se trouvent.</span></div>
        </div>
      </section>
    </div>
  );
}
