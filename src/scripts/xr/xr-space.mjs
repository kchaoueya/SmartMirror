// Mesures de l'espace devant le miroir à partir des données WebXR. Fonctions PURES, testées dans tests/xr-space.test.mjs.

/** Place nécessaire devant le miroir (m) : buste et hanches visibles par la webcam. */
export const MIN_SPACE = 2;

/** Une pose de hit-test est-elle posée sur un sol ? Son axe Y est la normale de la surface touchée. */
export const isFloor = (matrix) => matrix[5] > 0.9;

/** Distance horizontale entre deux points (m). */
export const floorDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/**
 * Rayon (repère du viewer) qui vise le sol à `target` mètres devant un miroir placé à `height` mètres.
 * @returns {{x:number, y:number, z:number}}
 */
export const floorAim = (height, target = MIN_SPACE) => ({ x: 0, y: -height / target, z: -1 });

/**
 * Distance du viewer à un plan vertical (mur), s'il est bien devant lui. Sinon null.
 * @param {ArrayLike<number>} viewer  matrice de la pose du viewer
 * @param {ArrayLike<number>} plane   matrice de la pose du plan (axe Y = normale)
 */
export function wallAhead(viewer, plane) {
  const n = [plane[4], plane[5], plane[6]];
  if (Math.abs(n[1]) > 0.3) return null; // sol ou plafond
  const signed = n[0] * (plane[12] - viewer[12]) + n[1] * (plane[13] - viewer[13]) + n[2] * (plane[14] - viewer[14]);
  const side = Math.sign(signed);
  const facing = -(viewer[8] * n[0] + viewer[9] * n[1] + viewer[10] * n[2]) * side; // regard = −Z du viewer
  return facing > 0.5 ? Math.abs(signed) : null;
}

const metres = (d) => `${d.toFixed(1).replace('.', ',')} m`;

/**
 * Consigne affichée à l'utilisateur d'après ce que mesure WebXR.
 * @param {{wall:number|null, tracked:boolean}} m
 * @returns {{ok:boolean, text:string}}
 */
export function spaceGuide({ wall, tracked }) {
  if (!tracked) return { ok: false, text: 'Position du miroir perdue, patientez…' };
  if (wall == null) return { ok: true, text: 'Aucun mur détecté devant le miroir' };
  return wall < MIN_SPACE - 0.05 // tolérance : « 2,0 m » affiché est accepté
    ? { ok: false, text: `${metres(wall)} devant le miroir : pas assez de place, il faut ${metres(MIN_SPACE)}` }
    : { ok: true, text: `${metres(wall)} devant le miroir : assez de place` };
}
