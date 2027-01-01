// Propriétaire : Eya — orchestration. Chaque module appelé ici appartient à son auteur (voir docs/PLANNING.md).
// Le squelette démarre même si les modules ne sont pas encore implémentés : l'erreur s'affiche dans le statut.
import { AppState, DEFAULT_ADJUST } from './contracts.mjs';
import { store, setState, onStateChange } from './state.mjs';
import { renderState, bindControls, resetControls, loadCatalog, buildCatalog, buildColors, showPlacement } from './ui/ui.mjs';
import { drawDiagnostic, clearDiagnostic } from './ui/diagnostic.mjs';
import { bindXRPanel, updateXRPanel } from './ui/xr-panel.mjs';
import { RateCounter } from './metrics/metrics.mjs';
import { registerServiceWorker, setupOfflineBadge } from './ui/pwa.mjs';

import { startCamera, stopCamera } from './vision/camera.mjs';
import { loadOpenCV, checkFunctions } from './vision/cv-loader.mjs';
import { createPoseDetector, detectTorso, resetPoseDetector, torsoReliability, MIN_VISIBILITY } from './vision/pose.mjs';
import { OpticalFlowTracker } from './vision/tracker.mjs';
import { TorsoFilter, EmaFilter } from './vision/filters.mjs';
import { computeFrame, torsoToDisplay, isVisibleOnScreen } from './vision/coords.mjs';
import { destinationCorners, computeTransform, estimateHips, torsoRatio, profileWarp, DEFAULT_TORSO_RATIO } from './vision/geometry.mjs';
import { PROFILE_ROWS, HIP_ROW } from './vision/silhouette.mjs';
import { prepareSkin, skinVertices, armTarget, stepBlend } from './vision/skinning.mjs';
import { Placement, shoulderRatio, cornersOutside } from './vision/placement.mjs';

import { createRenderer, THREE } from './render/renderer.mjs';
import { GarmentMesh } from './render/garment-mesh.mjs';
import { loadGarmentTexture, sceneTint, TextureCache, variantTexture, printMask, hexToLab } from './render/textures.mjs';

const INFERENCE_INTERVAL_MS = 66; // ≈ 15 inférences/s, à fixer après les mesures S1
// Délai avant masquage (F08) : ≈ 7 inférences manquées à 15/s. Plus court, le vêtement clignote au moindre
// raté de MoveNet ; plus long, il reste figé à l'écran quand la personne est partie. Égal à maxAgeMs du
// tracker : au-delà, le flux optique n'a plus de détection récente pour le recaler.
const LOST_DELAY_MS = 500;
// Perte longue : au-delà, on considère que la personne est partie et on repart de zéro (S4) :
// état SEARCHING, suivi, filtres et proportions du buste réinitialisés (la suivante peut être quelqu'un d'autre).
const SEARCH_RESET_MS = 2000;

const video = document.getElementById('video');
const diagCtx = document.getElementById('diag-canvas').getContext('2d');
const stats = document.getElementById('stats');

const ctx = { cv: null, detector: null, tracker: null, gfx: null, garment: null, catalog: null };
// Lissage des repères (Salma, S4, F04) : 'kalman', 'ema' ou 'none' (brut, pour la comparaison).
const torsoFilter = new TorsoFilter({ mode: 'kalman' });
// Proportions du buste de la personne (hauteur / largeur des épaules), apprises tant que les hanches sont
// visibles, puis utilisées par le mode dégradé « épaules seules » (Salma, S5).
const ratioFilter = new EmaFilter(0.1);
// Contour RÉEL du corps (silhouette.mjs ; MoveNet ne fournit pas de masque : inactif tant qu'aucun modèle WebGPU ne le donne) : largeur, en largeurs d'épaules, à chaque
// hauteur de PROFILE_ROWS. Mesuré quand le buste est entier (une hauteur n'est retenue que si aucun bras n'y
// touche le flanc), lissé, puis gardé pour cette personne. Largeur aux hanches → bas du vêtement
// (destinationCorners) ; contour complet → flancs du vêtement (profileWarp).
const profileFilters = PROFILE_ROWS.map(() => new EmaFilter(0.15));
const bodyFilter = profileFilters[HIP_ROW];
const profileValues = () => profileFilters.map((f) => f.value);

