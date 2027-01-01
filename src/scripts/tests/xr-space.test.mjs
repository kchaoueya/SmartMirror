import test from 'node:test';
import assert from 'node:assert/strict';
import { floorAim, isFloor, spaceGuide, wallAhead } from '../xr/xr-space.mjs';

const at = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const wall = (z) => [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, 0, 1, z, 1]; // normale (axe Y) vers +Z

test('floorAim : le rayon touche le sol à 2 m quelle que soit la hauteur', () => {
  for (const h of [1, 1.6]) { const d = floorAim(h); assert.ok(Math.abs(-h / d.y * -d.z - 2) < 1e-9); }
});
test('isFloor : sol accepté, mur refusé', () => {
  assert.equal(isFloor(at(0, 0, 0)), true); assert.equal(isFloor(wall(-3)), false);
});
test('wallAhead : mur devant → distance ; derrière ou sol → null', () => {
  assert.equal(wallAhead(at(0, 1.6, -1), wall(-3.5)), 2.5);
  assert.equal(wallAhead(at(0, 1.6, 0), wall(3)), null);
  assert.equal(wallAhead(at(0, 1.6, 0), at(0, 0, 0)), null);
});
test('spaceGuide : consignes', () => {
  const g = (wall, tracked = true) => spaceGuide({ wall, tracked });
  assert.deepEqual(g(3.5), { ok: true, text: '3,5 m devant le miroir : assez de place' });
  assert.equal(g(1.99).ok, true);
  assert.match(g(1.2).text, /pas assez de place/); assert.equal(g(1.2).ok, false);
  assert.match(g(null).text, /Aucun mur/); assert.equal(g(3, false).ok, false);
});
