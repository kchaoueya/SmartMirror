// Propriétaire : Tasnim — S3 (chargement), S5 (recoloration Lab, F06 ; luminosité)

/**
 * Charge le PNG transparent d'un haut. Limiter la taille (≤ 1024 px) pour la mémoire GPU.
 * @param {string} url
 * @param {{neck?: number[]}} [garment]  entrée du catalogue : encolure à découper (cutNeck)
 * @returns {Promise<THREE.Texture>}
 */
export async function loadGarmentTexture(THREE, url, { neck = null } = {}) {
  const loaded = await new THREE.TextureLoader().loadAsync(url);
  const img = loaded.image;
  // Encolure découpée puis bords nettoyés (defringe), une fois au chargement, sur un canvas ; repli sur l'image brute si impossible.
  let texture = loaded;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth ?? img.width;
    canvas.height = img.naturalHeight ?? img.height;
    const c2d = canvas.getContext('2d', { willReadFrequently: true });
    c2d.drawImage(img, 0, 0);
    const pixels = c2d.getImageData(0, 0, canvas.width, canvas.height);
    if (neck) cutNeck(pixels.data, canvas.width, canvas.height, neck);
    defringe(pixels.data, canvas.width, canvas.height);
    c2d.putImageData(pixels, 0, 0);
    texture = new THREE.CanvasTexture(canvas);
    loaded.dispose();
  } catch (e) {
    console.warn('[Texture] bords non nettoyés :', e.message);
  }
  texture.colorSpace = THREE.SRGBColorSpace;
  // Netteté : le vêtement est presque toujours RÉDUIT (photo ≈ 650 px, buste de 200 à 400 px à l'écran) et
  // souvent vu en biais (homographie, manches tournées). Mipmaps + filtrage trilinéaire évitent le
  // scintillement des motifs fins (rayures, logos) ; le filtrage anisotrope garde les détails nets en biais
  // au lieu de les flouter. 8 : maximum garanti par WebGPU sur tous les GPU actuels (borné par le pilote).
  texture.generateMipmaps = true;
  texture.minFilter = THREE.LinearMipmapLinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.anisotropy = 8;
  return texture;
}

/**
 * Découpe l'encolure : le vêtement doit être PORTÉ, pas collé devant la personne.
 * La photo produit, prise de face, montre à travers l'encolure l'INTÉRIEUR du dos (col arrière, étiquette).
 * Porté, ce dos est caché par le cou ; affiché tel quel, il recouvre le cou et le menton. On rend donc
 * transparente la zone au-dessus du bord intérieur du col avant : demi-ellipse basse (centre cx, cy ; rayons
 * rx, ry : bas de l'ouverture en cy + ry), prolongée vers le haut entre cx − rx et cx + rx (col arrière).
 * Le col avant reste ; le cou (vidéo) apparaît dans l'encolure. Bord adouci sur `feather` px.
 * @param {Uint8ClampedArray|Uint8Array} data  RGBA, modifié sur place
 * @param {number} W  @param {number} H
 * @param {number[]} neck  [cx, cy, rx, ry] en pixels de texture (catalog.json, champ « neck »)
 * @param {number} [feather=2]
 */
export function cutNeck(data, W, H, [cx, cy, rx, ry], feather = 2) {
  const y1 = Math.min(H, Math.ceil(cy + ry + feather));
  const x0 = Math.max(0, Math.floor(cx - rx - feather)), x1 = Math.min(W, Math.ceil(cx + rx + feather));
  for (let y = 0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      // Distance signée (px, négative dedans) au bord de la découpe.
      let d;
      if (y <= cy) d = Math.abs(x - cx) - rx;
      else d = (Math.hypot((x - cx) / rx, (y - cy) / ry) - 1) * Math.min(rx, ry);
      if (d >= feather) continue;
      const k = d <= 0 ? 0 : d / feather;
      const i = (y * W + x) * 4 + 3;
      data[i] = Math.round(data[i] * k * k * (3 - 2 * k));
    }
  }
  return data;
}

/**
 * Supprime le liseré clair laissé par le détourage (pixels du bord mélangés au fond de la photo d'origine),
 * qui donne au vêtement un contour « découpé » sur la vidéo.
 *  1. Couleur : chaque pixel visible à moins de `radius` px du vide reprend la couleur moyenne des pixels
 *     INTÉRIEURS voisins (fenêtre de radius + 2 px) : plus de fond clair ou sombre sur le contour.
 *  2. Alpha : l'anneau le plus extérieur (1 px) est atténué : contour plus fin, sans marche d'escalier.
 * Sommes sur fenêtre par images intégrales : coût linéaire, ≈ 10 ms pour 700 × 1000 px, une fois par vêtement.
 * @param {Uint8ClampedArray|Uint8Array} data  RGBA, modifié sur place
 * @param {number} W  @param {number} H
 * @param {number} [radius=4]  ombre du studio comprise (≈ 5 px sur les photos du catalogue)
 */
