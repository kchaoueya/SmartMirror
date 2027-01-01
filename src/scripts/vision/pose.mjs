// Propriétaire : Salma — S1 (création du détecteur), S2 (4 repères, confiance)
// Détection corporelle avec MoveNet (modèle préentraîné, aucun entraînement), calculée par TensorFlow.js sur WebGPU.
// WebGPU est obligatoire : aucun repli vers une autre technologie graphique.
import { loadGraphModel } from '@tensorflow/tfjs-converter';
import { ready, setBackend, tensor4d } from '@tensorflow/tfjs-core';
import '@tensorflow/tfjs-backend-webgpu';
import { LM } from '../contracts.mjs';
import { INPUT_SIZE, cropRegion, decodePose } from './movenet.mjs';

// Modèle servi par le projet (src/assets/lib/movenet/) : l'application fonctionne sans Internet (volet PWA),
// une fois les fichiers mis en cache par le Service Worker au premier lancement.
export const MODELS = {
  lightning: '/assets/lib/movenet/singlepose-lightning/model.json',
};

/** Largeur de la copie de l'image analysée, gardée pour le flux optique (tracker.mjs travaille à 320 px). */
const FRAME_WIDTH = 320;

/** Seuil de confiance d'un repère (0..1). MoveNet donne des scores plus bas que d'autres modèles : à régler par les essais. */
export const MIN_VISIBILITY = 0.3;

/**
 * @typedef {{x:number, y:number, visibility:number}} RawPoint  coordonnées normalisées 0..1 (vidéo brute)
 * @typedef {Object} RawTorso  noms ANATOMIQUES (côtés de la personne, pas de l'écran)
 * @property {RawPoint} leftShoulder
 * @property {RawPoint} rightShoulder
 * @property {RawPoint} leftHip
 * @property {RawPoint} rightHip
 * @property {RawPoint} [leftElbow]   bras (skinning des manches) : fournis par detectTorso,
 * @property {RawPoint} [rightElbow]  absents des mesures du flux optique (tracker.mjs)
 * @property {RawPoint} [leftWrist]
 * @property {RawPoint} [rightWrist]
 * @property {RawPoint} [nose]  visage visible pour démarrer l'essayage (placement.mjs) ; absent du flux optique
 * @property {number} timestamp  ms
 */

const canvas2d = (w, h) => {
  const canvas = Object.assign(document.createElement('canvas'), { width: w, height: h });
  return canvas.getContext('2d', { willReadFrequently: true });
};

/**
 * Crée le détecteur et fait une première inférence à vide (compilation des shaders WebGPU).
 * @param {{model?: keyof MODELS}} [options]
 */
export async function createPoseDetector({ model = 'lightning' } = {}) {
  const t0 = performance.now();
  await checkLocalFile(MODELS[model]);
  if (!await setBackend('webgpu').catch(() => false)) throw new Error('Détection du corps : WebGPU indisponible.');
  await ready();
  const net = await loadGraphModel(MODELS[model]);
  const detector = {
    net, model, delegate: 'WebGPU', loadMs: 0,
    input: canvas2d(INPUT_SIZE, INPUT_SIZE), // zone analysée, réduite pour le modèle
    frame: canvas2d(FRAME_WIDTH, 1),         // image entière analysée (flux optique)
    busy: false, run: 0, lastStart: -Infinity, lastVideoTime: -1,
    last: null,          // dernier résultat (sert à recadrer)
    pending: undefined,  // résultat pas encore lu par detectTorso
    inferMs: 0,
  };
  await infer(detector);
  detector.loadMs = Math.round(performance.now() - t0);
  console.info(`[MoveNet] modèle « ${model} », ${detector.delegate}, chargé en ${detector.loadMs} ms`);
  return detector;
}

/** Une inférence sur detector.input. @returns {Promise<ArrayLike<number>>} 17 × [y, x, confiance] */
async function infer(detector) {
  const rgba = detector.input.getImageData(0, 0, INPUT_SIZE, INPUT_SIZE).data;
  const rgb = new Int32Array(INPUT_SIZE * INPUT_SIZE * 3);
  for (let i = 0, j = 0; i < rgba.length; i += 4) {
    rgb[j++] = rgba[i]; rgb[j++] = rgba[i + 1]; rgb[j++] = rgba[i + 2];
  }
  const x = tensor4d(rgb, [1, INPUT_SIZE, INPUT_SIZE, 3], 'int32');
  let y;
  try {
    y = detector.net.execute(x);
    return await y.data(); // lecture asynchrone : l'affichage n'est pas bloqué pendant le calcul
  } finally { x.dispose(); y?.dispose(); }
}

/**
 * Vérifie qu'un fichier local du modèle est bien présent.
 * Sans cette vérification, un fichier absent donne une erreur incompréhensible :
 * le serveur de développement renvoie alors index.html à sa place.
 */
