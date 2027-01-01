// Géométrie de l'image ancrée au mur, à partir des données WebXR (hit-test, ancres, plans).
// Fonctions PURES, testées dans tests/xr-space.test.mjs. Matrices 4×4 rangées par colonnes (WebXR, WebGPU).

/** a × b */
export function multiply4(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) {
    for (let k = 0; k < 4; k++) out[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k];
  }
  return out;
}

/** Un point de hit-test est-il sur un mur ? L'axe Y de sa pose est la normale de la surface touchée. */
export const isWall = (matrix) => Math.abs(matrix[5]) < 0.3;

/** Distance horizontale entre deux points (m). */
export const floorDistance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

/** Inverse d'une pose (rotation + translation). */
export function invertPose(m) {
  const t = [0, 4, 8].map((c) => -(m[c] * m[12] + m[c + 1] * m[13] + m[c + 2] * m[14]));
  return new Float32Array([m[0], m[4], m[8], 0, m[1], m[5], m[9], 0, m[2], m[6], m[10], 0, ...t, 1]);
}

/**
 * Le point touché est-il sur un mur détecté (et non sur un meuble) ? Sans plan détecté, on se fie au hit-test.
 * @param {ArrayLike<number>} hit  pose du point (axe Y = normale)
 * @param {{matrix:ArrayLike<number>, polygon:{x:number, z:number}[]}[]} planes
 */
export function onDetectedWall(hit, planes) {
  if (!isWall(hit)) return false;
  const walls = planes.filter((p) => isWall(p.matrix));
  return !walls.length || walls.some(({ matrix, polygon }) => {
    const local = multiply4(invertPose(matrix), hit); // dans le repère du plan, la surface est y = 0
    const xs = polygon.map((p) => p.x), zs = polygon.map((p) => p.z);
    return Math.abs(local[13]) < 0.2 && Math.abs(local[5]) > 0.9
      && local[12] >= Math.min(...xs) && local[12] <= Math.max(...xs)
      && local[14] >= Math.min(...zs) && local[14] <= Math.max(...zs);
  });
}

/**
 * Pose de l'image au point touché, face au viewer. Elle est donnée par rapport à ce point : il suffit de la
 * multiplier par la pose de l'ancre pour que l'image suive l'ancre.
 * @returns {{local:Float32Array, distance:number}}
 */
export function faceViewer(hit, viewer) {
  const distance = Math.hypot(...[12, 13, 14].map((i) => hit[i] - viewer[i]));
  const model = Float32Array.from(viewer);
  for (let i = 12; i < 15; i++) model[i] = hit[i];
  return { local: multiply4(invertPose(hit), model), distance };
}

/** Demi-taille de l'image (m) pour qu'elle remplisse la vue à cette distance, au format demandé. */
export function fillView(projection, aspect, distance) {
  const halfH = distance * Math.min(1 / projection[5], 1 / projection[0] / aspect) * 1.005; // 0,5 % : pas de liseré au bord
  return { halfW: halfH * aspect, halfH };
}

const metres = (d) => `${d.toFixed(1).replace('.', ',')} m`;

/**
 * Consigne affichée à l'utilisateur d'après ce que mesure WebXR.
 * @param {{distance:number|null, tracked:boolean}} m  distance viewer → image ancrée
 * @returns {{ok:boolean, text:string}}
 */
export function viewGuide({ distance, tracked }) {
  if (!tracked) return { ok: false, text: 'Position perdue, patientez…' };
  if (distance == null) return { ok: false, text: 'Visez un mur pour y ancrer l’image' };
  return { ok: true, text: `Image ancrée au mur, à ${metres(distance)}` };
}
