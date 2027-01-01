// Propriétaire : Tasnim — S3 (chargement), S5 (recoloration Lab, F06 ; luminosité)

/**
 * Charge le PNG transparent d'un haut. Limiter la taille (≤ 1024 px) pour la mémoire GPU.
 * Les pixels nettoyés sont gardés dans texture.userData.pixels (ImageData) : les variantes de couleur
 * (variantTexture) partent de là, sans recharger ni renettoyer l'image. null si le nettoyage a échoué.
 * @param {string} url
 * @param {{neck?: number[]}} [garment]  entrée du catalogue : encolure à découper (cutNeck)
 * @returns {Promise<THREE.Texture>}
 */
export async function loadGarmentTexture(THREE, url, { neck = null } = {}) {
  const loaded = await new THREE.TextureLoader().loadAsync(url);
  const img = loaded.image;
  // Encolure découpée puis bords nettoyés (defringe), une fois au chargement, sur un canvas ; repli sur l'image brute si impossible.
  let texture = loaded;
  let pixels = null;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = img.naturalWidth ?? img.width;
    canvas.height = img.naturalHeight ?? img.height;
    const c2d = canvas.getContext('2d', { willReadFrequently: true });
    c2d.drawImage(img, 0, 0);
    pixels = c2d.getImageData(0, 0, canvas.width, canvas.height);
    if (neck) cutNeck(pixels.data, canvas.width, canvas.height, neck);
    defringe(pixels.data, canvas.width, canvas.height);
    c2d.putImageData(pixels, 0, 0);
    texture = new THREE.CanvasTexture(canvas);
    loaded.dispose();
  } catch (e) {
    console.warn('[Texture] bords non nettoyés :', e.message);
    pixels = null;
  }
  texture.userData.pixels = pixels;
  return setupTexture(THREE, texture);
}

/**
 * Variante de couleur d'un haut : copie des pixels nettoyés, recoloration Lab (logos protégés par `keep`),
 * puis nouvelle texture. Coûteux (≈ 50 à 160 ms) : à appeler une seule fois par couleur, via TextureCache.
 * @param {ImageData} pixels  texture.userData.pixels de la texture d'origine
 * @param {{L:number, a:number, b:number}} lab  couleur visée
 * @param {{keep?: Uint8Array|null, detail?: number}} [options]  keep = printMask(…), calculé une fois par haut
 * @returns {THREE.Texture}
 */
export function variantTexture(THREE, pixels, lab, { keep = null, detail = 1 } = {}) {
  const canvas = document.createElement('canvas');
  canvas.width = pixels.width;
  canvas.height = pixels.height;
  const copy = new ImageData(new Uint8ClampedArray(pixels.data), pixels.width, pixels.height);
  recolorLab(copy.data, copy.width, copy.height, lab, { keep, detail });
  canvas.getContext('2d').putImageData(copy, 0, 0);
  const texture = new THREE.CanvasTexture(canvas);
  texture.userData.pixels = null; // une variante ne sert jamais de point de départ
  return setupTexture(THREE, texture);
}

/**
 * Textures d'UN haut (l'original et ses couleurs), chacune créée une seule fois puis réutilisée.
 * Le cache est le SEUL propriétaire des textures : GarmentMesh ne les libère pas, clear() les libère toutes
 * (changement de haut). Une texture qui finit d'être créée APRÈS clear() est libérée aussitôt et get()
 * renvoie null : un clic rapide sur un autre haut n'affiche jamais une texture périmée.
 * Une création qui échoue n'est pas gardée : le prochain get() réessaie.
 */
export class TextureCache {
  constructor() {
    this.entries = new Map();
    this.generation = 0;
  }

  /**
   * @param {string} key  ex. 'original' ou l'id d'une couleur
   * @param {(key: string) => THREE.Texture|Promise<THREE.Texture>} make  appelée seulement si la clé manque
   * @returns {Promise<THREE.Texture|null>}
   */
  get(key, make) {
    let p = this.entries.get(key);
    if (!p) {
      const generation = this.generation;
      p = Promise.resolve().then(() => make(key)).then((tex) => {
        if (generation === this.generation) return tex;
        tex?.dispose?.(); // cache vidé pendant la création
        return null;
      });
      p.catch(() => { if (this.entries.get(key) === p) this.entries.delete(key); });
      this.entries.set(key, p);
    }
    return p;
  }