// Éclairage de la pièce (textures.sceneTint) : la vidéo est réduite à 16 × 12 px et moyennée, toutes les
// TINT_INTERVAL_MS (coût négligeable), puis lissée pour ne pas suivre les variations d'exposition de la caméra.
const TINT_INTERVAL_MS = 400;
const tintCanvas = document.createElement('canvas');
tintCanvas.width = 16; tintCanvas.height = 12;
const tintCtx = tintCanvas.getContext('2d', { willReadFrequently: true });
const tint = [1, 1, 1];
let lastTint = 0;

function updateTint(now) {
  if (now - lastTint < TINT_INTERVAL_MS || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) return;
  lastTint = now;
  tintCtx.drawImage(video, 0, 0, tintCanvas.width, tintCanvas.height);
  const target = sceneTint(tintCtx.getImageData(0, 0, tintCanvas.width, tintCanvas.height).data);
  for (let c = 0; c < 3; c++) tint[c] += 0.3 * (target[c] - tint[c]);
  ctx.garment?.setTint(tint);
}

// Haut affiché : fit, taille et ancres ne changent qu'une fois sa texture chargée, pour ne jamais poser
// l'ancienne texture avec les ancres de la nouvelle.
let shown = null;
// Skinning des manches (Salma) : squelette, maillage en pièces et poids du haut affiché (calculés une fois
// par vêtement) ; mélange courant / visé de chaque bras (0 = manche collée au buste, 1 = suit le bras).
let skin = null;
const armBlend = { left: 0, right: 0 };
const armGoal = { left: 0, right: 0 };
let skinMs = 0; // durée du skinning, moyenne glissante (mode diagnostic)
// « Placez-vous » (Salma) : le vêtement n'apparaît qu'une fois le cadrage bon (placement.js).
const placement = new Placement();
let bodyFull = false; // dernière mesure : épaules + hanches fiables et à l'écran
let faceOk = false;   // dernier nez détecté fiable et à l'écran (le flux optique ne suit pas le visage)
let lastFrame = null; // dimensions de l'affichage (largeur des épaules relative, coins hors de l'image)

// Textures du haut affiché (original puis couleurs), chacune créée une seule fois (textures.TextureCache).
// Changement de haut : la nouvelle texture est posée AVANT de libérer l'ancien cache (jamais de texture
// libérée à l'écran) ; une sélection dépassée par un clic plus récent est abandonnée et libérée.
let garmentTextures = new TextureCache();
let selecting = 0;
// Couleurs (F06) : masque des logos du haut affiché (calculé une fois, commun à ses couleurs), dernière
// demande de couleur (une couleur terminée après un clic plus récent est ignorée), coût de la dernière recoloration.
let printKeep = null;
let coloring = 0;
let recolorMs = null;

function selectGarment(g) {
  const token = ++selecting; // AVANT le retour anticipé : annule aussi un chargement d'un autre haut en cours
  if (g === shown) return Promise.resolve(); // déjà affiché : rien à recharger
  const cache = new TextureCache();
  return cache.get('original', () => loadGarmentTexture(THREE, g.texture, g))
    .then(tex => {
      if (token !== selecting || !tex) { cache.clear(); return; }
      ctx.garment?.setTexture(tex);
      garmentTextures.clear();
      garmentTextures = cache;
      shown = g;
      printKeep = null;
      coloring++; // une couleur de l'ancien haut en cours de calcul ne sera pas posée
      store.colorId = 'original';
      recolorMs = null;
      buildColors(g, store.colorId, selectColor);
      store.fit = g.fit;
      skin = prepareSkin(g);
      ctx.garment?.setGeometry(skin.uv, skin.mesh.index, skin.mesh.part, skin.shade);
    })
    .catch(e => console.warn('[Texture] chargement échoué :', e.message));
}
/**
 * Change la couleur du haut affiché (F06) SANS interrompre l'essayage : seule la texture du maillage change.
 * Caméra, suivi, filtres et « Placez-vous » (3-2-1) ne sont pas touchés : la boucle continue à l'image suivante.
 * Chaque couleur est calculée au premier choix (recoloration Lab, logos protégés) puis reprise du cache.
 * @param {string} colorId  'original' ou l'id d'une couleur du catalogue
 */
