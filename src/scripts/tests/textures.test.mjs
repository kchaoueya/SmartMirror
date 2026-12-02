// Tests du nettoyage des bords de texture (defringe, textures.mjs). Lancer : npm test
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { defringe } from '../render/textures.mjs';

/** Image W×H : disque opaque marron de rayon r, entouré d'un liseré clair de 2 px, fond transparent. */
function disc(W, H, r) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, dist = Math.hypot(x - W / 2, y - H / 2);
    if (dist <= r - 2) d.set([90, 70, 50, 255], i);       // tissu
    else if (dist <= r) d.set([220, 220, 220, 255], i);   // reste du fond de la photo
  }
  return d;
}

test('defringe : le liseré clair prend la couleur du tissu, l’intérieur et le vide ne changent pas', () => {
  const W = 40, H = 40, d = disc(W, H, 15);
  const before = Uint8ClampedArray.from(d);
  defringe(d, W, H);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4, dist = Math.hypot(x - W / 2, y - H / 2);
    if (before[i + 3] === 0) assert.deepEqual([...d.slice(i, i + 4)], [0, 0, 0, 0], 'vide intact');
    else if (dist <= 10) assert.deepEqual([...d.slice(i, i + 4)], [...before.slice(i, i + 4)], 'intérieur intact');
    else if (before[i] === 220) assert.ok(Math.abs(d[i] - 90) <= 1 && Math.abs(d[i + 2] - 50) <= 1, `bord (${x},${y}) recoloré : ${d[i]}`);
  }
});

test('defringe : l’anneau extérieur est atténué, pas supprimé', () => {
  const W = 40, H = 40, d = disc(W, H, 15);
  defringe(d, W, H);
  const i = (20 * W + 35) * 4; // x = 35 : sur le bord droit (distance 15)
  assert.equal(d[i + 3], 153);
});

import { sceneTint } from '../render/textures.mjs';
const flat = (r, g, b) => Uint8ClampedArray.from({ length: 16 * 12 * 4 }, (_, i) => [r, g, b, 255][i % 4]);

test('sceneTint : pièce sombre → vêtement assombri ; lumière chaude → teinte chaude ; bornes', () => {
  const grey = sceneTint(flat(115, 115, 115));
  close3(grey, [1, 1, 1], 0.03, 'pièce grise moyenne : quasi neutre');
  const dark = sceneTint(flat(40, 40, 40));
  assert.ok(dark[0] < 0.75 && dark[0] >= 0.7, 'pièce sombre : assombri, borné');
  const warm = sceneTint(flat(150, 115, 80));
  assert.ok(warm[0] > warm[1] && warm[1] > warm[2], 'lampe chaude : plus de rouge que de bleu');
  assert.ok(warm.every((c) => c <= 1.08 * 1.15 + 1e-9));
});
function close3(a, b, eps, msg) { a.forEach((v, i) => assert.ok(Math.abs(v - b[i]) <= eps, `${msg} ${a} ≠ ${b}`)); }

import { cutNeck } from '../render/textures.mjs';

test('cutNeck : dos du col et intérieur transparents, col avant et reste du vêtement intacts', () => {
  const W = 100, H = 100;
  const d = new Uint8ClampedArray(W * H * 4).fill(255);
  cutNeck(d, W, H, [50, 20, 20, 10], 2);
  const a = (x, y) => d[(y * W + x) * 4 + 3];
  assert.equal(a(50, 5), 0, 'col arrière (au-dessus de cy)');
  assert.equal(a(50, 25), 0, 'intérieur de l’encolure');
  assert.equal(a(50, 33), 255, 'col avant, sous l’ouverture');
  assert.equal(a(20, 5), 255, 'épaule, à côté de l’encolure');
  assert.ok(a(50, 31) > 0 && a(50, 31) < 255, 'bord adouci (juste sous l’ouverture)');
});

test('les encolures du catalogue restent dans leur image et au-dessus des épaules', async () => {
  const { readFileSync } = await import('node:fs');
  const cat = JSON.parse(readFileSync(new URL('../../assets/garments/catalog.json', import.meta.url), 'utf8'));
  for (const g of cat.garments) {
    if (!g.neck) continue;
    const [cx, cy, rx, ry] = g.neck;
    const [l, r] = [g.anchors[0][0], g.anchors[1][0]];
    assert.ok(cx - rx > l - 0.1 * (r - l) && cx + rx < r + 0.1 * (r - l), `${g.id} : encolure entre les épaules`);
    assert.ok(cy + ry < g.anchors[3][1], `${g.id} : ouverture au-dessus de l'ourlet`);
  }
});