export function defringe(data, W, H, radius = 4) {
  const N = W * H;
  const W1 = W + 1;
  // Images intégrales : vide (alpha < 128), vide à 1 px, et couleurs + effectif des pixels intérieurs.
  const integral = (value) => {
    const s = new Float64Array(W1 * (H + 1));
    for (let y = 0; y < H; y++) {
      let row = 0;
      for (let x = 0; x < W; x++) {
        row += value(y * W + x);
        s[(y + 1) * W1 + x + 1] = s[y * W1 + x + 1] + row;
      }
    }
    return s;
  };
  const box = (s, x, y, r) => {
    const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r);
    const x1 = Math.min(W, x + r + 1), y1 = Math.min(H, y + r + 1);
    return s[y1 * W1 + x1] - s[y0 * W1 + x1] - s[y1 * W1 + x0] + s[y0 * W1 + x0];
  };
  const empty = integral((i) => (data[i * 4 + 3] < 128 ? 1 : 0));
  const interior = new Uint8Array(N);
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (data[i * 4 + 3] > 0 && box(empty, x, y, radius) === 0) interior[i] = 1;
    }
  }
  const cnt = integral((i) => interior[i]);
  const sums = [0, 1, 2].map((c) => integral((i) => (interior[i] ? data[i * 4 + c] : 0)));
  const R = radius + 2;
  for (let y = 0; y < H; y++) {
    for (let x = 0; x < W; x++) {
      const i = y * W + x;
      if (data[i * 4 + 3] === 0 || interior[i]) continue;
      const n = box(cnt, x, y, R);
      if (n > 0) for (let c = 0; c < 3; c++) data[i * 4 + c] = Math.round(box(sums[c], x, y, R) / n);
      if (box(empty, x, y, 1) > 0) data[i * 4 + 3] = Math.round(data[i * 4 + 3] * 0.6);
    }
  }
  return data;
}

// ─── Recoloration Lab (F06) ──────────────────────────────────────────────────
// Espace CIELab (blanc D65) : L = clarté 0..100, a = vert↔rouge, b = bleu↔jaune. Contrairement à HSV, la
// clarté y est séparée de la couleur : on peut éclaircir un vêtement noir sans perdre ses plis.

const D65 = [0.95047, 1, 1.08883];
const DELTA = 6 / 29;
// sRGB 8 bits → linéaire : 256 valeurs seulement, calculées une fois.
const SRGB_TO_LINEAR = Float64Array.from({ length: 256 }, (_, v) => {
  const c = v / 255;
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
});
const fLab = (t) => (t > DELTA ** 3 ? Math.cbrt(t) : t / (3 * DELTA * DELTA) + 4 / 29);
const fLabInv = (t) => (t > DELTA ? t ** 3 : 3 * DELTA * DELTA * (t - 4 / 29));
const toByte = (c) => {
  const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055;
  return Math.round(Math.min(1, Math.max(0, v)) * 255);
};

/**
 * Couleur sRGB 8 bits → CIELab.
 * @param {number} r  @param {number} g  @param {number} b  0..255
 * @returns {number[]} [L, a, b]
 */
export function srgbToLab(r, g, b) {
  const R = SRGB_TO_LINEAR[r], G = SRGB_TO_LINEAR[g], B = SRGB_TO_LINEAR[b];
  const fx = fLab((0.4124564 * R + 0.3575761 * G + 0.1804375 * B) / D65[0]);
  const fy = fLab(0.2126729 * R + 0.7151522 * G + 0.072175 * B);
  const fz = fLab((0.0193339 * R + 0.119192 * G + 0.9503041 * B) / D65[2]);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
}

/**
 * CIELab → sRGB 8 bits. Une couleur hors du gamut sRGB est ramenée dans [0, 255] canal par canal.
 * @returns {number[]} [r, g, b]
 */
export function labToSrgb(L, a, b) {
  const fy = (L + 16) / 116;
  const X = D65[0] * fLabInv(fy + a / 500), Y = fLabInv(fy), Z = D65[2] * fLabInv(fy - b / 200);
  return [
    toByte(3.2404542 * X - 1.5371385 * Y - 0.4985314 * Z),
    toByte(-0.969266 * X + 1.8760108 * Y + 0.041556 * Z),
    toByte(0.0556434 * X - 0.2040259 * Y + 1.0572252 * Z),
  ];
}

