# SmartMirror AR

Application Web d'essayage virtuel de hauts : suivi corporel (MoveNet, TensorFlow.js sur WebGPU), vision par ordinateur (OpenCV.js) et rendu WebGPU (Three.js).
Projet académique — Sup'Com, 2026/2027. Équipe : Salma Ibn Cheikh, Tasnim Selmi, Eya Kchaoui. Encadrant : Mohamed Bacha Kaniche.

## Faire marcher le projet

**Prérequis** : [Node.js](https://nodejs.org/) 26.13.1 (version utilisée par la CI et Netlify), un navigateur compatible WebGPU (Chrome ou Edge récents) et une webcam.

```bash
npm install        # une seule fois
npm run dev        # puis ouvrir http://localhost:5173
```

| Commande | Rôle |
|---|---|
| `npm run dev` | serveur de développement, rechargement automatique (http://localhost:5173) |
| `npm test` | tests automatiques (Node, `src/scripts/tests/`) |
| `npm run build` | construit le site final dans `dist/` (fichiers statiques) |
| `npm run preview` | sert `dist/` (http://localhost:4173), pour tester la version construite et le mode hors ligne |
| `npm run dev:https` | même chose que `dev`, en HTTPS, pour ouvrir l'application depuis un autre appareil |

`localhost` est un contexte sécurisé : la caméra fonctionne sans HTTPS. Depuis un **autre appareil** du même réseau
(téléphone, autre PC), il faut `npm run dev:https` puis ouvrir `https://<IP du PC>:5173` (accepter l'avertissement
de certificat). OpenCV.js et MoveNet sont fournis dans le dépôt : aucun téléchargement supplémentaire n'est nécessaire.

### Utilisation

1. **Boutique** : http://localhost:5173/pages/home.html — choisir un article puis « Essayer en AR ».
2. **Miroir** (http://localhost:5173, ou `/#<id du vêtement>` depuis la boutique) : « Démarrer l'essayage », autoriser la caméra.
3. **Se placer** : reculer à environ 1,5–2 m, de face, épaules et hanches visibles. Des consignes s'affichent
   (« Reculez un peu », « Approchez-vous »…) ; une fois le cadrage bon, un compte à rebours 3-2-1 précède l'apparition du vêtement.
4. Panneau de droite : changer de vêtement, de couleur, ajuster taille et position ; **Mode diagnostic** pour voir
   le squelette détecté, les fréquences d'images et la calibration du vêtement.

## Parcourir le projet

```
smartmirror-ar/
├─ .github/workflows/ci-cd.yml    intégration continue : tests, build, déploiement Netlify
├─ docs/                          cahier des charges, planning, formalisation du pipeline de vision
├─ tools/                         préparation des photos (Python) ; sécurité du build : en-têtes HTTP, OpenCV.js sans eval
├─ src/                           LE SITE (racine servie par Vite)
│  ├─ index.html                  le miroir d'essayage
│  ├─ styles/                     styles.css (miroir), fonts.css (polices du site)
│  ├─ sw.mjs                      Service Worker (fonctionnement hors ligne, PWA)
│  ├─ manifest.webmanifest        manifeste PWA (nom, icônes)
│  ├─ pages/                      boutique : home, info, cart, checkout, merci
│  │  └─ tests/                   pages de mise au point (pose-test, skin-test, skeleton-editor)
│  ├─ scripts/                    tout le JavaScript (.mjs)
│  │  ├─ main.mjs                 chef d'orchestre : chargement, boucle image par image, startTryOn / stopTryOn
│  │  ├─ state.mjs, contracts.mjs états de l'application ; formats de données échangés entre modules
│  │  ├─ vision/                  caméra, MoveNet, OpenCV.js : repères, suivi, filtres, homographie, manches, placement
│  │  ├─ render/                  Three.js / WebGPU : rendu, maillage du vêtement (ombrage de volume 2.5D), textures
│  │  ├─ xr/                      WebXR Device API : session (webgpu requis), XRGPUBinding, image ancrée au mur (hit-test, ancres, plans, shader WGSL) ; appareil émulé (`?xr=emulateur`)
│  │  ├─ pages/                   scripts des pages de la boutique (la CSP interdit le code dans le HTML)
│  │  ├─ ui/, metrics/            interface, diagnostic, PWA ; mesures de stabilité
│  │  ├─ pages-tests/             scripts des pages de src/pages/tests/
│  │  └─ tests/                   tests automatiques (npm test)
│  └─ assets/
│     ├─ icons/                   icônes de l'application
│     ├─ fonts/                   DM Sans et Playfair Display, servies en local (licence OFL)
│     ├─ garments/                vêtements : catalog.json, PNG détourés, vitonhd/, sources/ (originaux, non publiés)
│     └─ lib/                     OpenCV.js et MoveNet (modèle), servis en local pour le hors ligne
├─ netlify.toml                   configuration Netlify (redirections, en-têtes de sécurité dont la CSP)
├─ vite.config.mjs                configuration de Vite (racine src/, pages, fichiers servis tels quels)
└─ package.json                   dépendances et commandes npm
```

**Par où commencer la lecture** : [`src/scripts/main.mjs`](src/scripts/main.mjs), fonction `loop()`. Elle suit le
trajet d'une image de la caméra jusqu'à l'écran et appelle les modules dans l'ordre ci-dessous.
La formalisation mathématique (repères, filtres, homographie, skinning) est dans [`docs/vision_pipeline.md`](docs/vision_pipeline.md).

## Pipeline

```
Caméra ─► MoveNet (repères) ─► OpenCV.js (flux optique, filtres, homographie) ─► Three.js / WebGPU (rendu) ─► écran
                                                       ▲                                      ▲
                                   Interface : catalogue, couleurs, réglages, états     WebXR Device API
                                                                                        (tilt mobile, session inline)
```

MoveNet **détecte** les repères, OpenCV.js **calcule et suit**, Three.js/WebGPU **rend**, WebXR **compense l'inclinaison du device**.

| Étape | Module (`src/scripts/`) | Rôle |
|---|---|---|
| Repères | `vision/pose.mjs`, `vision/tracker.mjs` | MoveNet (~15 /s) ; flux optique OpenCV entre deux détections |
| Coordonnées | `vision/coords.mjs` | vidéo brute → pixels de l'écran (recadrage, miroir) |
| Lissage | `vision/filters.mjs` | Kalman / moyenne exponentielle |
| Placement | `vision/geometry.mjs` | 4 coins sur le buste → homographie OpenCV |
| Manches | `vision/skinning.mjs` | skinning 2D : les manches suivent les bras |
| Affichage | `vision/placement.mjs` | « Placez-vous », compte à rebours, masquage si trop près |
| Rendu | `render/` | maillage texturé WebGPU par-dessus la vidéo |
| WebXR | `xr/` | session immersive : webcam et vêtement dessinés en WGSL dans la couche XR, image ancrée au mur |

## Organisation de l'équipe

| Dossier / fichier | Propriétaire |
|---|---|
| `src/scripts/contracts.mjs` | les trois |
| `src/scripts/vision/`, `src/pages/tests/`, `src/scripts/pages-tests/`, `tools/` | Salma |
| `src/scripts/render/`, `src/pages/` (boutique), images de `src/assets/garments/` | Tasnim |
| `src/scripts/main.mjs`, `state.mjs`, `ui/`, `metrics/`, `src/index.html`, `src/styles/styles.css`, `src/sw.mjs` | Eya |
| `docs/` | les trois |

Planning détaillé : [`docs/PLANNING.md`](docs/PLANNING.md). Règles de contribution : [`CONTRIBUTING.md`](CONTRIBUTING.md).

## Hébergement

Le site est déployé sur **Netlify** via GitHub Actions ([`.github/workflows/ci-cd.yml`](.github/workflows/ci-cd.yml)) :

- Chaque push sur `main` déclenche : `npm test` → `npm run build` → déploiement de `dist/` sur Netlify
- Chaque push sur une branche de feature déclenche uniquement les tests et le build (pas de déploiement)
- Deux secrets GitHub requis : `NETLIFY_AUTH_TOKEN` et `NETLIFY_SITE_ID` (Settings → Secrets and variables → Actions)

## Versions fixées

| Dépendance | Version |
|---|---|
| three | 0.187.0 |
| @tensorflow/tfjs-core, tfjs-converter, tfjs-backend-webgpu | 4.22.0 |
| iwer (développement : appareil WebXR émulé) | 2.10.0 |
| OpenCV.js | 4.13.0 (copie locale `src/assets/lib/opencv.js`) |
| vite | 8.4.6 |
| Node.js (CI, Netlify) | 26.13.1 |
| Système de la CI | Ubuntu 26.04 LTS (`runs-on: ubuntu-26.04`) |

## Crédits

Une partie des vêtements du catalogue (`src/assets/garments/vitonhd/`) provient du jeu de données de recherche
**VITON-HD**, utilisé ici dans un cadre **académique et non commercial** (projet SUP'COM 2026/2027) :

> Seunghwan Choi, Sunghyun Park, Minsoo Lee, Jaegul Choo. *VITON-HD: High-Resolution Virtual Try-On via
> Misalignment-Aware Normalization.* IEEE/CVF Conference on Computer Vision and Pattern Recognition (CVPR), 2021.

- Dépôt officiel : https://github.com/shadow2496/VITON-HD — licence [CC BY-NC 4.0](https://creativecommons.org/licenses/by-nc/4.0/).
- Copie utilisée pour le téléchargement : https://huggingface.co/datasets/TryOnVirtual/VITON-HD-TEST.
- Modifications : détourage par le masque fourni, recadrage, conversion PNG, contour retouché, vignettes
  (`tools/fetch_vitonhd.py`, `tools/prepare_garments.py`). L'identifiant d'origine de chaque image est
  indiqué dans le champ `source` de `catalog.json`.

Les autres ressources et leurs licences sont listées dans [`ATTRIBUTION.md`](ATTRIBUTION.md).
