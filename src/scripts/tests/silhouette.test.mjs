// Tests de la mesure de la largeur du corps sur le masque de silhouette (silhouette.mjs). Lancer : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { measureBodyWidth } from '../vision/silhouette.mjs';

const W = 400, H = 400;
const close = (a, b, eps, msg) => assert.ok(Math.abs(a - b) <= eps, `${msg ?? ''} ${a} ≠ ${b} (±${eps})`);

/** Masque : rectangles [x0, y0, x1, y1] (pixels) remplis de 1. */
function maskOf(...rects) {
  const data = new Float32Array(W * H);
  for (const [x0, y0, x1, y1] of rects) for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) data[y * W + x] = 1;
  return { data, width: W, height: H };
}
const P = (x, y, visibility = 1) => ({ x: x / W, y: y / H, visibility });
// Épaules à y = 100, écart 100 px ; hanches (articulations) à y = 250, écart 60 px.
const pose = (arms = {}) => ({
  leftShoulder: P(150, 100), rightShoulder: P(250, 100), leftHip: P(170, 250), rightHip: P(230, 250),
  leftElbow: P(80, 120), leftWrist: P(30, 120), rightElbow: P(320, 120), rightWrist: P(370, 120), // bras écartés
  ...arms,
});
const torso = [140, 90, 260, 330]; // corps : 120 px de large aux hanches

test('largeur du corps aux hanches / largeur des épaules (bras écartés)', () => {
  close(measureBodyWidth(maskOf(torso), pose()), 1.2, 0.03);
});

test('corps plus large → rapport plus grand, mêmes repères', () => {
  close(measureBodyWidth(maskOf([120, 90, 280, 330]), pose()), 1.6, 0.03);
});

test('bras collé au flanc : mesure refusée', () => {
  const arms = { leftElbow: P(130, 200), leftWrist: P(130, 290) };
  const m = maskOf(torso, [120, 100, 140, 300]); // bras gauche contre le corps
  assert.equal(measureBodyWidth(m, pose(arms)), null);
});

test('bras pendant mais écarté du corps (vide entre les deux) : mesure valable', () => {
  const arms = { leftElbow: P(110, 200), leftWrist: P(110, 290) };
  const m = maskOf(torso, [100, 100, 120, 300]); // bras à 20 px du flanc
  close(measureBodyWidth(m, pose(arms)), 1.2, 0.03);
});

test('bras peu visible (hors champ) : ignoré', () => {
  const arms = { leftElbow: P(130, 200, 0.1), leftWrist: P(130, 290, 0.1) };
  close(measureBodyWidth(maskOf(torso), pose(arms)), 1.2, 0.03);
});

test('silhouette coupée par le bord de l’image ou absente : null', () => {
  assert.equal(measureBodyWidth(maskOf([0, 90, 400, 330]), pose()), null, 'corps jusqu’au bord');
  assert.equal(measureBodyWidth(maskOf(), pose()), null, 'pas de silhouette');
});

// ─── Profil (plusieurs hauteurs) ────────────────────────────────────────────
import { measureBodyProfile, PROFILE_ROWS, HIP_ROW } from '../vision/silhouette.mjs';

test('profil : taille plus fine que le bassin, mesurée hauteur par hauteur', () => {
  // Buste de y = 90 à 330 : 100 px de large jusqu'à y = 220 (taille), puis 140 px (bassin).
  const m = maskOf([150, 90, 250, 220], [130, 220, 270, 330]);
  const p = measureBodyProfile(m, pose());
  assert.equal(p.length, PROFILE_ROWS.length);
  // f = 0,55 → y = 100 + 0,55 · 150 ≈ 182 (taille) ; f = 1 → y = 250 (bassin).
  close(p[PROFILE_ROWS.indexOf(0.55)], 1.0, 0.03, 'taille');
  close(p[HIP_ROW], 1.4, 0.03, 'bassin');
});

test('profil : seule la hauteur où le bras touche le flanc est refusée', () => {
  // Avant-bras gauche horizontal contre le flanc à y = 250 (hanches), rien ailleurs.
  const arms = { leftElbow: P(60, 250), leftWrist: P(135, 250) };
  const m = maskOf(torso, [60, 244, 140, 256]);
  const p = measureBodyProfile(m, pose(arms));
  assert.equal(p[HIP_ROW], null, 'hanches : bras collé');
  close(p[PROFILE_ROWS.indexOf(0.55)], 1.2, 0.03, 'taille : mesurable');
});
