# PoseFusion 3D

Estimation robuste de la forme et de la pose du corps humain par **fusion multimodale
profondeur + RGB** autour du modèle paramétrique **SMPL**, à partir d'observations partielles
(vue unique, occultations, bruit capteur, pixels aberrants), dans un contexte proche d'un
occupant en habitacle automobile.

## Principe

1. **Capteur RGB-D simulé (OpenCV)** : un corps SMPL vérité terrain (forme β aléatoire,
   posture debout ou assise « conducteur ») est observé par une caméra sténopé
   (`cv2.projectPoints`) :
   - **profondeur** : image de profondeur par z-buffer, occultant de type volant ou tableau
     de bord (bande dessinée avec `cv2.rectangle`), bruit de profondeur, pixels aberrants,
     puis rétroprojection en **nuage de points partiel** comme le ferait un capteur ToF/LiDAR ;
   - **RGB** : **points clés 2D** des articulations, comme en sortirait un détecteur de pose
     2D (type OpenPose) : bruit en pixels, articulations manquantes ou occultées.
2. **Nettoyage du nuage (Open3D)** : retrait statistique des points aberrants.
3. **Recalage maillage ↔ observations** : on optimise (β, orientation globale, pose θ,
   translation) avec PyTorch (différentiation automatique) en minimisant :

   ```
   E = w_d  · moy_i ρ(d(p_i, M))                 profondeur : nuage → modèle
     + w_m  · moy_v ρ(d(v, P))  [v visible]       profondeur : modèle → nuage (sommets face au capteur)
     + w_2d · moy_j ρ(||π(J_j) − x_j||²)          RGB : reprojection des articulations 3D
     + w_p  · ||θ||²                              régularisation de la pose
     + w_a  · Σ relu(−s_k θ_k)²                   limites articulaires (genoux, coudes)
     + w_b  · ||β||²                              régularisation de la forme
   ```

   ρ est la fonction robuste de **Geman-McClure**, qui limite l'influence des points
   aberrants et des zones sans correspondance (occultations). Les correspondances 3D sont
   recalculées à chaque itération (KD-tree, de type ICP). Le terme de profondeur contraint la
   **surface** là où elle est vue ; le terme 2D contraint les **articulations**, y compris
   pour des membres dont la surface est mal échantillonnée.
4. **Optimisation en 3 étapes** : alignement rigide → pose + forme (priors forts) →
   raffinement (priors relâchés). L'initialisation teste deux hypothèses de posture
   (debout / assis) et garde celle qui explique le mieux les observations.
5. **Évaluation** : MPJPE, PA-MPJPE (après alignement de Procrustes), erreur
   sommet-à-sommet (V2V), distance nuage → maillage, temps et nombre d'itérations.
   Étude d'ablation sur six variantes :

   | variante | description |
   |---|---|
   | `icp` | ICP rigide point-à-plan (Open3D) du corps moyen : référence |
   | `L2` | profondeur seule, moindres carrés, sans priors |
   | `robust` | profondeur seule, Geman-McClure, sans priors |
   | `depth` | profondeur seule, Geman-McClure + priors |
   | `rgb2d` | points clés 2D seuls + priors (type SMPLify, sans profondeur) |
   | `fusion` | profondeur + points clés 2D + priors (méthode proposée) |

## Installation

Aucun logiciel 3D n'est nécessaire : les résultats s'ouvrent dans un navigateur web
(visualiseur interactif Plotly). Une fenêtre 3D Open3D est aussi disponible (`--view`), et
les maillages sont exportés en `.obj` / `.ply` (MeshLab, Blender…).

```powershell
pip install -r requirements.txt
```

### Modèle SMPL

Le modèle SMPL n'est pas redistribuable ; il faut le télécharger soi-même :

1. Créer un compte gratuit sur <https://smpl.is.tue.mpg.de> et accepter la licence.
2. Télécharger **SMPL for Python** (version 1.1.0).
3. Copier `basicmodel_neutral_lbs_10_207_0_v1.1.0.pkl` dans `models/` et le renommer
   `SMPL_NEUTRAL.pkl`.

Le paquet `chumpy` n'est pas nécessaire : le fichier `.pkl` est lu directement
(`posefusion/body_model.py`). Un corps « bâtons » de test (`tools/make_mock_smpl.py`)
permet de vérifier l'installation sans SMPL (résultats sans valeur).

## La plateforme : l'habitacle intelligent (interface web)

