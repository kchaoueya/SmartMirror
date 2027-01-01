// Propriétaire : Eya — orchestration. Chaque module appelé ici appartient à son auteur (voir docs/PLANNING.md).
// Le squelette démarre même si les modules ne sont pas encore implémentés : l'erreur s'affiche dans le statut.
import { AppState, DEFAULT_ADJUST } from './contracts.mjs';
import { store, setState, onStateChange } from './state.mjs';
import { renderState, bindControls, resetControls, loadCatalog, buildCatalog, showPlacement } from './ui/ui.mjs';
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
import { destinationCorners, computeTransform, estimateHips, torsoRatio, DEFAULT_TORSO_RATIO } from './vision/geometry.mjs';
import { prepareSkin, skinVertices, armTarget, stepBlend } from './vision/skinning.mjs';
import { Placement, shoulderRatio, cornersOutside } from './vision/placement.mjs';

import { createRenderer, THREE } from './render/renderer.mjs';
import { GarmentMesh } from './render/garment-mesh.mjs';
import { loadGarmentTexture } from './render/textures.mjs';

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

function selectGarment(g) {
  return loadGarmentTexture(THREE, g.texture)
    .then(tex => {
      ctx.garment?.setTexture(tex);
      shown = g;
      store.fit = g.fit;
      skin = prepareSkin(g);
      ctx.garment?.setGeometry(skin.uv, skin.mesh.index, skin.mesh.part);
    })
    .catch(e => console.warn('[Texture] chargement échoué :', e.message));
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
  if (valid && ctx.cv) {
    const fit = store.fit ?? { ks: 1.35, kh: 1.25, dc: 0.12, db: 0.1 };
    // Offset XR (tilt mobile) ajouté aux réglages manuels utilisateur sans les écraser.
    const adjustWithXR = {
      scale: store.adjust.scale,
      dx: store.adjust.dx + xrTilt.roll  * XR_TILT_SCALE,
      dy: store.adjust.dy + xrTilt.pitch * XR_TILT_SCALE,
    };
    corners = destinationCorners(store.landmarks, fit, adjustWithXR);
    const [texW, texH] = shown?.size ?? [1024, 1024];
    transform = computeTransform(ctx.cv, corners, texW, texH, shown?.anchors);
  }
  // 4 bis. Skinning des manches (Salma) : le buste garde l'homographie, les manches suivent les bras.
  // Le mélange avance d'au plus 0,15 par image : une manche ne saute jamais quand un bras apparaît ou se perd.
  armBlend.left = stepBlend(armBlend.left, armGoal.left);
  armBlend.right = stepBlend(armBlend.right, armGoal.right);
  if (transform && skin) {
    const t0 = performance.now();
    const vertices = skinVertices({
      restVertices: skin.mesh.restVertices, weights: skin.weights, torsoH: transform.homography,
      skeletonRest: skin.skeletonRest, armsCurrent: store.landmarks, armBlend, out: skin.vertices,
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

  // 5. Rendu WebGPU (Tasnim).
  if (ctx.gfx) { ctx.gfx.render(); renderRate.tick(now); updateXRPanel(ctx.gfx.xrStatus()); }

  // 6. Diagnostic et métriques (Eya).
  if (store.diagnostic) {
    drawDiagnostic(diagCtx, seen, transform);
    const modeLabel = { full: 'buste complet', shoulders: 'épaules seules', none: '—' }[mode];
    stats.textContent = `rendu : ${renderRate.fps} img/s\ninférence : ${inferRate.fps} /s\nétat : ${store.state}\nmode : ${modeLabel}`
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
