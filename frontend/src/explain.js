// Plain-language explanations shown in tooltips and step cards.

export const METRICS = {
  MPJPE_mm: {
    label: "MPJPE", unit: "mm",
    text: "Erreur moyenne de position des 24 articulations, après avoir superposé les bassins. Mesure si le squelette est au bon endroit.",
  },
  PA_MPJPE_mm: {
    label: "PA-MPJPE", unit: "mm",
    text: "Même erreur, mais après un alignement de Procrustes (rotation + échelle optimales). Isole l'erreur de posture, sans l'erreur d'orientation globale.",
  },
  V2V_mm: {
    label: "Vertex-to-vertex", unit: "mm",
    text: "Distance moyenne entre les 6 890 sommets du corps estimé et du vrai corps. Mesure à la fois la posture et la morphologie.",
  },
  scan_to_mesh_mm: {
    label: "Nuage → maillage", unit: "mm",
    text: "Distance moyenne des points mesurés au corps estimé. Ne nécessite pas de vérité terrain : c'est la seule mesure disponible sur des données réelles.",
  },
  time_s: { label: "Temps", unit: "s", text: "Durée de la reconstruction (deux hypothèses de posture + 310 itérations d'optimisation) sur CPU." },
};

export const TERMS = {
  data: { label: "Nuage → modèle", color: "#f5a524", text: "Chaque point mesuré doit être proche de la surface du corps (fonction robuste Geman-McClure : un point aberrant ne peut pas tirer le modèle indéfiniment)." },
  model: { label: "Modèle → nuage", color: "#22d3ee", text: "Les zones du corps tournées vers le capteur doivent être couvertes par des points (empêche le corps de déborder dans le vide)." },
  kp2d: { label: "Points clés 2D (RGB)", color: "#c084fc", text: "Les articulations 3D projetées dans l'image doivent tomber sur les articulations détectées par la caméra couleur." },
  pose: { label: "Prior de pose", color: "#34d399", text: "Pénalise les postures extrêmes : garde une pose plausible quand les données manquent." },
  shape: { label: "Prior de forme", color: "#60a5fa", text: "Garde une morphologie plausible (les coefficients β suivent une loi normale)." },
  angle: { label: "Limites articulaires", color: "#f87171", text: "Un genou ou un coude ne plie pas à l'envers." },
};

export const STAGES = [
  { name: "1 · Rigide", text: "Seuls la position et l'orientation globales bougent : on place le corps." },
  { name: "2 · Pose + forme", text: "Posture et morphologie sont libérées, avec des priors forts." },
  { name: "3 · Raffinement", text: "Priors relâchés : le corps colle finement aux données." },
];

export const POSES = { seated: "Assis (conducteur)", standing: "Debout" };