function selectColor(colorId) {
  const g = shown;
  if (!g || colorId === store.colorId) return Promise.resolve();
  const token = ++coloring;
  const color = g.colors.find((c) => c.id === colorId);
  const cache = garmentTextures;
  const make = async () => {
    const original = await cache.get('original', () => loadGarmentTexture(THREE, g.texture, g));
    const pixels = original?.userData.pixels;
    if (!pixels) throw new Error('pixels du vêtement indisponibles (texture non nettoyée)');
    const t0 = performance.now();
    printKeep ??= printMask(pixels.data, pixels.width, pixels.height); // une fois par haut
    const tex = variantTexture(THREE, pixels, hexToLab(color.hex), { keep: printKeep, detail: g.recolorDetail ?? 1 });
    recolorMs = performance.now() - t0;
    console.info(`[Couleur] ${g.id} / ${colorId} : ${recolorMs.toFixed(0)} ms (une seule fois)`);
    return tex;
  };
  return cache.get(colorId, colorId === 'original' || !color ? () => null : make)
    .then((tex) => {
      if (token !== coloring || g !== shown || cache !== garmentTextures) return; // dépassée par un clic plus récent
      if (!tex) throw new Error(`couleur inconnue : « ${colorId} »`);
      ctx.garment?.setTexture(tex);
      store.colorId = colorId;
    })
    .catch((e) => {
      console.warn('[Couleur] changement impossible :', e.message);
      if (g === shown) buildColors(g, store.colorId, selectColor); // pastilles remises sur la couleur affichée
    });
}

const renderRate = new RateCounter();
const inferRate = new RateCounter();
let loopId = 0;
let lastValid = 0;
let lastRaw = null; // dernière mesure traitée : detectTorso / tracker.update renvoient le même objet s'il n'y a pas de nouvelle image
let seen = null;    // derniers repères vus, même peu fiables (affichés par le diagnostic)
let trackLevel = 'none'; // niveau de la détection d'où repart le flux optique ('full' ou 'shoulders')
let mode = 'none';       // niveau des derniers repères valides, affiché en diagnostic
let lostSince = 0;
// Compensation de tilt WebXR (mobile) : inclinaison du device en radians, mise à jour par la boucle XR.
// Séparé de store.adjust (réglages manuels utilisateur) pour ne pas les mélanger.
const xrTilt = { roll: 0, pitch: 0 };
// Inclinaison au moment de la dernière mesure des repères (MoveNet ou flux optique). Les repères
// suivent déjà l'image : seul le mouvement du device DEPUIS cette mesure reste à compenser.
const xrTiltAtMeasure = { roll: 0, pitch: 0 };
const XR_TILT_SCALE = 0.15; // fraction de largeur d'épaules par radian (~naturel jusqu'à 30°)

/** Repart de zéro : plus de repères, ni de suivi, ni d'historique de filtre. */
function resetTracking() {
  store.landmarks = null;
  seen = null;
  lastRaw = null;
  trackLevel = mode = 'none';
  ctx.tracker?.reset(null, video);
  resetPoseDetector(ctx.detector);
  torsoFilter.reset();
  ratioFilter.reset();
  for (const f of profileFilters) f.reset();
  armBlend.left = armBlend.right = armGoal.left = armGoal.right = 0;
  bodyFull = faceOk = false;
}

onStateChange((state, _prev, detail) => renderState(state, detail));
renderState(store.state);

// PWA : fonctionnement hors ligne + badge (exigence du cahier des charges).
registerServiceWorker();
setupOfflineBadge();

// ?xr=emulateur : appareil WebXR émulé (PC sans réalité augmentée). Sinon, WebXR natif du navigateur.
let xrEmulator = null;
const xrEmulated = new URLSearchParams(location.search).get('xr') === 'emulateur';

