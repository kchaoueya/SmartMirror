# Fichier d'Attribution et d'Origine des Ressources

**Projet :** SmartMirror AR — Essayage virtuel de hauts
**Équipe :** Salma Ibn Cheikh · Tasnim Selmi · Eya Kchaou
**Encadrant :** Mohamed Bacha Kaniche
**Version :** 1.0 — Évaluation SUP'COM 2026/2027

---

## 1. Modèles 3D, Textures et Assets Graphiques

*   **Asset :** `src/assets/garments/tshirt.png` — texture PNG transparente (t-shirt)
    *   **Source originale :** Image placeholder générée programmatiquement par le script `scripts/generate-placeholders.mjs` (commit `67579a3`). À remplacer par une vraie texture en S3/S5.
    *   **Auteur / Créateur :** Tasnim Selmi — SmartMirror AR, SUP'COM 2026/2027
    *   **Licence :** Propriété de l'équipe SmartMirror AR — usage académique exclusif
    *   **Modifications apportées :** PNG RGBA 512×512 généré entièrement en JavaScript (encodeur PNG minimal, canal alpha transparent, silhouette synthétique) ; aucune image tierce utilisée.

*   **Asset :** `src/assets/garments/chemise.png` — texture PNG transparente (chemise)
    *   **Source originale :** Image placeholder générée par `scripts/generate-placeholders.mjs` (même commit).
    *   **Auteur / Créateur :** Tasnim Selmi — SmartMirror AR, SUP'COM 2026/2027
    *   **Licence :** Propriété de l'équipe SmartMirror AR — usage académique exclusif
    *   **Modifications apportées :** Mêmes traitements que tshirt.png

*   **Asset :** `src/assets/garments/sweat.png` — texture PNG transparente (sweat)
    *   **Source originale :** Image placeholder générée par `scripts/generate-placeholders.mjs` (même commit).
    *   **Auteur / Créateur :** Tasnim Selmi — SmartMirror AR, SUP'COM 2026/2027
    *   **Licence :** Propriété de l'équipe SmartMirror AR — usage académique exclusif
    *   **Modifications apportées :** Mêmes traitements que tshirt.png. Remplacée ensuite par une photo réelle (commit `91b3126`) ; fond noir opaque détouré, trous du détourage bouchés et ancres mesurées par `tools/prepare-garment.mjs --taches`.

> `tshirt.png` et `chemise.png` ne sont plus utilisés par le catalogue (remplacés par les photos ci-dessous) : ils ont
> été **supprimés du dépôt** lors de la réorganisation, avec `scripts/generate-placeholders.mjs` et
> `tools/prepare-garment.mjs` (remplacé par `tools/prepare_garments.py`). Ces entrées sont gardées pour l'historique.

