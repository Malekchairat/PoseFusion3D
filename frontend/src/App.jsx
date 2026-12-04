import { useEffect, useState } from "react";
import { api } from "./api.js";
import { SimulatorView, CompareView, UploadView } from "./components/Views.jsx";
import MethodView from "./components/MethodView.jsx";
import CabinView, { DEFAULT_PARAMS } from "./cabin/CabinView.jsx";
import Landing from "./cabin/Landing.jsx";
import FusionView from "./cabin/FusionView.jsx";
import Tour from "./cabin/Tour.jsx";
import { Icon } from "./cabin/Icons.jsx";

const PAGES = [["home", "Accueil"], ["cabin", "L'habitacle"], ["fusion", "Pourquoi deux capteurs ?"], ["expert", "Mode expert"]];
const EXPERT_TABS = [["sim", "Simulateur"], ["compare", "Comparer les méthodes"], ["upload", "Importer un scan"], ["method", "La méthode"]];

function ExpertView({ faces }) {
  const [tab, setTab] = useState("sim");
  return (
    <div className="expert">
      <div className="expert-bar">
        <div>
          <b>Mode expert</b>
          <span>Les coulisses techniques : métriques, termes d'énergie, comparaison des six variantes, import de vrais scans.</span>
        </div>
        <nav>
          {EXPERT_TABS.map(([k, l]) => (
            <button key={k} className={tab === k ? "active" : ""} onClick={() => setTab(k)}>{l}</button>
          ))}
        </nav>
      </div>
      <div hidden={tab !== "sim"}><SimulatorView faces={faces} /></div>
      <div hidden={tab !== "compare"}><CompareView faces={faces} /></div>
      <div hidden={tab !== "upload"}><UploadView faces={faces} /></div>
      {tab === "method" && <MethodView />}
    </div>
  );
}

export default function App() {
  const [page, setPage] = useState("home");
  const [faces, setFaces] = useState(null);
  const [layout, setLayout] = useState(null);
  const [params, setParams] = useState(DEFAULT_PARAMS);
  const [heroPreview, setHeroPreview] = useState(null);
  const [tour, setTour] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    Promise.all([api.faces(), api.cockpitLayout()])
      .then(([f, l]) => { setFaces(f); setLayout(l); return api.cockpitPreview(DEFAULT_PARAMS); })
      .then(setHeroPreview)
      .catch(() => setError("Le serveur Python ne répond pas. Lancez : python app/server.py"));
  }, []);

  const go = (p) => {
    setPage(p);
    window.scrollTo(0, 0);
    if (p === "cabin" && !localStorage.getItem("pf-tour")) {
      localStorage.setItem("pf-tour", "1");
      setTimeout(() => setTour(true), 900);
    }
  };

  const ready = faces && layout;
  return (
    <div className={`app page-${page}`}>
      <header className="topbar cabin-top">
        <button className="brand" onClick={() => go("home")}>
          <svg viewBox="0 0 32 32" width="30" height="30">
            <circle cx="16" cy="16" r="14" fill="none" stroke="#22d3ee" strokeWidth="1.6" opacity=".5" />
            <circle cx="16" cy="9.5" r="3.4" fill="#fbbf24" />
            <path d="M10.5 26l2.4-9.5-3-3.5h12.2l-3 3.5 2.4 9.5" fill="none" stroke="#22d3ee" strokeWidth="2.4" strokeLinejoin="round" />
          </svg>
          <div><b>PoseFusion <em>3D</em></b><span>L'habitacle qui comprend son occupant</span></div>
        </button>
        <nav>
          {PAGES.map(([k, l]) => (
            <button key={k} className={`${page === k ? "active" : ""} nav-${k}`} onClick={() => go(k)}>{l}</button>
          ))}
        </nav>
        <button className="help-btn" title="Visite guidée" onClick={() => { go("cabin"); setTimeout(() => setTour(true), 300); }}>
          <Icon.help width="18" height="18" /> Visite guidée
        </button>
      </header>
      {error && <div className="error global">{error}</div>}
      {ready && (
        <>
          {page === "home" && <Landing faces={faces} layout={layout} preview={heroPreview} go={go} />}
          {page === "cabin" && <CabinView faces={faces} layout={layout} params={params} setParams={setParams} />}
          {page === "fusion" && <FusionView faces={faces} layout={layout} params={params} />}
          {page === "expert" && <ExpertView faces={faces} />}
        </>
      )}
      {!ready && !error && <div className="boot"><div className="pulse-ring" />Démarrage de l'habitacle…</div>}
      <Tour open={tour && page === "cabin"} onClose={() => setTour(false)} />
    </div>
  );
}