/**
 * Variante de couleur d'un vêtement, calculée UNE fois par couleur (puis mise en cache, voir main.mjs).
 * Pourquoi pas « remplacer H, garder V » (HSV) : un vêtement noir a V ≈ 0 et resterait presque noir.
 * En Lab :
 *  1. clarté médiane L̃ des pixels opaques (alpha ≥ 128) = clarté « typique » du tissu ;
 *  2. chaque pixel garde son écart à cette médiane (plis, coutures, ombres), multiplié par `detail` et borné
 *     à ±`maxDelta`, autour de la clarté visée : L' = clamp(L_cible + detail · (L − L̃), 0, 100) ;
 *  3. a et b prennent la valeur visée : le tissu entier prend la nouvelle couleur.
 * L'alpha n'est jamais modifié ; les pixels totalement transparents restent intacts.
 *
 * @param {Uint8ClampedArray|Uint8Array} data  RGBA, modifié sur place
 * @param {number} W  @param {number} H
 * @param {{L:number, a:number, b:number}} target  couleur visée en Lab
 * @param {{detail?: number, maxDelta?: number}} [options]  detail = 1 : écarts gardés tels quels
 * @returns {{medianL: number}}  clarté médiane d'origine (NaN si aucun pixel opaque : image inchangée)
 */
export function recolorLab(data, W, H, target, { detail = 1, maxDelta = 40 } = {}) {
  const N = W * H;
  const Ls = new Float32Array(N);
  // Histogramme de L au quart d'unité : médiane exacte à 0,25 près, sans trier 700 000 valeurs.
  const BINS = 401;
  const hist = new Uint32Array(BINS);
  let opaque = 0;
  for (let i = 0; i < N; i++) {
    const p = i * 4;
    if (data[p + 3] === 0) continue;
    const L = srgbToLab(data[p], data[p + 1], data[p + 2])[0];
    Ls[i] = L;
    if (data[p + 3] >= 128) { hist[Math.min(BINS - 1, Math.max(0, Math.round(L * 4)))]++; opaque++; }
  }
  if (!opaque) return { medianL: NaN };
  let medianL = 0;
  for (let k = 0, seen = 0; k < BINS; k++) {
    seen += hist[k];
    if (seen * 2 >= opaque) { medianL = k / 4; break; }
  }
  for (let i = 0; i < N; i++) {
    const p = i * 4;
    if (data[p + 3] === 0) continue;
    const d = Math.max(-maxDelta, Math.min(maxDelta, detail * (Ls[i] - medianL)));
    const L = Math.max(0, Math.min(100, target.L + d));
    const [r, g, b] = labToSrgb(L, target.a, target.b);
    data[p] = r; data[p + 1] = g; data[p + 2] = b;
  }
  return { medianL };
}

/**
 * Luminosité moyenne de la zone du buste pour harmoniser le vêtement avec la scène.
 * TODO (Tasnim, S5) : ROI = boîte englobante des repères ; cv.mean(gray.roi(rect))[0] / 255
 * @returns {number} 0..1
 */
export function torsoBrightness(cv, grayMat, rect) {
  return 1;
}

/**
 * Couleur multiplicative du vêtement pour l'accorder à l'éclairage de la pièce (vidéo de la caméra).
 * Les photos produit sont prises en studio, lumière blanche et forte ; la pièce filmée est souvent plus
 * sombre et plus chaude (lampes) ou plus froide (fenêtre) : sans correction, le vêtement « flotte » devant la
 * vidéo comme un autocollant.
 *  - Luminosité : gain = √(luminance moyenne / 0,45), borné à [0,7 ; 1,08] (on n'éteint ni ne surexpose).
 *  - Teinte : hypothèse du « monde gris » (la moyenne d'une scène est neutre ; son écart au gris est la
 *    couleur de la lumière), appliquée à 35 % seulement et bornée à ±15 % par canal.
 * @param {Uint8ClampedArray} rgba  petite image de la vidéo (ex. 16 × 12), RGBA
 * @returns {number[]} [r, g, b] multiplicateurs sRGB
 */
export function sceneTint(rgba) {
  let r = 0, g = 0, b = 0;
  const n = rgba.length / 4;
  for (let i = 0; i < rgba.length; i += 4) { r += rgba[i]; g += rgba[i + 1]; b += rgba[i + 2]; }
  r /= n * 255; g /= n * 255; b /= n * 255;
  const Y = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  if (Y < 1e-3) return [0.7, 0.7, 0.7];
  const gain = Math.min(1.08, Math.max(0.7, Math.sqrt(Y / 0.45)));
  const tint = (c) => Math.min(1.15, Math.max(0.85, 1 + 0.35 * (c / Y - 1)));
  return [gain * tint(r), gain * tint(g), gain * tint(b)];
}