```powershell
python app/server.py          # ouvre http://localhost:8000 dans le navigateur
```

La plateforme présente PoseFusion 3D comme une solution à un problème précis : **une voiture
qui ne connaît pas son occupant**. Elle est pensée pour être comprise sans connaissances
techniques.

- **Accueil** : le problème, la solution, ce que la voiture en fait.
- **L'habitacle** : un conducteur dans une voiture de nuit, filmé par une caméra de tableau de
  bord. On agit directement sur la scène 3D : attraper la tête pour pencher le conducteur, la main
  pour lâcher le volant, le siège pour l'avancer, la caméra pour la déplacer ; choisir un occupant
  (4 gabarits), une situation (penché, au téléphone, siège trop avancé…), poser un objet (veste,
  sac, carton, téléphone) ou changer les conditions (nuit, soleil rasant). À chaque changement :
  la caméra observe → PoseFusion reconstruit le corps → l'écran de bord explique ce que la voiture
  a compris (airbag, posture, mains, morphologie, part du corps visible), avec une vérification
  par rapport à la vraie personne. Les seuils de décision de l'airbag sont des valeurs de
  démonstration.
- **Pourquoi deux capteurs ?** : la même scène reconstruite par la caméra couleur seule, la
  profondeur seule et la fusion, avec la décision de chacun.
- **Visite guidée** au premier passage.
- **Mode expert** : l'outil technique complet, décrit ci-dessous.

Le scénario habitacle (`app/cockpit.py`) réutilise le paquet `posefusion` tel quel : le capteur
simulé voit de vrais obstacles 3D (volant, objets) qui cachent le corps (`occluders` dans
`sensors.capture`), et l'ajustement utilise un prior de pose centré sur la posture assise
(`FitConfig(prior_posture="seated")`), avec un mode rapide de 140 itérations.

### Mode expert

- **Simulateur** : on règle la personne (stature, corpulence, posture) et le capteur
  (occultation, bruit, pixels aberrants, position), puis on reconstruit. Le résultat s'affiche
  dans une vue 3D interactive (Three.js) : corps estimé coloré par l'erreur, vrai corps, nuage,
  points retirés, squelettes, capteur et occultant. Une frise rejoue l'optimisation.
- **Explicabilité en 5 étapes** : capture (image de profondeur, points clés 2D), nettoyage,
  choix de l'hypothèse de posture, optimisation (contribution de chaque terme d'énergie au fil
  des itérations et des 3 étapes), évaluation (métriques expliquées, erreur par région du corps
  et par articulation, taille et poids estimés).
- **Comparer les méthodes** : les 6 variantes de l'ablation sur la même scène.
- **Importer un scan** : un vrai scan partiel (.ply, .pcd, .xyz, .obj, .stl ou image de
  profondeur .png) est préparé automatiquement (unités, orientation, retrait du sol et des murs
  par RANSAC, isolement de la personne par DBSCAN), puis le corps complet est reconstruit et
  exportable en .obj. Sans image couleur, l'ajustement utilise la profondeur seule.

Architecture : backend **FastAPI** (`app/server.py`, `app/engine.py`) qui réutilise le
paquet `posefusion` ; frontend **React + Three.js (react-three-fiber) + Recharts**
(`frontend/`). La version compilée (`frontend/dist`) est fournie : Node.js n'est nécessaire
que pour modifier l'interface (`cd frontend && npm install && npm run build`).

## Utilisation en ligne de commande

```powershell
python run_demo.py --pose seated --occlusion 0.25 --noise 0.01 --open
python run_demo.py --view        # + fenêtre 3D Open3D
python run_demo.py --no-2d       # profondeur seule
```

