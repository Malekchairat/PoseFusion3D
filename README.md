# PoseFusion 3D

**Voir le corps entier à partir d'une partie.** PoseFusion 3D reconstruit en 3D le corps complet
d'une personne (sa forme et sa posture) à partir de ce qu'un seul capteur en voit, même quand une
partie du corps est cachée. Le cas d'usage choisi est l'habitacle automobile : une voiture qui
comprend qui est assis au volant, et comment.

![La plateforme : l'habitacle intelligent](docs/report/fig/app_cabin.jpg)

---

## Pourquoi ?

Aujourd'hui, une voiture sait seulement qu'il y a quelqu'un sur le siège. Elle ne sait pas si la
personne est petite ou grande, penchée sur le volant ou en train de regarder son téléphone. Pourtant,
l'airbag et les alertes de sécurité gagneraient à s'adapter à l'occupant.

La difficulté : une caméra placée dans l'habitacle ne voit jamais le corps en entier. Le volant, les
bras ou un sac en cachent une partie, et les mesures sont bruitées. PoseFusion 3D complète ce qui
manque grâce à un modèle 3D du corps humain.

## Comment ça marche, en 4 étapes

```mermaid
flowchart LR
    A["📷 Capteur<br/>image couleur + profondeur"] --> B["🧹 Nettoyage<br/>nuage de points"]
    B --> C["🧍 Ajustement<br/>du modèle 3D du corps"]
    C --> D["🚗 Décisions<br/>airbag, posture, mains"]
```

1. **Le capteur observe.** Une caméra RGB-D donne deux informations : une image couleur, où l'on
   repère les articulations (épaules, coudes, genoux…), et une image de profondeur, qui donne la
   distance de chaque point visible.
2. **On nettoie.** La profondeur devient un nuage de points 3D. On retire les points aberrants.
3. **On ajuste un corps 3D.** On part d'un modèle de corps humain (SMPL) et on le déforme (taille,
   corpulence, position des membres) jusqu'à ce qu'il colle aux mesures. Les parties cachées sont
   complétées de façon plausible.
