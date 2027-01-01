// Propriétaire : Salma — contour RÉEL du corps, mesuré sur le masque de silhouette de MediaPipe.
//
// Pourquoi : les repères de hanches de MediaPipe sont des ARTICULATIONS, pas les bords du corps. Leur écart ne
// dit pas si la personne est fine ou large. Le masque de segmentation (probabilité « ce pixel appartient à la
// personne », fourni par le même modèle) donne au contraire les bords du corps. On mesure la largeur du corps
// à plusieurs hauteurs du buste (PROFILE_ROWS) : le vêtement épouse ce contour (geometry.profileWarp),
// corps × aisance, sans référence « silhouette moyenne » à régler à la main.
//
// Fonctions PURES (tests : tests/silhouette.test.mjs). Tout est calculé dans le repère du masque (pixels de la
// vidéo brute) : les résultats sont des RAPPORTS à la largeur des épaules, indépendants du cadrage et du miroir.

/**
 * Hauteurs mesurées, en fraction du buste : 0 = ligne des épaules, 1 = ligne des hanches (articulations).
 * Au-dessus de 0,4, le haut des bras rejoint le buste (aisselles) : la largeur n'y est pas celle du corps.
 * 1,1 : bas du bassin, à hauteur de l'ourlet de la plupart des hauts.
 */
export const PROFILE_ROWS = Object.freeze([0.4, 0.55, 0.7, 0.85, 1, 1.1]);
/** Indice de la ligne des hanches dans PROFILE_ROWS. */
export const HIP_ROW = PROFILE_ROWS.indexOf(1);

/** Seuil du masque : au-dessus, le pixel appartient à la personne. */
const MASK_THRESHOLD = 0.5;
/** Demi-largeur d'un bras (en largeurs d'épaules) : un bras collé au flanc fausserait la mesure. */
const ARM_HALF = 0.12;
/** Un os de bras compte comme « sur la ligne mesurée » à moins de cette fraction de la hauteur du buste. */
const ARM_BAND = 0.2;

/**
 * Largeur du corps à plusieurs hauteurs du buste, divisée par la largeur des épaules.
 * Pour chaque hauteur f, on part du point de l'axe du buste (milieu des épaules → milieu des hanches) et l'on
 * avance de chaque côté, parallèlement à la ligne des épaules, jusqu'au premier pixel hors de la silhouette.
 *
 * Mesure REFUSÉE (null) pour une hauteur quand elle serait fausse :
 *  - ligne coupée par le bord de l'image, ou point de l'axe hors de la silhouette ;
 *  - bras collé au flanc à cette hauteur : la silhouette du bras prolonge celle du corps. On le détecte quand
 *    un os du bras (épaule → coude → poignet) croise la ligne et que le bord trouvé dépasse le bord intérieur
 *    du bras. Un bras écarté du corps (même pendant) laisse un vide : la mesure reste valable.
 *
 * @param {{data: Float32Array, width: number, height: number}} mask  probabilités 0..1, ligne par ligne
 * @param {import('./pose.mjs').RawTorso} raw  repères normalisés 0..1 (vidéo brute)
 * @param {readonly number[]} [rows=PROFILE_ROWS]
 * @param {number} [minVisibility=0.5]  un repère de bras moins visible est ignoré (bras hors champ)
 * @returns {(number|null)[]}  une largeur relative par hauteur
 */
export function measureBodyProfile(mask, raw, rows = PROFILE_ROWS, minVisibility = 0.5) {
  const { data, width: W, height: H } = mask;
  const px = (p) => [p.x * W, p.y * H];
  const sL = px(raw.leftShoulder), sR = px(raw.rightShoulder);
  const hL = px(raw.leftHip), hR = px(raw.rightHip);
  const w = Math.hypot(sR[0] - sL[0], sR[1] - sL[1]);
  if (w < 10) return rows.map(() => null);
  const ux = (sR[0] - sL[0]) / w, uy = (sR[1] - sL[1]) / w; // le long de la ligne des épaules
  const nx = -uy, ny = ux;                                   // en travers
  const S = [(sL[0] + sR[0]) / 2, (sL[1] + sR[1]) / 2];
  const Hm = [(hL[0] + hR[0]) / 2, (hL[1] + hR[1]) / 2];
  const torsoH = Math.hypot(Hm[0] - S[0], Hm[1] - S[1]) || w;

  const inside = (x, y) => {
    const xi = Math.round(x), yi = Math.round(y);
    if (xi < 0 || yi < 0 || xi >= W || yi >= H) return null; // hors de l'image
    return data[yi * W + xi] >= MASK_THRESHOLD;
  };

  // Os des bras visibles, en pixels.
  const bones = [];
  for (const chain of [
    [raw.leftShoulder, raw.leftElbow, raw.leftWrist],
    [raw.rightShoulder, raw.rightElbow, raw.rightWrist],
  ]) {
    for (let k = 0; k < chain.length - 1; k++) {
      const A = chain[k], B = chain[k + 1];
      if (A && B && A.visibility >= minVisibility && B.visibility >= minVisibility) bones.push([px(A), px(B)]);
    }
  }

  return rows.map((f) => {
    const cx = S[0] + (Hm[0] - S[0]) * f, cy = S[1] + (Hm[1] - S[1]) * f;
    if (!inside(cx, cy)) return null;
    /** Distance au bord de la silhouette dans le sens `dir` (±1) ; null si l'image s'arrête avant. */
    const edge = (dir) => {
      for (let t = 1; t <= 2.5 * w; t++) {
        const x = cx + dir * ux * t, y = cy + dir * uy * t;
        const a = inside(x, y);
        if (a === null) return null;
        // Deux pixels de suite hors silhouette : un trou isolé du masque n'arrête pas la mesure.
        if (!a && inside(x + dir * ux, y + dir * uy) === false) return t;
      }
      return null;
    };
    const right = edge(1), left = edge(-1);
    if (right === null || left === null) return null;

    // Bras collé au flanc à cette hauteur ?
    const across = (p) => (p[0] - cx) * ux + (p[1] - cy) * uy;
    const down = (p) => (p[0] - cx) * nx + (p[1] - cy) * ny;
    for (const [a, b] of bones) {
      const da = down(a), db = down(b);
      // Point de l'os le plus proche de la ligne : croisement s'il y en a un, sinon l'extrémité la plus proche.
      let along;
      if (da * db <= 0 && da !== db) along = across(a) + (across(b) - across(a)) * (da / (da - db));
      else if (Math.min(Math.abs(da), Math.abs(db)) < ARM_BAND * torsoH) along = Math.abs(da) < Math.abs(db) ? across(a) : across(b);
      else continue;
      const bodyEdge = along >= 0 ? right : left;
      if (bodyEdge > Math.abs(along) - ARM_HALF * w) return null; // le bord trouvé est celui du bras
    }
    return (left + right) / w;
  });
}

/**
 * Largeur du corps à hauteur des hanches / largeur des épaules (une seule ligne du profil).
 * @returns {number|null}
 */
export function measureBodyWidth(mask, raw, minVisibility = 0.5) {
  return measureBodyProfile(mask, raw, [1], minVisibility)[0];
}