Produit dans `outputs/demo/` : `report.html` (visualiseur 3D, image de profondeur,
points clés 2D, courbes d'énergie, erreur par articulation), `fitted.obj`,
`ground_truth.obj`, `scan.ply`, `metrics.json`.

```powershell
python run_experiments.py            # 3 sujets par condition (~1 h sur CPU)
python run_experiments.py --quick    # vérification rapide
```

Produit dans `outputs/experiments/` : `results.csv`, `summary.csv`, `summary.md`,
`robustness_occlusion.png`, `robustness_noise.png`.

## Structure

```
posefusion/
  body_model.py   chargement SMPL (.pkl sans chumpy) et couche smplx
  synth.py        sujets vérité terrain : forme et posture (debout / assis)
  sensors.py      caméra RGB-D simulée (OpenCV) : profondeur, occultant, bruit, points clés 2D
  pointcloud.py   Open3D : nettoyage du nuage, ICP point-à-plan, fenêtre 3D
  fitting.py      énergie multimodale, priors, optimisation en 3 étapes
  metrics.py      MPJPE, PA-MPJPE, V2V, nuage → maillage
  viz.py          rapport HTML interactif (Plotly)
app/
  server.py       API FastAPI + service de l'interface
  engine.py       exécution d'une scène / d'un scan importé, données pour l'explicabilité
frontend/         interface React + Three.js (src/) et version compilée (dist/)
run_demo.py       démonstration sur un sujet
run_experiments.py  expériences et ablation
tools/make_mock_smpl.py  corps de test
```

## Résultats

Protocole : 3 sujets (debout / assis, formes aléatoires), 8 conditions (occultation de 0 à
45 % avec un bruit de 10 mm ; bruit de 0 à 40 mm avec 15 % d'occultation), 3 % de pixels
aberrants, 6 variantes, soit 144 ajustements. Données synthétiques, CPU.

Moyennes sur toutes les conditions (mm, ± écart-type) :

| variante | MPJPE | PA-MPJPE | V2V | nuage → maillage | temps (médiane) |
|---|---|---|---|---|---|
| `icp` (Open3D, rigide) | 55,8 ± 7,6 | 41,9 ± 4,5 | 61,6 ± 6,3 | 20,0 | < 0,1 s |
| `L2` | 41,7 ± 43,0 | 33,0 ± 33,6 | 52,2 ± 51,3 | 12,7 | 9,2 s |
| `robust` | 26,2 ± 18,3 | 26,1 ± 23,3 | 37,0 ± 25,8 | 12,1 | 9,0 s |
| `depth` | 28,5 ± 12,7 | 20,3 ± 10,5 | 28,1 ± 11,5 | 12,5 | 9,1 s |
| `rgb2d` | 171,0 ± 87,5 | 95,3 ± 36,7 | 261,9 ± 121,3 | 47,4 | 3,7 s |
| **`fusion`** | **24,6 ± 11,1** | **18,2 ± 10,0** | **24,6 ± 11,5** | 12,6 | 9,4 s |

![Robustesse à l'occultation](docs/figures/robustness_occlusion.png)
![Robustesse au bruit](docs/figures/robustness_noise.png)

Observations :
- **L'ajustement non rigide est indispensable** : l'ICP rigide plafonne à environ 56 mm
  quelle que soit la condition, puisqu'il ne peut adapter ni la pose ni la forme.
- **Geman-McClure rend l'ajustement robuste à l'occultation** : à 45 % d'occultation, la
  MPJPE passe de 140 mm (L2) à 61 mm (robuste).
- **Les priors stabilisent** : écarts-types nettement plus faibles. À 45 % d'occultation,
  la MPJPE passe de 61 mm (sans priors) à 43 mm (avec). En contrepartie, sans occultation,
  ils biaisent légèrement le résultat (MPJPE de 18 mm contre 12 mm sans priors).
- **Le RGB 2D seul ne suffit pas en 3D** (171 mm) : la profondeur est ambiguë en
  monoculaire. **Combiné à la profondeur, il améliore toutes les métriques** (MPJPE −14 %,
  V2V −12 % par rapport à `depth`), surtout à occultation faible ou moyenne. À 45 %
  d'occultation, le gain disparaît, car les points clés cachés par l'occultant sont aussi
  manquants.
- Limites de l'étude : seulement 3 sujets par condition et des écarts-types élevés. Les
  tendances sont nettes, mais les petites différences (par exemple `fusion` contre `depth`
  à 45 %) ne sont pas significatives.

*Note : le temps moyen de `robust` dans `summary.md` est faussé par un seul essai
interrompu (mise en veille du PC). La médiane est donnée ici.*

## Limites et pistes

- Données synthétiques : la prochaine étape est la validation sur de vraies acquisitions
  RGB-D / LiDAR en habitacle.
- Points clés 2D simulés à partir des articulations SMPL : un vrai détecteur a un autre
  squelette et des erreurs corrélées.
- Prior de pose simple (L2) : un prior appris (GMM, VPoser) améliorerait les poses rares.
- Pas de terme d'interpénétration avec le siège ni entre membres.
- Distances calculées aux sommets du maillage (et non à la surface) : précision limitée à
  la résolution de SMPL (~1-2 cm).