async function boot() {
  const errors = [];
  if (xrEmulated) {
    // Avant createRenderer, qui lit navigator.xr et XRGPUBinding.
    try { xrEmulator = (await import('./xr/xr-emulator.mjs')).installXREmulator(); console.info('[XR] Appareil ÉMULÉ (IWER)'); }
    catch (e) { console.warn('[XR] émulateur indisponible :', e.message); }
  }
  // Les trois moteurs sont chargés en parallèle ; leurs temps de chargement sont à mesurer (S1).
  const [cv, detector, gfx, catalog] = await Promise.allSettled([
    loadOpenCV(),
    createPoseDetector(),
    createRenderer(document.getElementById('render-canvas'), video),
    loadCatalog(),
  ]);
  if (cv.status === 'fulfilled') {
    ctx.cv = cv.value;
    console.info('[OpenCV.js]', checkFunctions(ctx.cv));
    // Sans flux optique, l'appli reste utilisable : repères mis à jour seulement à chaque inférence.
    try { ctx.tracker = new OpticalFlowTracker(ctx.cv); } catch (e) { console.warn('[Flux optique] indisponible :', e.message); }
  } else errors.push(cv.reason.message);
  if (detector.status === 'fulfilled') ctx.detector = detector.value; else errors.push(detector.reason.message);
  if (gfx.status === 'fulfilled') {
    ctx.gfx = gfx.value;
    console.info('[Rendu] backend :', ctx.gfx.backend); // preuve F09 à consigner
    ctx.garment = new GarmentMesh(THREE, ctx.gfx.scene);
    // Volume 2.5D : ombrage par sommet réglable (0 = image plate).
    const volume = document.getElementById('adj-volume');
    const applyVolume = () => {
      ctx.garment.setVolume(+volume.value);
      document.getElementById('adj-volume-val').textContent = `${Math.round(volume.value * 100)} %`;
    };
    volume?.addEventListener('input', applyVolume);
    if (volume) applyVolume();
  } else if (gfx.reason.code === 'webgpu-unavailable') {
    return setState(AppState.WEBGPU_UNAVAILABLE);
  } else errors.push(gfx.reason.message);
  if (catalog.status === 'fulfilled') {
    ctx.catalog = catalog.value;
    if (ctx.garment && ctx.catalog.garments?.length) {
      // Pré-sélection depuis la page home : index.html#sweat → id = 'sweat'
      const hashId = location.hash.slice(1);
      const preselect = hashId ? ctx.catalog.garments.find(g => g.id === hashId) : null;
      selectGarment(preselect ?? ctx.catalog.garments[0]);
      buildCatalog(ctx.catalog.garments, (g) => startTryOn(g.id));
    }
  } else errors.push(catalog.reason.message);

  bindXRPanel({ onHang: () => ctx.gfx?.reframe(), emulator: xrEmulator });

  if (errors.length) console.warn('Modules non prêts :\n- ' + errors.join('\n- '));
  setState(AppState.READY, errors.length ? { message: `Prêt (${errors.length} module(s) à implémenter, voir console)` } : {});
}

let running = false; // caméra et boucle actives

/**
 * Point d'entrée de la boutique : essayer UN vêtement du catalogue. Charge sa texture, puis lance la
 * caméra et le suivi s'ils ne tournent pas déjà (appel répété = changement d'article, sans redémarrer
 * la caméra). Utilisable depuis une autre page : window.smartMirror.startTryOn('pull-gris').
 * @param {string} garmentId  id du catalogue (catalog.json)
 * @returns {Promise<void>}  rejetée si l'id est inconnu ou si l'application n'a pas pu démarrer
 */
export async function startTryOn(garmentId) {
  await booted;
  const g = ctx.catalog?.garments?.find((x) => x.id === garmentId);
  if (!g) throw new Error(`Vêtement inconnu : « ${garmentId} »`);
  placement.reset(); // nouvel article : masqué jusqu'au bon cadrage, puis 3-2-1
  await selectGarment(g);
  if (!running) await start();
}

/** Fin de l'essayage : caméra coupée, vêtement masqué, suivi remis à zéro. */
export function stopTryOn() {
  if (running) stop();
}

