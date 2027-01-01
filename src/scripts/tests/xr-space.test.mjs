import test from 'node:test';
import assert from 'node:assert/strict';
import { faceViewer, fillView, invertPose, isWall, multiply4, onDetectedWall, viewGuide } from '../xr/xr-space.mjs';
import { coverScale } from '../xr/xr-mirror.mjs';

const at = (x, y, z) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, z, 1];
const wall = (x, y, z) => [1, 0, 0, 0, 0, 0, 1, 0, 0, -1, 0, 0, x, y, z, 1]; // normale (axe Y) vers +Z
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-5, `${a} ≈ ${b}`);
const plane = (a, b) => ({ matrix: wall(0, 1.4, -3), polygon: [[-a, -b], [a, -b], [a, b], [-a, b]].map(([x, z]) => ({ x, z })) });

test('multiply4 : ordre a × b', () => {
  const scale = [2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 2, 0, 0, 0, 0, 1];
  assert.equal(multiply4(scale, at(1, 0, 0))[12], 2);
  assert.equal(multiply4(at(1, 0, 0), scale)[12], 1);
});
test('isWall : mur accepté, sol refusé', () => {
  assert.equal(isWall(wall(0, 1, -3)), true); assert.equal(isWall(at(0, 0, 0)), false);
});
test('invertPose : pose × inverse = identité', () => {
  multiply4(wall(1, 2, 3), invertPose(wall(1, 2, 3))).forEach((v, i) => near(v, i % 5 ? 0 : 1));
});
test('onDetectedWall : mur détecté accepté ; meuble, hors du mur et sol refusés ; sans plan, le hit-test suffit', () => {
  const planes = [plane(2.5, 1.4)];
  assert.equal(onDetectedWall(wall(1, 1, -3), planes), true);
  assert.equal(onDetectedWall(wall(1, 1, -2), planes), false);
  assert.equal(onDetectedWall(wall(3, 1, -3), planes), false);
  assert.equal(onDetectedWall(at(0, 0, 0), planes), false);
  assert.equal(onDetectedWall(wall(1, 1, -2), []), true);
});
test('faceViewer : image au point touché, face au viewer, et qui suit l\'ancre', () => {
  const { local, distance } = faceViewer(wall(0, 1.5, -3), at(0, 1.5, 0));
  near(distance, 3);
  const model = multiply4(wall(0.1, 1.5, -3), local); // ancre corrigée de 10 cm
  at(0.1, 1.5, -3).forEach((v, i) => near(model[i], v));
});
test('fillView : remplit la hauteur, ou la largeur si la vue est plus étroite', () => {
  const view = (a) => [1 / a, 0, 0, 0, 0, 1];
  near(fillView(view(2), 1.5, 2).halfH, 2.01);
  near(fillView(view(1), 2, 2).halfW, 2.01);
});
test('viewGuide : consignes', () => {
  assert.deepEqual(viewGuide({ distance: 3, tracked: true }), { ok: true, text: 'Image ancrée au mur, à 3,0 m' });
  assert.match(viewGuide({ distance: null, tracked: true }).text, /Visez un mur/);
  assert.equal(viewGuide({ distance: 3, tracked: false }).ok, false);
});
test('coverScale', () => {
  assert.deepEqual(coverScale(2, 1), [0.5, 1]); assert.deepEqual(coverScale(1, 2), [1, 0.5]);
});
