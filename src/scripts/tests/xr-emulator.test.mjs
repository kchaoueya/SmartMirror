import test from 'node:test';
import assert from 'node:assert/strict';
import { hitRoom, orientation } from '../xr/xr-emulator.mjs';

// Rayon depuis (0, 1.6, 0), tourné de `pitch` radians autour de X (négatif = vers le bas).
const ray = (pitch) => { const c = Math.cos(pitch), s = Math.sin(pitch); return [1, 0, 0, 0, 0, c, s, 0, 0, -s, c, 0, 0, 1.6, 0, 1]; };

test('hitRoom : regard horizontal → mur à 3 m, normale vers nous', () => {
  const [p] = hitRoom(ray(0));
  assert.deepEqual([p[4], p[5], p[6]].map(Math.round), [0, 0, 1]);
  assert.ok(Math.abs(p[14] + 3) < 1e-6 && Math.abs(p[13] - 1.6) < 1e-6);
});
test('hitRoom : regard vers le bas → sol (y = 0)', () => {
  const [p] = hitRoom(ray(-1));
  assert.ok(Math.abs(p[13]) < 1e-6 && p[14] > -3);
  assert.equal(p[5], 1);
});
test('hitRoom : vers le haut → plafond', () => {
  const [p] = hitRoom(ray(1));
  assert.ok(Math.abs(p[13] - 2.8) < 1e-6 && p[5] === -1);
});
test("orientation : pencher vers le bas abaisse le regard, tourner ne change pas l'horizon", () => {
  const look = ({ x, y, z, w }) => [-2 * (x * z + w * y), -2 * (y * z - w * x), -(1 - 2 * (x * x + y * y))];
  assert.ok(look(orientation({ pitch: -30 }))[1] < -0.49);
  const [dx, dy] = look(orientation({ yaw: 30 }));
  assert.ok(dx < -0.49 && Math.abs(dy) < 1e-9);
});
