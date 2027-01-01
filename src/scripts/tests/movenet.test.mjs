import test from 'node:test';
import assert from 'node:assert/strict';
import { cropRegion, decodePose } from '../vision/movenet.mjs';

const p = (x, y, visibility = 0.8) => ({ x, y, visibility });
const near = (a, b, e = 1e-6) => assert.ok(Math.abs(a - b) < e, `${a} ≈ ${b}`);
const person = (v = 0.8) => ({
  leftShoulder: p(0.55, 0.4, v), rightShoulder: p(0.45, 0.4, v), leftHip: p(0.53, 0.6, v), rightHip: p(0.47, 0.6, v),
  leftElbow: p(0.58, 0.5, v), rightElbow: p(0.42, 0.5, v), leftWrist: p(0.58, 0.6, v), rightWrist: p(0.42, 0.6, v), nose: p(0.5, 0.3, v),
});

test('cropRegion : sans personne, toute la vidéo dans un carré centré', () => {
  assert.deepEqual(cropRegion(null, 1280, 720), { x: 0, y: -280, size: 1280 });
  assert.deepEqual(cropRegion(person(0.05), 720, 1280), { x: -280, y: 0, size: 1280 });
});
test('cropRegion : centrée sur les hanches, contient le buste avec de la marge', () => {
  const c = cropRegion(person(), 1280, 720);
  near(c.x + c.size / 2, 640); near(c.y + c.size / 2, 432);
  near(c.size, 2 * 0.2 * 720 * 1.9);
});
test('cropRegion : personne très proche → toute la vidéo', () => {
  const big = person(); big.leftShoulder = p(0.95, 0.05); big.rightShoulder = p(0.05, 0.05); big.leftHip = p(0.8, 0.95); big.rightHip = p(0.2, 0.95);
  assert.equal(cropRegion(big, 1280, 720).size, 1280);
});
test('decodePose : ordre des 17 points, retour aux coordonnées de la vidéo entière', () => {
  const out = new Float32Array(51).fill(0.5);
  out.set([0.25, 0.75, 0.9], 5 * 3); // épaule gauche : y, x, confiance
  const raw = decodePose(out, { x: 320, y: 40, size: 640 }, 1280, 720, 12);
  near(raw.leftShoulder.x, (320 + 0.75 * 640) / 1280); near(raw.leftShoulder.y, (40 + 0.25 * 640) / 720);
  near(raw.leftShoulder.visibility, 0.9); near(raw.rightHip.x, 0.5); assert.equal(raw.timestamp, 12);
});
test('decodePose : scores très bas → personne', () => {
  assert.equal(decodePose(new Float32Array(51).fill(0.05), { x: 0, y: 0, size: 10 }, 10, 10, 0), null);
});
