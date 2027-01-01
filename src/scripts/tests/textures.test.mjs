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

// ─── Recoloration Lab (F06) ──────────────────────────────────────────────────
import { srgbToLab, labToSrgb, recolorLab } from '../render/textures.mjs';

/** Image W×1 : une couleur de tissu par pixel (alpha 255), puis les pixels donnés tels quels. */
const strip = (pixels) => Uint8ClampedArray.from(pixels.flat());
const labAt = (d, i) => srgbToLab(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]);
const near = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg} : ${a.toFixed(2)} au lieu de ${b.toFixed(2)}`);
const PINK = { L: 60, a: 40, b: 5 };

test('srgbToLab / labToSrgb : blanc, noir, aller-retour à 1 près', () => {
  near(srgbToLab(255, 255, 255)[0], 100, 0.01, 'L du blanc');
  near(srgbToLab(0, 0, 0)[0], 0, 0.01, 'L du noir');
  for (const c of [[200, 30, 40], [12, 12, 12], [90, 160, 220], [128, 128, 128]]) {
    const back = labToSrgb(...srgbToLab(...c));
    back.forEach((v, k) => near(v, c[k], 1, `canal ${k} de ${c}`));
  }
});

test('recolorLab : un vêtement NOIR prend la clarté et la couleur visées, ses plis restent', () => {
  // Noir avec un pli plus clair (20) et un pli plus sombre (5) : médiane = noir 12.
  const d = strip([[12, 12, 12, 255], [12, 12, 12, 255], [12, 12, 12, 255], [20, 20, 20, 255], [5, 5, 5, 255]]);
  const before = [0, 3, 4].map((i) => labAt(d, i)[0]);
  const { medianL } = recolorLab(d, 5, 1, PINK);
  near(medianL, before[0], 0.25, 'médiane');
  const [L0, a0, b0] = labAt(d, 0);
  near(L0, PINK.L, 0.6, 'clarté du tissu');
  near(a0, PINK.a, 1.5, 'a');
  near(b0, PINK.b, 1.5, 'b');
  near(labAt(d, 3)[0] - L0, before[1] - before[0], 0.8, 'pli clair gardé');
  near(labAt(d, 4)[0] - L0, before[2] - before[0], 0.8, 'pli sombre gardé');
});

test('recolorLab : un vêtement GRIS devient rose, un vêtement COLORÉ change de teinte', () => {
  for (const src of [[128, 128, 128], [40, 60, 200]]) {
    const d = strip([[...src, 255], [...src, 255]]);
    recolorLab(d, 2, 1, PINK);
    const [L, a, b] = labAt(d, 0);
    near(L, PINK.L, 0.6, `L depuis ${src}`);
    near(a, PINK.a, 1.5, `a depuis ${src}`);
    near(b, PINK.b, 1.5, `b depuis ${src}`);
    assert.ok(d[0] > d[1] && d[0] > d[2], `rouge dominant depuis ${src} : ${[...d.slice(0, 3)]}`);
  }
});

test('recolorLab : alpha jamais modifié, pixels transparents intacts, semi-transparents recolorés', () => {
  const d = strip([[128, 128, 128, 255], [128, 128, 128, 255], [50, 60, 70, 0], [128, 128, 128, 40]]);
  recolorLab(d, 4, 1, PINK);
  assert.deepEqual([d[3], d[7], d[11], d[15]], [255, 255, 0, 40], 'alpha');
  assert.deepEqual([...d.slice(8, 12)], [50, 60, 70, 0], 'pixel transparent intact');
  near(labAt(d, 3)[1], PINK.a, 1.5, 'bord semi-transparent recoloré');
});

test('recolorLab : écarts multipliés par detail puis bornés ; clarté bornée à [0, 100]', () => {
  // Médiane gris moyen ; un pixel blanc (écart ≈ +46) est borné à maxDelta.
  const d = strip([[128, 128, 128, 255], [128, 128, 128, 255], [255, 255, 255, 255]]);
  const medL = srgbToLab(128, 128, 128)[0];
  recolorLab(d, 3, 1, { L: 50, a: 0, b: 0 }, { detail: 0.5, maxDelta: 10 });
  near(labAt(d, 2)[0], 60, 0.6, 'écart ×0,5 puis borné à +10');
  const e = strip([[128, 128, 128, 255], [128, 128, 128, 255], [255, 255, 255, 255]]);
  recolorLab(e, 3, 1, { L: 95, a: 0, b: 0 });
  near(labAt(e, 2)[0], 100, 0.6, 'clarté bornée à 100');
  assert.ok(medL > 50 && medL < 56);
});

test('recolorLab : image sans pixel opaque inchangée', () => {
  const d = strip([[10, 20, 30, 0], [40, 50, 60, 100]]);
  const before = [...d];
  assert.ok(Number.isNaN(recolorLab(d, 2, 1, PINK).medianL));
  assert.deepEqual([...d], before);
});

// ─── Masque des logos et imprimés ───────────────────────────────────────────
import { printMask } from '../render/textures.mjs';

/** Tissu W×H de couleur `c`, avec des plis (clarté ±12 en bandes) et un carré `logo` optionnel. */
function fabric(W, H, c, logo = null) {
  const d = new Uint8ClampedArray(W * H * 4);
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const fold = x % 8 < 2 ? -12 : x % 8 === 4 ? 10 : 0;
    const inLogo = logo && x >= logo.x && x < logo.x + logo.s && y >= logo.y && y < logo.y + logo.s;
    d.set(inLogo ? [...logo.c, 255] : [c[0] + fold, c[1] + fold, c[2] + fold, 255], (y * W + x) * 4);
  }
  return d;
}
const maskAt = (m, W, x, y) => m[y * W + x];

test('printMask : tissu uni avec plis → rien de protégé', () => {
  const W = 30, H = 30;
  assert.ok(printMask(fabric(W, H, [200, 110, 130]), W, H).every((v) => v === 0));
});

test('printMask : logo blanc sur rose et imprimé blanc sur noir protégés, tissu autour libre', () => {
  const W = 40, H = 40;
  for (const c of [[200, 110, 130], [25, 25, 25]]) {
    const m = printMask(fabric(W, H, c, { x: 15, y: 15, s: 8, c: [245, 245, 245] }), W, H);
    assert.equal(maskAt(m, W, 18, 18), 255, `centre du logo sur ${c}`);
    assert.equal(maskAt(m, W, 15, 15), 255, `coin du logo sur ${c}`);
    assert.equal(maskAt(m, W, 3, 3), 0, `tissu loin du logo sur ${c}`);
    const edge = maskAt(m, W, 15 - 3, 18); // grow = 2 : bord adouci juste au-delà
    assert.ok(edge > 0 && edge < 255, `bord adouci sur ${c} : ${edge}`);
  }
});

test('printMask : un point isolé (bruit, peluche) est ignoré', () => {
  const W = 30, H = 30;
  const m = printMask(fabric(W, H, [200, 110, 130], { x: 10, y: 10, s: 1, c: [20, 200, 20] }), W, H);
  assert.ok(m.every((v) => v === 0));
});

test('recolorLab + printMask : le logo garde sa couleur, le tissu change, la médiane ignore le logo', () => {
  const W = 40, H = 40;
  const d = fabric(W, H, [200, 110, 130], { x: 10, y: 10, s: 16, c: [30, 60, 200] }); // grand logo bleu
  const before = Uint8ClampedArray.from(d);
  const plain = fabric(W, H, [200, 110, 130]);
  const keep = printMask(d, W, H);
  const { medianL } = recolorLab(d, W, H, { L: 50, a: 0, b: 0 }, { keep });
  near(medianL, recolorLab(plain, W, H, { L: 50, a: 0, b: 0 }).medianL, 0.25, 'médiane du tissu seul');
  const i = (18 * W + 18) * 4;
  assert.deepEqual([...d.slice(i, i + 4)], [...before.slice(i, i + 4)], 'logo intact');
  const j = (35 * W + 35) * 4;
  assert.ok(Math.abs(d[j] - d[j + 1]) <= 2, `tissu devenu gris : ${[...d.slice(j, j + 3)]}`);
});

test('printMask : ombre et pli profond restent du tissu ; un logo noir recoloré reste très sombre', () => {
  const W = 40, H = 40;
  const d = fabric(W, H, [200, 110, 130]);
  // Aisselle : bande du tissu à 55 % de sa couleur, sur les 8 dernières colonnes.
  for (let y = 0; y < H; y++) for (let x = 32; x < W; x++) {
    const i = (y * W + x) * 4;
    for (let c = 0; c < 3; c++) d[i + c] = Math.round(d[i + c] * 0.55);
  }
  for (let y = 10; y < 18; y++) for (let x = 10; x < 18; x++) d.set([15, 15, 15, 255], (y * W + x) * 4);
  d.set([51, 14, 21, 255], (25 * W + 20) * 4); // pli d'aisselle : très sombre et saturé (photo tshirt-rose)
  const m = printMask(d, W, H);
  assert.equal(maskAt(m, W, 37, 30), 0, 'ombre non protégée');
  assert.equal(maskAt(m, W, 20, 25), 0, 'pli profond non protégé');
  assert.equal(maskAt(m, W, 13, 13), 0, 'logo noir : tissu');
  recolorLab(d, W, H, { L: 60, a: 0, b: -40 }, { keep: m });
  assert.ok(labAt(d, 13 * W + 13)[0] <= 25, `logo noir resté sombre : L = ${labAt(d, 13 * W + 13)[0].toFixed(1)}`);
});

// ─── Cache des variantes ─────────────────────────────────────────────────────
import { TextureCache } from '../render/textures.mjs';

/** Fausse texture : compte ses libérations. */
const fakeTexture = (name) => ({ name, disposed: 0, dispose() { this.disposed++; } });

test('TextureCache : une texture par clé, créée une seule fois', async () => {
  const cache = new TextureCache();
  let made = 0;
  const make = (k) => { made++; return fakeTexture(k); };
  const [a, b] = await Promise.all([cache.get('rose', make), cache.get('rose', make)]);
  assert.equal(a, b);
  assert.equal(await cache.get('rose', make), a);
  await cache.get('gris', make);
  assert.equal(made, 2);
  assert.equal(cache.size, 2);
});

test('TextureCache : clear() libère chaque texture une fois, puis recrée à la demande', async () => {
  const cache = new TextureCache();
  const rose = await cache.get('rose', fakeTexture);
  const gris = await cache.get('gris', fakeTexture);
  cache.clear();
  await Promise.resolve();
  assert.deepEqual([rose.disposed, gris.disposed], [1, 1]);
  assert.equal(cache.size, 0);
  assert.notEqual(await cache.get('rose', fakeTexture), rose);
});

test('TextureCache : texture terminée après clear() → libérée aussitôt, get() renvoie null', async () => {
  const cache = new TextureCache();
  let finish;
  const late = fakeTexture('lente');
  const pending = cache.get('rose', () => new Promise((resolve) => { finish = resolve; }));
  await Promise.resolve();
  cache.clear();
  finish(late);
  assert.equal(await pending, null);
  assert.equal(late.disposed, 1);
});

test('TextureCache : une création qui échoue n’est pas gardée', async () => {
  const cache = new TextureCache();
  await assert.rejects(cache.get('rose', () => { throw new Error('PNG absent'); }));
  await Promise.resolve();
  assert.equal(cache.size, 0);
  assert.equal((await cache.get('rose', fakeTexture)).name, 'rose');
});

import { hexToLab } from '../render/textures.mjs';

test('hexToLab : même résultat que srgbToLab sur les composantes du code hexadécimal', () => {
  near(hexToLab('#ffffff').L, 100, 0.01, 'blanc');
  near(hexToLab('#000000').L, 0, 0.01, 'noir');
  const [L, a, b] = srgbToLab(0xb5, 0x83, 0x5a);
  assert.deepEqual(hexToLab('#B5835A'), { L, a, b });
});