async function checkLocalFile(url) {
  let res;
  try {
    res = await fetch(url, { method: 'HEAD' });
  } catch {
    // Hors ligne : le Service Worker ne répond qu'aux GET, cette requête HEAD part donc sur le réseau et échoue.
    // On laisse TensorFlow.js charger le fichier (GET), que le Service Worker sert depuis son cache.
    return;
  }
  if (!res.ok || res.headers.get('content-type')?.includes('text/html')) {
    throw new Error(`Modèle MoveNet absent : ${url}. Voir src/assets/lib/movenet/README.md pour l'installer.`);
  }
}

/**
 * À appeler à CHAQUE image affichée. Lance une inférence en arrière-plan si la précédente est finie, que
 * `intervalMs` est écoulé et que la caméra a une nouvelle image ; renvoie le résultat dès qu'il est prêt, UNE fois.
 * Repères en coordonnées NORMALISÉES ; conversion vers l'écran : coords.mjs (torsoToDisplay).
 *
 * Le résultat décrit l'image copiée dans `detector.frame.canvas` (et non l'image courante, plus récente) :
 * la donner à tracker.reset pour que le flux optique rattrape le retard.
 *
 * @param {Awaited<ReturnType<typeof createPoseDetector>>} detector
 * @param {HTMLVideoElement} video
 * @param {number} now  horodatage en ms (performance.now())
 * @param {number} [intervalMs]  délai minimal entre deux inférences
 * @returns {RawTorso|null|undefined}  undefined : rien de nouveau ; null : personne n'est détecté
 */
export function detectTorso(detector, video, now, intervalMs = 0) {
  if (!detector) return undefined;
  if (detector.pending !== undefined) {
    // Aucune inférence n'est lancée ici : detector.frame doit rester l'image de CE résultat.
    const result = detector.pending;
    detector.pending = undefined;
    return result;
  }
  const w = video.videoWidth, h = video.videoHeight;
  if (detector.busy || now - detector.lastStart < intervalMs || !w
    || video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA || video.currentTime === detector.lastVideoTime) return undefined;

  detector.lastStart = now;
  detector.lastVideoTime = video.currentTime;
  const { input, frame } = detector;
  const frameH = Math.round((FRAME_WIDTH * h) / w);
  if (frame.canvas.height !== frameH) frame.canvas.height = frameH;
  frame.drawImage(video, 0, 0, FRAME_WIDTH, frameH);
  const crop = cropRegion(detector.last, w, h);
  const k = INPUT_SIZE / crop.size;
  input.fillRect(0, 0, INPUT_SIZE, INPUT_SIZE); // bandes noires si la zone dépasse de l'image
  input.drawImage(video, -crop.x * k, -crop.y * k, w * k, h * k);

  detector.busy = true;
  const run = detector.run;
  const t0 = performance.now();
  infer(detector).then((out) => {
    if (run !== detector.run) return; // suivi remis à zéro entre-temps : résultat périmé
    detector.inferMs = performance.now() - t0;
    detector.pending = detector.last = decodePose(out, crop, w, h, now);
  }).catch((e) => console.warn('[MoveNet] inférence échouée :', e?.message ?? e))
    .finally(() => { detector.busy = false; });
  return undefined;
}

/** Oublie la personne suivie et tout résultat en attente (arrêt, perte longue). */
export function resetPoseDetector(detector) {
  if (!detector) return;
  detector.run++;
  detector.last = null;
  detector.pending = undefined;
  detector.lastVideoTime = -1;
}

/**
 * Les 4 repères sont-ils assez fiables pour placer le vêtement ? (F02, F08)
 * @param {RawTorso|null} raw
 * @param {number} [minVisibility]
 */
export function isTorsoReliable(raw, minVisibility = MIN_VISIBILITY) {
  if (!raw) return false;
  return [raw.leftShoulder, raw.rightShoulder, raw.leftHip, raw.rightHip]
    .every((p) => p.visibility >= minVisibility);
}

/**
 * Niveau de fiabilité du buste (S5) :
 *  - 'full'      : les 4 repères sont fiables → placement normal ;
 *  - 'shoulders' : seules les 2 épaules sont fiables (hanches hors champ ou cachées) → mode dégradé,
 *                  hanches estimées par geometry.estimateHips (similitude) ;
 *  - 'none'      : pas de placement possible.
 * @param {RawTorso|null} raw
 * @param {number} [minVisibility]
 * @returns {'full'|'shoulders'|'none'}
 */
export function torsoReliability(raw, minVisibility = MIN_VISIBILITY) {
  if (!raw) return 'none';
  const shoulders = raw.leftShoulder.visibility >= minVisibility && raw.rightShoulder.visibility >= minVisibility;
  if (!shoulders) return 'none';
  const hips = raw.leftHip.visibility >= minVisibility && raw.rightHip.visibility >= minVisibility;
  return hips ? 'full' : 'shoulders';
}

/** Libère le modèle (appelé à la fermeture de l'application). */
export function closePoseDetector(detector) {
  resetPoseDetector(detector);
  detector?.net?.dispose();
}

export { LM };
