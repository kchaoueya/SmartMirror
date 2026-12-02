// Tests de geometry.js (Salma, S3/S5) et de torsoReliability (pose.js). Lancer : npm test
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  destinationCorners, computeTransform, disposeTransform, estimateHips, torsoRatio, torsoAxes, DEFAULT_TORSO_RATIO, DEFAULT_EASE,
} from '../vision/geometry.mjs';

const close = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} ≠ ${b} (±${eps})`);
const closePt = (p, q, eps = 1e-6, msg = '') => { close(p.x, q.x, eps, `${msg} x`); close(p.y, q.y, eps, `${msg} y`); };

const FIT = { ks: 1.35, kh: 1.25, dc: 0.12, db: 0.1 };
const NEUTRAL = { scale: 1, dx: 0, dy: 0 };
// Buste droit : épaules à y=100 (largeur 100), hanches à y=250, écart des hanches habituel (HIP_SPACING = 0,6).
const upright = {
  sl: { x: 100, y: 100 }, sr: { x: 200, y: 100 }, hl: { x: 120, y: 250 }, hr: { x: 180, y: 250 },
  confidence: { sl: 1, sr: 1, hl: 1, hr: 1 }, source: 'detection', timestamp: 0,
};

/** Rotation de tous les repères autour de c (radians, sens écran). */
function rotate(lm, a, c = { x: 150, y: 175 }) {
  const r = (p) => ({
    x: c.x + (p.x - c.x) * Math.cos(a) - (p.y - c.y) * Math.sin(a),
    y: c.y + (p.x - c.x) * Math.sin(a) + (p.y - c.y) * Math.cos(a),
  });
  return { ...lm, sl: r(lm.sl), sr: r(lm.sr), hl: r(lm.hl), hr: r(lm.hr) };
}

// ─── destinationCorners ─────────────────────────────────────────────────────
test('buste droit : même rectangle que la formule S3', () => {
  const [tl, tr, br, bl] = destinationCorners(upright, FIT, NEUTRAL);
  // w = 100, h = 150 → haut à 100 − 0.12·150 = 82, bas à 250 + 0.1·150 = 265
  closePt(tl, { x: 150 - 67.5, y: 82 });
  closePt(tr, { x: 150 + 67.5, y: 82 });
  closePt(br, { x: 150 + 62.5, y: 265 });
  closePt(bl, { x: 150 - 62.5, y: 265 });
});

test('réglages manuels : décalages en fractions de w et h', () => {
  const [tl] = destinationCorners(upright, FIT, { scale: 1, dx: 0.1, dy: 0.2 });
  closePt(tl, { x: 150 - 67.5 + 10, y: 82 + 30 });
});

test('inclinaison : les coins tournent avec le buste', () => {
  const a = (20 * Math.PI) / 180;
  const c = { x: 150, y: 175 };
  const straight = destinationCorners(upright, FIT, NEUTRAL);
  const tilted = destinationCorners(rotate(upright, a, c), FIT, NEUTRAL);
  const expected = rotate({ sl: straight[0], sr: straight[1], hl: straight[3], hr: straight[2] }, a, c);
  closePt(tilted[0], expected.sl, 1e-6, 'haut-gauche');
  closePt(tilted[1], expected.sr, 1e-6, 'haut-droit');
  closePt(tilted[2], expected.hr, 1e-6, 'bas-droit');
  closePt(tilted[3], expected.hl, 1e-6, 'bas-gauche');
});

test('sur mesure : le bas du vêtement = largeur du corps mesurée × aisance, borné autour de la coupe', () => {
  const bottomW = (body, fit = FIT) => { const c = destinationCorners(upright, fit, NEUTRAL, body); return c[2].x - c[3].x; };
  close(bottomW(null), 125, 1e-9, 'sans mesure : coupe du catalogue (100 · kh)');
  close(bottomW(1.25 / DEFAULT_EASE), 125, 1e-9, 'corps × aisance = coupe : inchangé');
  close(bottomW(1.3), 130 * DEFAULT_EASE, 1e-9, 'corps large → bas plus large');
  close(bottomW(1.0), 100 * DEFAULT_EASE, 1e-9, 'corps fin → bas plus étroit');
  close(bottomW(3), 125 * 1.25, 1e-9, 'mesure aberrante : élargissement borné');
  close(bottomW(0.3), 125 * 0.85, 1e-9, 'mesure aberrante : rétrécissement borné');
  close(bottomW(1.0, { ...FIT, ease: 1.2 }), 120, 1e-9, 'aisance propre au vêtement (fit.ease)');
  // Le haut (épaules) ne change pas.
  const [tl, tr] = destinationCorners(upright, FIT, NEUTRAL, 1.3);
  closePt(tl, { x: 82.5, y: 82 }); closePt(tr, { x: 217.5, y: 82 });
});

test('sur mesure : le bas se centre sur le bassin (borné à ±0,25 largeur d’épaules)', () => {
  const shifted = (dx) => ({ ...upright, hl: { x: 120 + dx, y: 250 }, hr: { x: 180 + dx, y: 250 } });
  const midBottom = (lm) => { const c = destinationCorners(lm, FIT, NEUTRAL); return (c[2].x + c[3].x) / 2; };
  close(midBottom(shifted(12)), 162, 1e-9);
  close(midBottom(shifted(-60)), 125, 1e-9, 'borné');
});

test('épaules confondues : pas de NaN', () => {
  const lm = { ...upright, sr: { ...upright.sl } };
  for (const p of destinationCorners(lm, FIT, NEUTRAL)) assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
});

// ─── Mode « épaules seules » ─────────────────────────────────────────────────
test('torsoRatio mesure hauteur / largeur des épaules', () => {
  close(torsoRatio(upright), 1.5, 1e-9);
  close(torsoRatio(rotate(upright, 0.4)), 1.5, 1e-9, 'indépendant de l’inclinaison');
});

test('estimateHips place les hanches sous les épaules, perpendiculairement', () => {
  const lm = estimateHips({ ...upright, hl: { x: 0, y: 9999 }, hr: { x: 0, y: 9999 } }, 1.5);
  // Avec le vrai rapport, le vêtement est placé comme si les hanches étaient visibles.
  const ref = destinationCorners(upright, FIT, NEUTRAL);
  destinationCorners(lm, FIT, NEUTRAL).forEach((p, i) => closePt(p, ref[i], 1e-6, `coin ${i}`));
  assert.deepEqual(lm.confidence, upright.confidence);
});

test('estimateHips suit l’inclinaison des épaules (similitude)', () => {
  const a = -0.3;
  const lm = estimateHips(rotate(upright, a), DEFAULT_TORSO_RATIO);
  const { n, w } = torsoAxes(lm);
  const mid = { x: (lm.hl.x + lm.hr.x) / 2, y: (lm.hl.y + lm.hr.y) / 2 };
  const S = { x: (lm.sl.x + lm.sr.x) / 2, y: (lm.sl.y + lm.sr.y) / 2 };
  closePt(mid, { x: S.x + DEFAULT_TORSO_RATIO * w * n.x, y: S.y + DEFAULT_TORSO_RATIO * w * n.y }, 1e-6);
});

// ─── computeTransform avec OpenCV.js ─────────────────────────────────────────
let cv;
before(async () => {
  const file = new URL('../../assets/lib/opencv.js', import.meta.url);
  const mod = { exports: {} };
  const path = fileURLToPath(file);
  new Function('module', 'exports', 'require', '__filename', '__dirname', readFileSync(file, 'utf8'))(
    mod, mod.exports, createRequire(file), path, dirname(path));
  cv = mod.exports;
  if (cv instanceof Promise) cv = await cv;
  if (!cv.Mat) await new Promise((r) => { cv.onRuntimeInitialized = r; });
  if (typeof cv.then === 'function') delete cv.then;
});

test('computeTransform : les coins de la grille tombent sur les coins de destination, appel après appel', () => {
  const T = 1024;
  for (const lm of [upright, rotate(upright, 0.25), rotate(upright, -0.1)]) {
    const corners = destinationCorners(lm, FIT, NEUTRAL);
    const t = computeTransform(cv, corners, T, T);
    const v = (c, r) => {
      const i = (r * (t.cols + 1) + c) * 2;
      return { x: t.vertices[i], y: t.vertices[i + 1] };
    };
    closePt(v(0, 0), corners[0], 1e-2, 'haut-gauche');
    closePt(v(t.cols, 0), corners[1], 1e-2, 'haut-droit');
    closePt(v(t.cols, t.rows), corners[2], 1e-2, 'bas-droit');
    closePt(v(0, t.rows), corners[3], 1e-2, 'bas-gauche');
    assert.equal(t.homography.length, 9);
  }
  disposeTransform();
});

test('computeTransform avec ancres : ce sont les ancres (et non les coins de l\'image) qui tombent sur les coins', () => {
  // Texture 800×1000, grille 8×10 : un nœud tous les 100 px ; ancres sur les nœuds (2,2) (6,2) (6,8) (2,8).
  const anchors = [[200, 200], [600, 200], [600, 800], [200, 800]];
  const corners = destinationCorners(rotate(upright, 0.2), FIT, NEUTRAL);
  const t = computeTransform(cv, corners, 800, 1000, anchors);
  const v = (c, r) => {
    const i = (r * (t.cols + 1) + c) * 2;
    return { x: t.vertices[i], y: t.vertices[i + 1] };
  };
  closePt(v(2, 2), corners[0], 1e-2, 'épaule gauche');
  closePt(v(6, 2), corners[1], 1e-2, 'épaule droite');
  closePt(v(6, 8), corners[2], 1e-2, 'ourlet droit');
  closePt(v(2, 8), corners[3], 1e-2, 'ourlet gauche');
  // Sans ancres, même taille de texture : retour aux coins de l'image (le cache ne garde pas les ancres).
  const t2 = computeTransform(cv, corners, 800, 1000);
  closePt({ x: t2.vertices[0], y: t2.vertices[1] }, corners[0], 1e-2, 'coin haut-gauche');
  disposeTransform();
});

// ─── Contour du corps (profileWarp + warpPoint) ─────────────────────────────
import { profileWarp, PROFILE_FADE } from '../vision/geometry.mjs';
import { warpPoint } from '../vision/skinning.mjs';

test('contour : la taille fine resserre les flancs, épaules et col intacts', () => {
  const rows = [0.4, 0.55, 0.7, 0.85, 1, 1.1];
  const corners = destinationCorners(upright, FIT, NEUTRAL);
  // Corps : 100 px à la taille, 125/1,1 aux hanches (le bas du trapèze lui correspond déjà).
  const profile = [1.0, 1.0, 1.0, 1.05, 1.25 / DEFAULT_EASE, 1.25 / DEFAULT_EASE];
  const wp = profileWarp(upright, corners, rows, profile, FIT);
  const out = [0, 0];
  // Taille (f = 0,55 → y = 182,5) : flanc droit du trapèze ≈ 150 + 64,9 → corps × aisance = 55.
  const yWaist = 100 + 0.55 * 150;
  const tWaist = (yWaist - 82) / (265 - 82);
  const halfWaist = 67.5 + (62.5 - 67.5) * tWaist;
  warpPoint(wp, 150 + halfWaist, yWaist, out);
  close(out[0], 150 + 55, 1e-6, 'flanc à la taille');
  close(out[1], yWaist, 1e-9, 'pas de déplacement vertical');
  // Au-dessus de PROFILE_FADE (épaules, col) : inchangé.
  warpPoint(wp, 217.5, 100 + PROFILE_FADE * 150 - 1, out);
  close(out[0], 217.5, 1e-9);
  // Hanches : le trapèze correspond déjà au corps × aisance → inchangé.
  warpPoint(wp, 150 + 63, 250, out);
  close(out[0], 213, 0.5);
  // Milieu du buste : jamais déplacé.
  warpPoint(wp, 150, yWaist, out);
  close(out[0], 150, 1e-9);
});

test('contour : hauteurs inconnues interpolées, aucune mesure → pas de déformation', () => {
  const rows = [0.4, 0.55, 0.7, 0.85, 1, 1.1];
  const corners = destinationCorners(upright, FIT, NEUTRAL);
  assert.equal(profileWarp(upright, corners, rows, rows.map(() => null), FIT), null);
  const wp = profileWarp(upright, corners, rows, [null, 1.0, null, null, null, null], FIT);
  assert.ok(wp.scale.every((s) => Number.isFinite(s) && s >= 0.8 && s <= 1.15));
  assert.equal(wp.scale[0], wp.scale[1], 'au-dessus : valeur voisine');
});