*   **Assets :** `src/assets/garments/tshirt-strass.png`, `tshirt-raye.png`, `pull-gris.png`, `pull-jaune.png` — photos de produits réels
    *   **Source originale :** Photos fournies par Eya Kchaou, originaux conservés dans `src/assets/garments/sources/*.jpg`. **À compléter : site d'origine et licence de chaque photo.**
    *   **Licence :** À compléter (usage académique uniquement tant que la licence n'est pas vérifiée)
    *   **Modifications apportées :** Conversion PNG RGBA (réduction à 1024 px, ou agrandissement bicubique ×3 pour les vignettes 200×300) ; fond blanc détouré, contour rogné et recoloré, ancres épaules / ourlet mesurées avec `tools/prepare-garment.mjs --fond=blanc` (ancres du pull jaune placées à la main).

*   **Assets :** `src/assets/garments/vitonhd/*.png` (+ `vitonhd/thumbs/`) — photos produit de hauts et masques de détourage
    *   **Source originale :** jeu de données **VITON-HD** (partie test, dossiers `cloth/` et `cloth-mask/`). Dépôt officiel : https://github.com/shadow2496/VITON-HD ; copie téléchargée : https://huggingface.co/datasets/TryOnVirtual/VITON-HD-TEST. Identifiant d'origine de chaque image : champ `source.id` de `catalog.json`.
    *   **Auteurs :** Seunghwan Choi, Sunghyun Park, Minsoo Lee, Jaegul Choo (KAIST) — *VITON-HD: High-Resolution Virtual Try-On via Misalignment-Aware Normalization*, CVPR 2021.
    *   **Licence :** Creative Commons BY-NC 4.0 (licence du dépôt officiel) : usage non commercial, citation de l'article et mention des modifications obligatoires.
    *   **Modifications apportées :** détourage par le masque fourni (seuil 127), plus grand morceau conservé et trous bouchés, recadrage sur le vêtement, conversion en PNG RGBA, contour rogné de 1 px et recoloré par inpainting (OpenCV), vignette 256 px, ancres épaules / ourlet et centres de manche mesurés par `tools/prepare_garments.py`.

> Les textures sont chargées et appliquées sur un maillage WebGPU via `src/scripts/render/textures.mjs` (loadGarmentTexture) et `src/scripts/render/garment-mesh.mjs` (setTexture).

---

## 2. Bibliothèques tierces et Modules externes (Pinnés)

*   **Bibliothèque :** Three.js (WebGPU renderer)
    *   **Version fixée :** 0.187.0
    *   **Gestionnaire de paquets :** `npm` — `package.json` : `"three": "0.187.0"`
    *   **Rôle dans le projet :** Moteur de rendu WebGPU ; création de la scène, de la caméra orthographique et du maillage déformable du vêtement (`src/scripts/render/renderer.mjs`, `src/scripts/render/garment-mesh.mjs`)

*   **Bibliothèque :** TensorFlow.js (moteur WebGPU) et modèle MoveNet
    *   **Version fixée :** 4.22.0 ; modèle MoveNet `singlepose-lightning` version 4 (Google, licence Apache 2.0)
    *   **Gestionnaire de paquets :** `npm` — `package.json` : `@tensorflow/tfjs-core`, `@tensorflow/tfjs-converter`, `@tensorflow/tfjs-backend-webgpu`
    *   **Source du modèle :** copie locale — `src/assets/lib/movenet/` (issue de `https://www.kaggle.com/models/google/movenet`)
    *   **Rôle dans le projet :** Détection de 17 repères corporels, calculée sur WebGPU ; 9 sont utilisés (épaules, hanches, coudes, poignets, nez) pour le placement du vêtement (`src/scripts/vision/pose.mjs`, `src/scripts/vision/movenet.mjs`)

*   **Bibliothèque :** IWER (Immersive Web Emulation Runtime, Meta)
    *   **Version fixée :** 2.10.0 (licence MIT)
    *   **Gestionnaire de paquets :** `npm` (devDependency) — `package.json` : `"iwer": "2.10.0"`
    *   **Rôle dans le projet :** Appareil WebXR émulé, chargé seulement avec `?xr=emulateur` (`src/scripts/xr/xr-emulator.mjs`)

*   **Bibliothèque :** OpenCV.js
    *   **Version fixée :** 4.13.0
    *   **Source :** Copie locale — `src/assets/lib/opencv.js` (issue de `https://docs.opencv.org/4.13.0/opencv.js`)
    *   **Rôle dans le projet :** Calcul de l'homographie (`getPerspectiveTransform`, `perspectiveTransform`), flux optique de Lucas-Kanade (`calcOpticalFlowPyrLK`), conversion colorimétrique HSV pour la recoloration des vêtements (`src/scripts/vision/geometry.mjs`, `src/scripts/vision/tracker.mjs`, `src/scripts/vision/cv-loader.mjs`)

*   **Bibliothèque :** Vite
    *   **Version fixée :** 8.3.5
    *   **Gestionnaire de paquets :** `npm` (devDependency) — `package.json` : `"vite": "8.3.5"`
    *   **Rôle dans le projet :** Bundler et serveur de développement (`npm run dev` → `http://localhost:5173`) ; contexte sécurisé pour l'accès à la webcam sans HTTPS

---

## 3. Extraits de code copiés ou adaptés

*   **Fonction :** `waitForRuntime()` dans [`src/scripts/vision/cv-loader.mjs`](src/scripts/vision/cv-loader.mjs) (lignes 81–87)
    *   **Problème résolu :** Les builds OpenCV.js 4.x exposent un objet `cv` possédant une méthode `then`, ce qui en fait une « fausse promesse » (thenable). Un `await cv` ou `Promise.resolve(cv)` rappelle indéfiniment `cv.then`, gelant la page.
    *   **Source de la solution :** Discussion connue dans la communauté MediaPipe / OpenCV.js ; solution documentée dans les issues GitHub OpenCV (`opencv/opencv#issue`) et sur StackOverflow (supprimer `cv.then` avant d'emballer dans `{ cv }`).
    *   **Adaptation effectuée :** La fonction vérifie successivement les trois formes possibles de l'objet `cv` (Promise native build 5.x, objet thenable 4.x, objet déjà prêt), supprime `then` si présent, et renvoie `{ cv }` pour court-circuiter la résolution récursive. Le délai maximum (`TIMEOUT_MS`) et la vérification des fonctions requises (`checkFunctions`) sont entièrement écrits pour ce projet.

*   **Patron :** Structure de caméra orthographique pixel-espace dans [`src/scripts/render/renderer.mjs`](src/scripts/render/renderer.mjs) (lignes 31–33)
    *   **Source de référence :** Documentation officielle Three.js — `OrthographicCamera` ; exemples de rendu 2D en coordonnées écran du dépôt Three.js (`threejs.org/examples`)
    *   **Adaptation effectuée :** Convention `bottom = -height` pour faire correspondre l'axe Y descendant des pixels avec l'axe Y montant de Three.js ; auto-resize dans `render()` pour suivre le redimensionnement du canvas sans event listener.

---

## 4. Déclaration de l'usage des Assistants IA (Claude, Copilot, ChatGPT)

*   **Composant :** [`src/scripts/render/renderer.mjs`](src/scripts/render/renderer.mjs) et [`src/scripts/render/garment-mesh.mjs`](src/scripts/render/garment-mesh.mjs) — structure initiale du module de rendu WebGPU
    *   **Responsable :** Tasnim Selmi
    *   **Usage principal :** Génération du squelette de `createRenderer` (initialisation WebGPU, vérification du backend, caméra orthographique) et de la classe `GarmentMesh` (création d'un `PlaneGeometry` subdivisé, gestion mémoire GPU)
    *   **Axe de vérification appliqué :** Lecture de la documentation Three.js WebGPU pour valider chaque appel (`WebGPURenderer`, `MeshBasicNodeMaterial`) ; test manuel en ouvrant `http://localhost:5173` et en vérifiant dans la console que `ctx.gfx.backend` vaut bien `"WebGPUBackend"` ; vérification que le fond reste transparent (`alpha: true`, `setClearColor(0,0)`) en superposant le canvas sur la vidéo.

*   **Composant :** [`src/scripts/vision/cv-loader.mjs`](src/scripts/vision/cv-loader.mjs) — correction du gel lié à l'objet `cv` thenable
    *   **Responsable :** Salma Ibn Cheikh
    *   **Usage principal :** Identification du problème du faux thenable OpenCV 4.x et génération du correctif `delete cv.then`
    *   **Axe de vérification appliqué :** Test avec la version 4.13.0 d'OpenCV.js en local (`src/assets/lib/opencv.js`) : la page se chargeait en < 10 s au lieu de geler ; le log `[OpenCV.js]` apparaît dans la console avec la version et la liste des fonctions disponibles.

*   **Composant :** [`src/scripts/state.mjs`](src/scripts/state.mjs) et [`src/scripts/ui/ui.mjs`](src/scripts/ui/ui.mjs) — machine à états de l'application et interface utilisateur
    *   **Responsable :** Eya Kchaou
    *   **Usage principal :** Génération du squelette de la machine à états (`AppState`, transitions, `onStateChange`) et de la structure du catalogue de vêtements (`loadCatalog`, `renderState`) ; aide à la rédaction des conditions de transition entre les états `SEARCHING`, `TRACKING` et `LOST` (section 2.3.2 du cahier des charges)
    *   **Axe de vérification appliqué :** Validation de toutes les transitions via les tests unitaires (`src/scripts/tests/`) ; test manuel en coupant la caméra pour vérifier le passage vers `PERMISSION_DENIED` et `LOST` ; vérification que l'état `WEBGPU_UNAVAILABLE` est bien attrapé dans `main.js` sans crash.

*   **Composant :** [`src/scripts/render/renderer.mjs`](src/scripts/render/renderer.mjs) et [`src/index.html`](src/index.html) — remplacement de la session WebXR `immersive-ar` + polyfill par une session `inline` native
    *   **Responsable :** Tasnim Selmi
    *   **Modèle IA :** Claude Sonnet 4.6 (`claude-sonnet-4-6`) — Anthropic, novembre 2025
    *   **Prompt exact :**
        > « Est-ce qu'il n'y a pas une méthode plus naturelle pour utiliser la WebXR Device API ? Ce polyfill ne me semble pas la meilleure solution. »
        > puis : « oui » (confirmation du refactor proposé)
    *   **Usage principal :** Identification que `immersive-ar` + polyfill CDN est inadapté à une application miroir sur écran PC ; proposition et implémentation du remplacement par une session WebXR `inline` native (suppression du polyfill dans `src/index.html`, réécriture de `startXRSession()` dans `renderer.js`, mise à jour du commentaire dans `main.js`).
    *   **Axe de vérification appliqué :** Lecture de la documentation WebXR Device API (MDN) pour confirmer que `inline` est le type de session correct pour une AR dans la page sans casque ; vérification que `setAnimationLoop` de Three.js reçoit toujours le `XRFrame` avec une session `inline` ; test que l'application démarre sans erreur `navigator.xr` sur Chrome (aucun polyfill requis).

*   **Composant :** [`tools/prepare-garment.mjs`](tools/prepare-garment.mjs), ancres du catalogue (`computeTransform` dans [`src/scripts/vision/geometry.mjs`](src/scripts/vision/geometry.mjs)), correctif de taille du canvas dans [`src/scripts/render/renderer.mjs`](src/scripts/render/renderer.mjs)
    *   **Responsable :** Eya Kchaou
    *   **Modèle IA :** Claude Opus 5.5 (`claude-opus-5-5`) — Anthropic, novembre 2026
    *   **Prompt exact :**
        > « les vetements sont irrealistes et tres mal visible il fautt quil soit plus adaptée avec le corps »
        > puis : « ceci est le rendu et voici des vetements reels , je veux un rendu meilleur » (captures du rendu + photos)
    *   **Usage principal :** Diagnostic (fond noir opaque de `sweat.png`, image entière étirée sur les épaules, canvas de rendu figé par `setSize` qui coupait le bas du vêtement) ; outil de détourage et de détection des ancres ; placement par ancres (épaules et ourlet du vêtement posés sur les repères) ; intégration des photos réelles.
    *   **Axe de vérification appliqué :** Tests unitaires (ancres dans `computeTransform` avec OpenCV.js, validation du catalogue) ; aperçus hors ligne du vêtement posé sur une silhouette avec la même géométrie que l'application ; essai devant la caméra.

*   **Composant :** [`ATTRIBUTION.md`](ATTRIBUTION.md) — ce fichier
    *   **Responsable :** Tasnim Selmi
    *   **Usage principal :** Génération du document à partir du template fourni par le professeur, rempli avec les données réelles du projet (versions, fichiers, lignes de code, noms des membres de l'équipe)
    *   **Axe de vérification appliqué :** Chaque entrée a été vérifiée contre les fichiers sources (`package.json`, `cv-loader.js`, `renderer.js`, `garment-mesh.js`) pour s'assurer que les versions, noms de fonctions et numéros de lignes sont exacts.
