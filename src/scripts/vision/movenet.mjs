// Propriétaire : Salma — calculs autour de MoveNet (zone à analyser, lecture de la sortie).
// Fonctions PURES, sans TensorFlow.js ni DOM : testées dans tests/movenet.test.mjs.
import { LM } from '../contracts.mjs';

/** Côté de l'image d'entrée du modèle « lightning » (pixels). */
export const INPUT_SIZE = 192;

/** MoveNet renvoie toujours 17 points, même sans personne : sous cette confiance moyenne du buste, il n'y a personne. */
export const MIN_PERSON_SCORE = 0.15;
/** Confiance minimale des points utilisés pour recadrer l'image suivante. */
const CROP_MIN_SCORE = 0.2;

const TORSO = ['leftShoulder', 'rightShoulder', 'leftHip', 'rightHip'];
const BODY = [...TORSO, 'leftElbow', 'rightElbow', 'leftWrist', 'rightWrist', 'nose'];

/** Toute la vidéo, centrée dans un carré (bandes noires sur les côtés courts). */
function fullFrame(w, h) {
  const size = Math.max(w, h);
  return { x: (w - size) / 2, y: (h - size) / 2, size };
}

/**
 * Zone carrée de la vidéo à analyser (pixels ; peut dépasser de l'image). MoveNet ne voit que 192×192 pixels :
 * recadrer autour de la personne trouvée à l'image précédente donne des repères bien plus précis.
 * Même principe que la bibliothèque officielle : centre = milieu des hanches, marge de 1,9 × le buste.
 * @param {import('./pose.mjs').RawTorso|null} last  résultat précédent
 */
export function cropRegion(last, w, h) {
  if (!last || ![last.leftShoulder, last.rightShoulder].some((p) => p.visibility >= CROP_MIN_SCORE)
    || ![last.leftHip, last.rightHip].some((p) => p.visibility >= CROP_MIN_SCORE)) return fullFrame(w, h);
  const cx = ((last.leftHip.x + last.rightHip.x) / 2) * w;
  const cy = ((last.leftHip.y + last.rightHip.y) / 2) * h;
  const reach = (keys, min) => Math.max(...keys.map((k) => last[k])
    .filter((p) => p && p.visibility >= min)
    .map((p) => Math.max(Math.abs(p.x * w - cx), Math.abs(p.y * h - cy))));
  const half = Math.min(
    Math.max(reach(TORSO, 0) * 1.9, reach(BODY, CROP_MIN_SCORE) * 1.2),
    Math.max(cx, w - cx, cy, h - cy), // inutile d'aller plus loin que le bord le plus éloigné
  );
  if (!(half > 0) || half > Math.max(w, h) / 2) return fullFrame(w, h);
  return { x: cx - half, y: cy - half, size: 2 * half };
}

/**
 * Sortie du modèle → repères normalisés (0..1) de la vidéo entière.
 * @param {ArrayLike<number>} out  17 × [y, x, confiance], relatifs à la zone analysée
 * @param {{x:number, y:number, size:number}} crop
 * @returns {import('./pose.mjs').RawTorso|null}  null si personne
 */
export function decodePose(out, crop, w, h, timestamp) {
  const pick = (i) => ({
    x: (crop.x + out[i * 3 + 1] * crop.size) / w,
    y: (crop.y + out[i * 3] * crop.size) / h,
    visibility: out[i * 3 + 2],
  });
  const raw = {
    leftShoulder: pick(LM.LEFT_SHOULDER),
    rightShoulder: pick(LM.RIGHT_SHOULDER),
    leftHip: pick(LM.LEFT_HIP),
    rightHip: pick(LM.RIGHT_HIP),
    // Bras : même inférence, aucun coût supplémentaire. La fiabilité du BUSTE (isTorsoReliable,
    // torsoReliability) reste fondée sur épaules + hanches : un bras caché ne doit pas masquer le vêtement.
    leftElbow: pick(LM.LEFT_ELBOW),
    rightElbow: pick(LM.RIGHT_ELBOW),
    leftWrist: pick(LM.LEFT_WRIST),
    rightWrist: pick(LM.RIGHT_WRIST),
    nose: pick(LM.NOSE),
    timestamp,
  };
  const score = TORSO.reduce((s, k) => s + raw[k].visibility, 0) / TORSO.length;
  return score >= MIN_PERSON_SCORE ? raw : null;
}
