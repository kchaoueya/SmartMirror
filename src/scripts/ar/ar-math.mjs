// Mode AR (WebXR immersive-ar) : calculs PURS, testés dans tests/ar-math.test.mjs.
// Pas d'accès au DOM, à WebGL ni à WebXR ici : de simples fonctions sur des nombres.

/**
 * Inverse d'une matrice 3×3 donnée ligne par ligne (9 nombres). null si elle n'est pas inversible.
 * Sert à passer de « pixel écran » à « pixel de la texture du vêtement » dans le shader.
 */
export function invert3x3(m) {
  const [a, b, c, d, e, f, g, h, i] = m;
  const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g;
  const det = a * A + b * B + c * C;
  if (Math.abs(det) < 1e-12) return null;
  const k = 1 / det;
  return [
    A * k, -(b * i - c * h) * k, (b * f - c * e) * k,
    B * k, (a * i - c * g) * k, -(a * f - c * d) * k,
    C * k, -(a * h - b * g) * k, (a * e - b * d) * k,
  ];
}

/** Même matrice rangée colonne par colonne (format attendu par gl.uniformMatrix3fv sans transposition). */
export function toColumnMajor(m) {
  return new Float32Array([m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]]);
}

/** Produit de deux quaternions {x, y, z, w} (a puis b au sens a·b). */
export function quatMul(a, b) {
  return {
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
  };
}

/**
 * Rotation de l'appareil entre deux instants : q0⁻¹ · q1 (quaternions unitaires, orientation du viewer
 * dans l'espace de référence). Exprimée dans le repère de l'appareil à l'instant 0.
 */
export function relativeRotation(q0, q1) {
  return quatMul({ x: -q0.x, y: -q0.y, z: -q0.z, w: q0.w }, q1);
}

/**
 * Vecteur rotation (radians, axes x droite / y haut / z vers l'utilisateur) d'un quaternion, valable pour les
 * PETITS angles (≈ 2·partie vectorielle). Le signe de w est normalisé : q et −q sont la même rotation.
 */
export function rotationVector(q) {
  const s = q.w < 0 ? -1 : 1;
  return { x: 2 * s * q.x, y: 2 * s * q.y, z: 2 * s * q.z };
}

/**
 * Déplacement à l'écran (pixels, y vers le bas) du contenu du monde quand l'appareil a tourné de rv.
 *  - tourner à gauche (rotation + autour de y) : le monde glisse vers la DROITE de l'écran (dx > 0) ;
 *  - lever l'appareil (rotation + autour de x) : le monde glisse vers le BAS de l'écran (dy > 0).
 * fx, fy : focales en pixels (projectionMatrix[0]·largeur/2, projectionMatrix[5]·hauteur/2).
 * sign : +1 ou −1, pour corriger à l'essai une convention inversée sur un appareil donné.
 */
export function screenShift(rv, fx, fy, sign = 1) {
  return { dx: sign * fx * rv.y, dy: sign * fy * rv.x };
}

/** Copie de points {x, y} décalés de (dx, dy). */
export function shiftPoints(points, dx, dy) {
  return points.map((p) => ({ x: p.x + dx, y: p.y + dy }));
}

/**
 * Teinte du vêtement d'après la lumière estimée, RELATIVE à la lumière de référence (mesurée au départ) :
 * le vêtement garde son aspect d'origine tant que la lumière ne change pas, s'assombrit si elle baisse.
 * strength limite l'effet ; le résultat reste dans [lo, hi].
 * @param {number[]} current  intensité RGB courante
 * @param {number[]} ref      intensité RGB de référence
 * @returns {number[]} facteurs RGB (1 = inchangé)
 */
export function lightTint(current, ref, strength = 0.6, lo = 0.6, hi = 1.25) {
  return current.map((c, k) => {
    if (!(ref[k] > 1e-6)) return 1;
    const t = 1 + strength * (c / ref[k] - 1);
    return Math.min(hi, Math.max(lo, t));
  });
}

/** Distance entre deux points 3D {x, y, z} (mètres dans l'espace de référence XR). */
export function distance3(a, b) {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Produit d'une matrice 4×4 (colonne par colonne, comme WebXR/WebGL) par le vecteur (x, y, z, w). */
function mulMat4(m, x, y, z, w) {
  return {
    x: m[0] * x + m[4] * y + m[8] * z + m[12] * w,
    y: m[1] * x + m[5] * y + m[9] * z + m[13] * w,
    z: m[2] * x + m[6] * y + m[10] * z + m[14] * w,
    w: m[3] * x + m[7] * y + m[11] * z + m[15] * w,
  };
}

/**
 * Projette un point du monde sur l'écran : coordonnées normalisées (−1..1, y vers le haut).
 * @param {{x:number,y:number,z:number}} p  point dans l'espace de référence
 * @param {ArrayLike<number>} viewMatrix  espace de référence → espace de la vue (view.transform.inverse.matrix)
 * @param {ArrayLike<number>} projMatrix  view.projectionMatrix
 * @returns {{x:number, y:number}|null} null si le point est derrière la caméra ou hors du champ de profondeur
 */
export function projectPoint(p, viewMatrix, projMatrix) {
  const v = mulMat4(viewMatrix, p.x, p.y, p.z, 1);
  const c = mulMat4(projMatrix, v.x, v.y, v.z, v.w);
  if (!(c.w > 1e-9)) return null;
  const nz = c.z / c.w;
  if (nz < -1 || nz > 1) return null;
  return { x: c.x / c.w, y: c.y / c.w };
}