async function start() {
  running = true;
  try {
    await startCamera(video);
  } catch (e) {
    console.error(e);
    running = false;
    return setState(e.code === 'denied' ? AppState.PERMISSION_DENIED : AppState.RESOURCE_ERROR, { message: e.message, source: 'camera' });
  }
  setState(AppState.SEARCHING);

  // Ouvre une session WebXR inline (native, sans polyfill).
  // startXRSession retourne false si non supporté → l'appli tourne sans XR (repli propre).
  // Le callback reçoit roll/pitch à chaque XRFrame et met à jour xrTilt pour compenser
  // l'inclinaison du téléphone entre deux inférences MoveNet.
  if (ctx.gfx) {
    const xrStarted = await ctx.gfx.startXRSession((roll, pitch) => {
      xrTilt.roll = roll;
      xrTilt.pitch = pitch;
    }, { immersive: xrEmulated, onFrame: () => step(performance.now()) });
    if (!xrStarted) console.warn('[XR] Session non démarrée — rendu sans WebXR');
  }

  loopId = requestAnimationFrame(loop);
}

function stop() {
  running = false;
  cancelAnimationFrame(loopId);
  stopCamera(video);
  ctx.garment?.setVisible(false);
  clearDiagnostic(diagCtx);
  resetTracking();
  placement.reset();
  showPlacement(null);
  xrTilt.roll = xrTilt.pitch = 0;
  xrTiltAtMeasure.roll = xrTiltAtMeasure.pitch = 0;
  ctx.gfx?.endXRSession();
  updateXRPanel(null);
  setState(AppState.STOPPED);
}

function loop(now) {
  loopId = requestAnimationFrame(loop);
  if (!ctx.gfx?.xrDriving()) step(now); // session XR immersive : c'est la boucle XR qui appelle step
}

