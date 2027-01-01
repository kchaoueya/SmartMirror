import test from 'node:test';
import assert from 'node:assert/strict';
import { hitRoom } from '../xr/xr-emulator.mjs';

// Rayon depuis (0, 1.6, 0), tourné de `pitch` radians autour de X (négatif = vers le bas).
const ray = (pitch) => { const c = Math.cos(pitch), s = Math.sin(pitch); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 1.6, 0, 1]; };

test('hitRoom : regard horizontal → mur à 2 m', () => {
  const [p] = hitRoom(ray(0));
  assert.ok(Math.abs(p[14] + 2) < 1e-6 && Math.abs(p[13] - 1.6) < 1e-6);
});
test('hitRoom : regard vers le bas → sol (y = 0)', () => {
  const [p] = hitRoom(ray(-1));
  assert.ok(Math.abs(p[13]) < 1e-6 && p[14] > -2);
});
test('hitRoom : dos au mur, vers le haut → rien', () => {
  assert.equal(hitRoom(ray(Math.PI - 0.5)).length, 0);
});