4. **On en tire des informations utiles.** Sur le corps reconstruit, on mesure la distance de la
   tête au volant (pour l'airbag), la posture, la position des mains, la taille et le poids estimés.

L'idée centrale est la **fusion** : la couleur seule se trompe sur les distances, et la profondeur
seule a du mal avec les membres mal vus. Ensemble, elles donnent le meilleur résultat.

## La plateforme web

Une interface pensée pour être comprise sans connaissances techniques.

- **L'habitacle.** Un conducteur filmé par une caméra de tableau de bord. On agit directement sur
  la scène 3D : pencher le conducteur, lui faire lâcher le volant, avancer le siège, déplacer la
  caméra, poser un objet sur ses genoux, passer en conduite de nuit… À chaque changement, la voiture
  explique ce qu'elle a compris (airbag, posture, mains, morphologie), et on vérifie le résultat
  par rapport à la vraie personne.
- **Pourquoi deux capteurs ?** La même scène vue par la couleur seule, la profondeur seule et la
  fusion, avec la décision de chacune.
- **Mode expert.** L'outil complet : réglage de la personne et du capteur, reconstruction pas à
  pas, comparaison de 6 méthodes, import d'un vrai scan 3D.

| Accueil | Pourquoi deux capteurs ? |
|---|---|
| ![Accueil](docs/report/fig/app_home.jpg) | ![Comparaison des capteurs](docs/report/fig/app_fusion.jpg) |

> Les données sont simulées : on connaît donc la vraie personne, ce qui permet de vérifier chaque
> résultat. Les seuils de l'airbag (32 et 22 cm) sont des valeurs de démonstration.

## Lancer le projet

```powershell
pip install -r requirements.txt
python app/server.py          # ouvre http://localhost:8000
```

**Modèle SMPL.** Il n'est pas redistribuable, il faut le télécharger soi-même :

1. Créer un compte gratuit sur <https://smpl.is.tue.mpg.de> et accepter la licence.
2. Télécharger **SMPL for Python** (version 1.1.0).
3. Copier `basicmodel_neutral_lbs_10_207_0_v1.1.0.pkl` dans `models/` et le renommer `SMPL_NEUTRAL.pkl`.

L'interface est fournie déjà compilée (`frontend/dist`). Node.js n'est utile que pour la modifier
(`cd frontend && npm install && npm run build`).

En ligne de commande :

```powershell
python run_demo.py --pose seated --occlusion 0.25 --open   # une reconstruction, rapport HTML 3D
python run_experiments.py --quick                          # expériences et comparaison des méthodes
```

---

## Un peu plus technique

**Capteur simulé (OpenCV).** Un corps SMPL de référence (forme et posture connues) est vu par une
caméra sténopé. On produit une image de profondeur (z-buffer) avec des obstacles, du bruit et des
pixels aberrants, puis les points clés 2D des articulations, avec du bruit et des points manquants,
comme les donnerait un détecteur de pose.

**Ajustement (PyTorch).** On cherche la forme β, la pose θ et la position du corps qui minimisent
une énergie à trois familles de termes :

- **profondeur** : le nuage de points doit être proche de la surface du modèle, dans les deux sens ;
- **couleur** : les articulations 3D, projetées dans l'image, doivent tomber sur les points clés 2D ;
- **plausibilité** : la pose et la forme restent réalistes (priors, limites articulaires).

Chaque terme passe par une fonction robuste (Geman-McClure) : les points aberrants et les zones
cachées ne tirent plus le modèle n'importe où. L'optimisation se fait en 3 étapes : alignement
global, puis pose et forme, puis raffinement.

<details>
<summary>L'énergie complète</summary>

```
E = w_d  · moy_i ρ(d(p_i, M))                 profondeur : nuage → modèle
  + w_m  · moy_v ρ(d(v, P))  [v visible]       profondeur : modèle → nuage
  + w_2d · moy_j ρ(||π(J_j) − x_j||²)          couleur : reprojection des articulations
  + w_p  · ||θ − θ₀||²                         prior de pose
  + w_a  · Σ relu(−s_k θ_k)²                   limites articulaires (genoux, coudes)
  + w_b  · ||β||²                              prior de forme
```

ρ : Geman-McClure. Correspondances recalculées à chaque itération (KD-tree). θ₀ vaut 0 par défaut,
ou la posture assise dans l'habitacle. L'initialisation teste deux hypothèses (debout / assis) et
garde la meilleure.
</details>

## Résultats

144 reconstructions : 3 sujets, 8 conditions d'occultation (0 à 45 %) et de bruit (0 à 40 mm),
6 méthodes. Erreur moyenne sur les articulations (MPJPE, en mm, plus bas = mieux) :

| méthode | ce qu'elle utilise | MPJPE |
|---|---|---|
| ICP rigide (Open3D) | recalage d'un corps moyen, sans déformation | 55,8 |
| L2 | profondeur, sans robustesse ni priors | 41,7 |
| robust | profondeur + Geman-McClure | 26,2 |
| depth | profondeur + Geman-McClure + priors | 28,5 |
| rgb2d | points clés 2D seuls | 171,0 |
| **fusion** | **profondeur + 2D + priors** | **24,6** |

- Déformer le corps est indispensable : l'ICP rigide plafonne à environ 56 mm.
- La fonction robuste résiste à l'occultation : à 45 % de corps caché, l'erreur passe de 140 mm à 61 mm.
- La couleur seule ne suffit pas en 3D, mais ajoutée à la profondeur, elle améliore le résultat
  (−14 % par rapport à la profondeur seule).

![Robustesse à l'occultation](docs/figures/robustness_occlusion.png)

<details>
<summary>Tableau complet et remarques</summary>

| variante | MPJPE | PA-MPJPE | V2V | nuage → maillage | temps (médiane) |
|---|---|---|---|---|---|
| icp | 55,8 ± 7,6 | 41,9 ± 4,5 | 61,6 ± 6,3 | 20,0 | < 0,1 s |
| L2 | 41,7 ± 43,0 | 33,0 ± 33,6 | 52,2 ± 51,3 | 12,7 | 9,2 s |
| robust | 26,2 ± 18,3 | 26,1 ± 23,3 | 37,0 ± 25,8 | 12,1 | 9,0 s |
| depth | 28,5 ± 12,7 | 20,3 ± 10,5 | 28,1 ± 11,5 | 12,5 | 9,1 s |
| rgb2d | 171,0 ± 87,5 | 95,3 ± 36,7 | 261,9 ± 121,3 | 47,4 | 3,7 s |
| fusion | 24,6 ± 11,1 | 18,2 ± 10,0 | 24,6 ± 11,5 | 12,6 | 9,4 s |

- Les priors stabilisent (écarts-types plus faibles), mais biaisent légèrement le résultat sans occultation.
- À 45 % d'occultation, l'apport de la couleur disparaît : les points clés cachés manquent aussi.
- Seulement 3 sujets par condition : les tendances sont nettes, mais les petites différences ne
  sont pas significatives.

![Robustesse au bruit](docs/figures/robustness_noise.png)
</details>

<details>
<summary>Structure du code</summary>

```
posefusion/          le cœur de la méthode
  body_model.py        chargement de SMPL (sans chumpy)
  synth.py             sujets de référence (forme, posture debout / assise)
  sensors.py           caméra RGB-D simulée : profondeur, obstacles, bruit, points clés 2D
  pointcloud.py        Open3D : nettoyage du nuage, ICP
  fitting.py           énergie, priors, optimisation en 3 étapes
  metrics.py           MPJPE, PA-MPJPE, V2V, nuage → maillage
  viz.py               rapport HTML interactif
app/
  server.py            API FastAPI et service de l'interface
  engine.py            mode expert : scènes, scans importés, comparaison des méthodes
  cockpit.py           scénario habitacle : volant, objets, décisions (airbag, posture, mains)
frontend/            interface React + Three.js (src/) et version compilée (dist/)
run_demo.py          une reconstruction en ligne de commande
run_experiments.py   expériences et comparaison des méthodes
docs/report/         rapport du projet (PDF)
```
</details>

## Limites et pistes

- **Données simulées** : la prochaine étape est de valider sur de vraies acquisitions RGB-D ou
  LiDAR en habitacle.
- Les points clés 2D sont simulés : un vrai détecteur de pose fait d'autres erreurs.
- Prior de pose simple : un prior appris (GMM, VPoser) aiderait pour les poses rares.
- Pas encore de contrainte de contact avec le siège, ni entre les membres.