/** Une image de l'application : repères → suivi → vêtement. Appelée par la page, ou par la session XR immersive. */
function step(now) {
  // 1. Repères (Salma) : détection MoveNet à cadence réduite, flux optique entre deux inférences (S4).
  // level : 'full' (4 repères fiables), 'shoulders' (mode dégradé, S5) ou 'none'.
  let raw = null;
  let level = 'none';
  // La détection (WebGPU) tourne en arrière-plan : undefined tant qu'elle n'a pas de nouveau résultat.
  const detected = detectTorso(ctx.detector, video, now, INFERENCE_INTERVAL_MS);
  if (detected !== undefined) {
    raw = detected;
    inferRate.tick(now);
    level = torsoReliability(raw);
    // Chaque détection fiable relance le suivi depuis les vrais repères (pas de dérive du flux optique).
    if (level !== 'none') { ctx.tracker?.reset(raw, video, now, ctx.detector.frame.canvas); trackLevel = level; }
  } else if (ctx.tracker) {
    // Le tracker ne part que d'une détection fiable et s'arrête seul (maxAgeMs, trop de repères rejetés).
    raw = ctx.tracker.update(video, now);
    level = raw ? trackLevel : 'none';
  }

  // 2. Conversion vers l'écran puis lissage (F04). Une même mesure n'est filtrée qu'une fois.
  const frame = raw && raw !== lastRaw ? computeFrame(video, true) : null; // true = miroir, comme le CSS
  if (frame) {
    lastRaw = raw;
    xrTiltAtMeasure.roll = xrTilt.roll;
    xrTiltAtMeasure.pitch = xrTilt.pitch;
    let torso = torsoToDisplay(raw, frame);
    // Le vêtement n'est placé que si les repères utilisés sont fiables ET visibles à l'écran (F02, F08).
    // En mode « épaules seules », les hanches sont justement souvent hors champ : seules les épaules comptent.
    const onScreen = level === 'full'
      ? torso.visible
      : isVisibleOnScreen(torso.sl, frame) && isVisibleOnScreen(torso.sr, frame);
    // Placement (Salma) : buste complet, visage (détection MoveNet seulement : le flux optique ne
    // fournit pas le nez, on garde alors la dernière valeur), dimensions de l'affichage.
    lastFrame = frame;
    bodyFull = level === 'full' && onScreen;
    if (torso.nose) faceOk = torso.confidence.nose >= MIN_VISIBILITY && isVisibleOnScreen(torso.nose, frame);
    if (level !== 'none' && onScreen) {
      if (level === 'full') {
        const r = torsoRatio(torso);
        if (r !== null) ratioFilter.update(r); // apprend les proportions de cette personne
        // et son contour réel (vêtement sur mesure) : chaque hauteur mesurable met à jour la sienne.
        raw.bodyProfile?.forEach((b, i) => { if (b > 0) profileFilters[i].update(b); });
      } else {
        torso = estimateHips(torso, ratioFilter.value ?? DEFAULT_TORSO_RATIO);
      }
      store.landmarks = torsoFilter.update(torso, now);
      lastValid = now;
      mode = level;
      seen = store.landmarks;
      // Bras : la manche suit le bras seulement si épaule et coude sont fiables et le coude à l'écran.
      armGoal.left = armTarget(store.landmarks, 'left', frame, MIN_VISIBILITY);
      armGoal.right = armTarget(store.landmarks, 'right', frame, MIN_VISIBILITY);
    } else {
      seen = torso; // peu fiable : affiché en diagnostic, mais le vêtement reste à la dernière position valide
    }
  }

  // 3. Validité du suivi (F08) : masquage après LOST_DELAY_MS, réinitialisation après SEARCH_RESET_MS.
  const valid = store.landmarks && now - lastValid < LOST_DELAY_MS;
  if (valid && store.state !== AppState.TRACKING) setState(AppState.TRACKING);
  if (!valid && store.state === AppState.TRACKING && setState(AppState.LOST)) lostSince = now;
  if (store.state === AppState.LOST && now - lostSince > SEARCH_RESET_MS) {
    resetTracking();
    setState(AppState.SEARCHING);
  }

  // 4. Homographie OpenCV.js (Salma) → maillage (Tasnim).
  let transform = null;
  let corners = null;
  let warp = null;
  if (valid && ctx.cv) {
    const fit = store.fit ?? { ks: 1.35, kh: 1.25, dc: 0.12, db: 0.1 };
    // Offset XR (tilt mobile) ajouté aux réglages manuels utilisateur sans les écraser :
    // seulement la variation depuis la dernière mesure, sinon un téléphone tenu incliné décalerait le vêtement en permanence.
    const adjustWithXR = {
      scale: store.adjust.scale,
      dx: store.adjust.dx + (xrTilt.roll - xrTiltAtMeasure.roll) * XR_TILT_SCALE,
      dy: store.adjust.dy + (xrTilt.pitch - xrTiltAtMeasure.pitch) * XR_TILT_SCALE,
    };
    corners = destinationCorners(store.landmarks, fit, adjustWithXR, bodyFilter.value);
    const [texW, texH] = shown?.size ?? [1024, 1024];
    transform = computeTransform(ctx.cv, corners, texW, texH, shown?.anchors);
    // Forme non rigide : les flancs du vêtement épousent le contour mesuré du corps (null tant qu'inconnu).
    warp = profileWarp(store.landmarks, corners, PROFILE_ROWS, profileValues(), fit);
  }
  // 4 bis. Skinning des manches (Salma) : le buste garde l'homographie, les manches suivent les bras.
  // Le mélange avance d'au plus 0,15 par image : une manche ne saute jamais quand un bras apparaît ou se perd.
  armBlend.left = stepBlend(armBlend.left, armGoal.left);
  armBlend.right = stepBlend(armBlend.right, armGoal.right);
  if (transform && skin) {
    const t0 = performance.now();
    const vertices = skinVertices({
      restVertices: skin.mesh.restVertices, weights: skin.weights, torsoH: transform.homography,
      skeletonRest: skin.skeletonRest, armsCurrent: store.landmarks, armBlend, warp, out: skin.vertices,
    });
    skinMs += 0.05 * (performance.now() - t0 - skinMs);
    ctx.garment?.setVertices(vertices);
  } else if (transform) ctx.garment?.setVertices(transform.vertices);
  // 4 ter. « Placez-vous » (Salma) : masqué tant que le cadrage n'est pas bon, et dès qu'on s'approche trop.
  const view = placement.update({
    fullBody: Boolean(valid && bodyFull),
    face: faceOk,
    shoulders: valid ? shoulderRatio(store.landmarks, lastFrame?.displayW) : null,
    outside: corners && lastFrame ? cornersOutside(corners, lastFrame) : 0,
  }, now);
  showPlacement(view);
  ctx.garment?.setVisible(Boolean(valid && transform && view.visible));

  // 4 quater. Éclairage de la pièce appliqué au vêtement (fin de l'effet « autocollant »).
  if (valid) updateTint(now);

  // 5. Rendu WebGPU (Tasnim).
  if (ctx.gfx) { ctx.gfx.render(); renderRate.tick(now); updateXRPanel(ctx.gfx.xrStatus()); }

  // 6. Diagnostic et métriques (Eya).
  if (store.diagnostic) {
    drawDiagnostic(diagCtx, seen, transform);
    const modeLabel = { full: 'buste complet', shoulders: 'épaules seules', none: '—' }[mode];
    stats.textContent = `rendu : ${renderRate.fps} img/s\ninférence : ${inferRate.fps} /s\nétat : ${store.state}\nmode : ${modeLabel}`
      + `\ncontour du corps : ${profileFilters.some((f) => f.value) ? profileFilters.map((f) => f.value?.toFixed(2) ?? '—').join(' ') : 'non mesuré'}`
      + `\néclairage : ${tint.map((c) => c.toFixed(2)).join(' ')}`
      + `\ncouleur : ${store.colorId ?? '—'}${recolorMs === null ? '' : ` (dernière recoloration ${recolorMs.toFixed(0)} ms)`}`
      + `\nskinning : ${skinMs.toFixed(3)} ms (bras G ${armBlend.left.toFixed(2)}, D ${armBlend.right.toFixed(2)})`
      + xrLine();
  }
}