  /** Libère toutes les textures (déjà créées ou en cours de création). */
  clear() {
    this.generation++;
    for (const p of this.entries.values()) p.then((tex) => tex?.dispose?.(), () => {});
    this.entries.clear();
  }

  get size() { return this.entries.size; }
}

/** Réglages communs aux textures de vêtement (couleurs sRGB, mipmaps, filtrage anisotrope). */
function setupTexture(THREE, texture) {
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
 * Couleur du catalogue '#rrggbb' → cible Lab de recolorLab.
 * @param {string} hex
 * @returns {{L:number, a:number, b:number}}
 */
export function hexToLab(hex) {
  const n = parseInt(hex.slice(1), 16);
  const [L, a, b] = srgbToLab((n >> 16) & 255, (n >> 8) & 255, n & 255);
  return { L, a, b };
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
 * Les pixels protégés (`keep`, voir printMask) gardent leur couleur et ne comptent pas dans la médiane ;
 * un bord adouci (0 < keep < 255) mélange l'original et la nouvelle couleur.
 * @param {{detail?: number, maxDelta?: number, keep?: Uint8Array|null}} [options]  detail = 1 : écarts gardés tels quels
 * @returns {{medianL: number}}  clarté médiane d'origine (NaN si aucun pixel opaque : image inchangée)
 */
export function recolorLab(data, W, H, target, { detail = 1, maxDelta = 40, keep = null } = {}) {
  const N = W * H;
  const Ls = new Float32Array(N);
  const fabric = new Uint8Array(N); // pixels qui entrent dans la médiane
  for (let i = 0; i < N; i++) {
    const p = i * 4;
    if (data[p + 3] === 0) continue;
    Ls[i] = srgbToLab(data[p], data[p + 1], data[p + 2])[0];
    fabric[i] = data[p + 3] >= 128 && !(keep && keep[i] >= 128) ? 1 : 0;
  }
  const medianL = histMedian(Ls, fabric, 0, 100);
  if (Number.isNaN(medianL)) return { medianL };
  for (let i = 0; i < N; i++) {
    const p = i * 4;
    const k = keep ? keep[i] / 255 : 0;
    if (data[p + 3] === 0 || k === 1) continue;
    const d = Math.max(-maxDelta, Math.min(maxDelta, detail * (Ls[i] - medianL)));
    const L = Math.max(0, Math.min(100, target.L + d));
    const rgb = labToSrgb(L, target.a, target.b);
    for (let c = 0; c < 3; c++) data[p + c] = Math.round(rgb[c] * (1 - k) + data[p + c] * k);
  }
  return { medianL };
}

/**
 * Médiane des valeurs[i] où use[i] = 1, par histogramme au quart d'unité sur [min, max] : exacte à 0,25
 * près, sans trier 700 000 valeurs. NaN si aucune valeur retenue.
 */
function histMedian(values, use, min, max) {
  const bins = Math.round((max - min) * 4) + 1;
  const hist = new Uint32Array(bins);
  let n = 0;
  for (let i = 0; i < values.length; i++) {
    if (!use[i]) continue;
    hist[Math.min(bins - 1, Math.max(0, Math.round((values[i] - min) * 4)))]++;
    n++;
  }
  for (let k = 0, seen = 0; k < bins; k++) {
    seen += hist[k];
    if (seen * 2 >= n && n) return min + k / 4;
  }
  return NaN;
}

/**
 * Masque de protection des logos, étiquettes et imprimés : sans lui, ils seraient recolorés avec le tissu.
 * Un pixel opaque est un imprimé s'il s'écarte de la couleur ATTENDUE du tissu à sa clarté (Lab) :
 *  - couleur : une ombre du tissu garde la même teinte, avec une saturation (chroma) qui baisse avec la
 *    clarté. La couleur attendue est donc la teinte médiane, de chroma C̃ · min(1, L / L̃). Écart en (a, b)
 *    à cette couleur > `chroma` : logo d'une autre teinte, ou blanc/noir sur un tissu coloré. Tissu presque
 *    neutre (C̃ < 6, gris, noir) : simple distance à la couleur médiane ;
 *  - clarté : plus clair que L̃ de plus de `light` (imprimé blanc sur un tissu noir).
 * Pixels sombres (L < L̃ / 2) : toujours du tissu. Un pli profond (aisselle) et un imprimé noir s'y
 * ressemblent ; protéger le pli laisserait une trace de l'ancienne couleur, alors qu'un imprimé noir recoloré
 * reste très sombre (écart de clarté gardé) et donc lisible.
 * Limites : un imprimé de MÊME teinte, seulement plus saturé, n'est pas reconnu ; un imprimé noir prend une
 * nuance très sombre de la nouvelle couleur.
 * Nettoyage : ouverture 3×3 (érosion puis dilatation : les points isolés disparaissent), dilatation de `grow`
 * px (bord anticrénelé du logo), puis moyenne 3×3 pour un bord adouci.
 * @param {Uint8ClampedArray|Uint8Array} data  RGBA (non modifié)
 * @param {number} W  @param {number} H
 * @param {{chroma?: number, light?: number, grow?: number}} [options]
 * @returns {Uint8Array} 0 = tissu (recoloré), 255 = protégé, valeurs intermédiaires au bord
 */
export function printMask(data, W, H, { chroma = 14, light = 35, grow = 2 } = {}) {
  const N = W * H;
  const lab = [new Float32Array(N), new Float32Array(N), new Float32Array(N)];
  const opaque = new Uint8Array(N);
  for (let i = 0; i < N; i++) {
    const p = i * 4;
    if (data[p + 3] < 128) continue;
    opaque[i] = 1;
    const v = srgbToLab(data[p], data[p + 1], data[p + 2]);
    for (let c = 0; c < 3; c++) lab[c][i] = v[c];
  }
  const [mL, ma, mb] = [histMedian(lab[0], opaque, 0, 100), histMedian(lab[1], opaque, -128, 128),
    histMedian(lab[2], opaque, -128, 128)];
  let m = new Uint8Array(N);
  if (Number.isNaN(mL)) return m;
  const mc = Math.hypot(ma, mb);
  const [ux, uy] = mc >= 6 ? [ma / mc, mb / mc] : [0, 0]; // direction de la teinte médiane
  for (let i = 0; i < N; i++) {
    if (!opaque[i]) continue;
    const L = lab[0][i], a = lab[1][i], b = lab[2][i];
    if (L < mL / 2) continue; // sombre : tissu (voir plus haut)
    let dev;
    if (mc < 6) dev = Math.hypot(a - ma, b - mb);
    else {
      const expected = mc * Math.min(1, Math.max(0, L / mL));
      dev = Math.hypot(a * ux + b * uy - expected, a * uy - b * ux); // écart le long de la teinte, et de côté
    }
    if (dev > chroma || L - mL > light) m[i] = 1;
  }
  m = morph(morph(m, W, H, 1, true), W, H, 1 + grow, false);
  // Bord adouci : moyenne 3×3, puis rien hors du vêtement.
  const sum = integralOf(m, W, H);
  const out = new Uint8Array(N);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (data[i * 4 + 3]) out[i] = Math.round((255 * boxSum(sum, W, H, x, y, 1)) / boxArea(W, H, x, y, 1));
  }
  return out;
}

/** Image intégrale d'un masque 0/1 : (W + 1) × (H + 1). */
function integralOf(m, W, H) {
  const s = new Uint32Array((W + 1) * (H + 1));
  for (let y = 0; y < H; y++) {
    let row = 0;
    for (let x = 0; x < W; x++) { row += m[y * W + x]; s[(y + 1) * (W + 1) + x + 1] = s[y * (W + 1) + x + 1] + row; }
  }
  return s;
}
function boxSum(s, W, H, x, y, r) {
  const x0 = Math.max(0, x - r), y0 = Math.max(0, y - r), x1 = Math.min(W, x + r + 1), y1 = Math.min(H, y + r + 1);
  return s[y1 * (W + 1) + x1] - s[y0 * (W + 1) + x1] - s[y1 * (W + 1) + x0] + s[y0 * (W + 1) + x0];
}
const boxArea = (W, H, x, y, r) => (Math.min(W, x + r + 1) - Math.max(0, x - r)) * (Math.min(H, y + r + 1) - Math.max(0, y - r));

/** Érosion (erode = true) ou dilatation d'un masque 0/1 par un carré de rayon r : coût linéaire. */
function morph(m, W, H, r, erode) {
  const s = integralOf(m, W, H);
  const out = new Uint8Array(W * H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const n = boxSum(s, W, H, x, y, r);
    out[y * W + x] = erode ? (n === boxArea(W, H, x, y, r) ? 1 : 0) : (n > 0 ? 1 : 0);
  }
  return out;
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