// État de la session WebXR (mode diagnostic) : mode, WebGPU, images reçues, hit-test, ancre.
function xrLine() {
  const x = ctx.gfx?.xrStatus?.();
  if (!x) return '';
  if (!x.active) return `\nWebXR : ${x.note || 'aucune session'}`;
  return `\nWebXR${xrEmulated ? ' (appareil émulé)' : ''} : ${x.mode}, webgpu ${x.webgpuLayer ? 'actif' : 'non accordé'}, ${x.frames} images XR`
    + (x.mode === 'immersive-ar' ? `, hit-test ${x.hitResults}, ancres ${x.anchors}${x.anchorDistance != null ? ` (${x.anchorDistance.toFixed(2)} m)` : ''}`
      + `\n  hauteur ${x.height?.toFixed(2) ?? '—'} m, plans ${x.planes}\n  features : ${x.features.join(', ')}` : '')
    + (x.note ? `\n  ${x.note}` : '');
}

// Bouton « Session WebXR immersive » : visible seulement si l'appareil supporte immersive-ar. Sur un téléphone,
// la session prend la caméra et l'écran : le miroir revient à la fin de la session.
navigator.xr?.isSessionSupported?.('immersive-ar').then((ok) => {
  const b = document.getElementById('btn-xr');
  if (!ok || !b || xrEmulated) return; // émulé : la session immersive est déjà ouverte par « Démarrer »
  b.hidden = false;
  b.addEventListener('click', () => ctx.gfx?.startImmersiveSession().catch((e) => console.warn('[XR]', e.message)));
}).catch(() => {});

bindControls({
  // « Démarrer » essaie le haut affiché (ou le premier du catalogue) : même chemin que la boutique.
  onStart: () => startTryOn((shown ?? ctx.catalog?.garments?.[0])?.id).catch((e) => console.warn(e.message)),
  onStop: stopTryOn,
  onAdjust: (a) => { store.adjust = a; },
  onReset: () => { store.adjust = { ...DEFAULT_ADJUST }; resetControls(store.adjust); },
  onDiagnostic: (on) => { store.diagnostic = on; if (!on) { clearDiagnostic(diagCtx); stats.textContent = ''; } },
});

const booted = boot();
// Accès pour la future page boutique (script classique, console) sans importer le module.
window.smartMirror = { startTryOn, stopTryOn };
