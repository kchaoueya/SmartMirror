import test from 'node:test';
import assert from 'node:assert/strict';
import {
  invert3x3, toColumnMajor, quatMul, relativeRotation, rotationVector, screenShift, shiftPoints, lightTint,
  distance3, projectPoint,
} from '../ar/ar-math.mjs';
import { homographyFrom4, applyH } from '../vision/skinning.mjs';

const close = (a, b, eps = 1e-6, msg = '') => assert.ok(Math.abs(a - b) <= eps, `${msg} ${a} ≠ ${b}`);

test('invert3x3 : H⁻¹ ramène un point écran sur la texture (homographie réelle)', () => {
  const src = [[0, 0], [600, 0], [600, 900], [0, 900]];
  const dst = [[100, 80], [520, 110], [560, 700], [60, 640]];
  const H = homographyFrom4(src, dst);
  const inv = invert3x3(H);
  for (const [x, y] of [[0, 0], [300, 450], [600, 900], [123, 777]]) {
    const [u, v] = applyH(H, x, y);
    const [bx, by] = applyH(inv, u, v);
    close(bx, x, 1e-6); close(by, y, 1e-6);
  }
  assert.equal(invert3x3([1, 2, 3, 2, 4, 6, 1, 1, 1]), null, 'matrice singulière');
});

test('toColumnMajor : transposition pour WebGL', () => {
  assert.deepEqual([...toColumnMajor([1, 2, 3, 4, 5, 6, 7, 8, 9])], [1, 4, 7, 2, 5, 8, 3, 6, 9]);
});

test('relativeRotation : identité, et rotation de +θ autour de y', () => {
  const id = { x: 0, y: 0, z: 0, w: 1 };
  const r0 = relativeRotation(id, id);
  close(r0.w, 1); close(r0.x, 0); close(r0.y, 0); close(r0.z, 0);
  const th = 0.1;
  const qy = { x: 0, y: Math.sin(th / 2), z: 0, w: Math.cos(th / 2) };
  const rv = rotationVector(relativeRotation(id, qy));
  close(rv.y, th, 1e-3); close(rv.x, 0, 1e-9); close(rv.z, 0, 1e-9);
  // Relative à un état de départ déjà tourné : q0⁻¹·q0 = identité.
  const same = relativeRotation(qy, qy);
  close(same.w, 1, 1e-9);
  // q et −q : même rotation.
  const neg = rotationVector({ x: -qy.x, y: -qy.y, z: -qy.z, w: -qy.w });
  close(neg.y, 2 * Math.sin(th / 2), 1e-9);
});

test('quatMul : composition de deux rotations autour de y', () => {
  const a = { x: 0, y: Math.sin(0.05), z: 0, w: Math.cos(0.05) }; // 0,1 rad
  const q = quatMul(a, a);                                        // 0,2 rad
  close(2 * Math.atan2(q.y, q.w), 0.2, 1e-9);
});

test('screenShift : tourner à gauche → le monde va à droite ; lever l\'appareil → il descend', () => {
  const fx = 800, fy = 800;
  const left = screenShift({ x: 0, y: 0.05, z: 0 }, fx, fy);
  close(left.dx, 40); close(left.dy, 0);
  const up = screenShift({ x: 0.05, y: 0, z: 0 }, fx, fy);
  close(up.dy, 40); close(up.dx, 0);
  assert.equal(screenShift({ x: 0, y: 0.05, z: 0 }, fx, fy, -1).dx, -40, 'signe inversé');
});

test('shiftPoints : ne modifie pas les points d\'origine', () => {
  const p = [{ x: 1, y: 2 }, { x: 3, y: 4 }];
  const q = shiftPoints(p, 10, -5);
  assert.deepEqual(q, [{ x: 11, y: -3 }, { x: 13, y: -1 }]);
  assert.deepEqual(p, [{ x: 1, y: 2 }, { x: 3, y: 4 }]);
});

test('lightTint : neutre à lumière égale, borné, sans division par zéro', () => {
  assert.deepEqual(lightTint([2, 2, 2], [2, 2, 2]), [1, 1, 1]);
  const dark = lightTint([0.2, 0.2, 0.2], [2, 2, 2]);          // lumière divisée par 10
  assert.ok(dark.every((v) => v === 0.6), 'plancher à 0,6');
  const bright = lightTint([20, 20, 20], [2, 2, 2]);
  assert.ok(bright.every((v) => v === 1.25), 'plafond à 1,25');
  close(lightTint([1.5, 2, 2], [2, 2, 2])[0], 1 + 0.6 * (0.75 - 1));
  assert.deepEqual(lightTint([1, 1, 1], [0, 0, 0]), [1, 1, 1]);
});

// Caméra à l'origine regardant vers −z, focale 1 (champ de 90°), plans 0,1 et 100.
const IDENTITY = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const n = 0.1, f = 100;
const PROJ = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, -(f + n) / (f - n), -1, 0, 0, (-2 * f * n) / (f - n), 0];

test('distance3 : distance euclidienne', () => {
  close(distance3({ x: 0, y: 0, z: 0 }, { x: 3, y: 4, z: 12 }), 13);
});

test('projectPoint : point devant la caméra → écran ; derrière ou trop loin → null', () => {
  const c = projectPoint({ x: 0, y: 0, z: -2 }, IDENTITY, PROJ);
  close(c.x, 0); close(c.y, 0);
  const r = projectPoint({ x: 1, y: 0, z: -1 }, IDENTITY, PROJ);        // à droite : x = +1 (bord de l'écran)
  close(r.x, 1, 1e-6); close(r.y, 0);
  const u = projectPoint({ x: 0, y: 0.5, z: -1 }, IDENTITY, PROJ);      // en haut : y > 0
  close(u.y, 0.5, 1e-6);
  assert.equal(projectPoint({ x: 0, y: 0, z: 2 }, IDENTITY, PROJ), null, 'derrière la caméra');
  assert.equal(projectPoint({ x: 0, y: 0, z: -500 }, IDENTITY, PROJ), null, 'au-delà du plan lointain');
});

test('projectPoint : la matrice de vue (translation) décale le point', () => {
  // Caméra déplacée de +1 en x : la vue est la translation inverse (−1 en x).
  const view = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -1, 0, 0, 1];
  const c = projectPoint({ x: 1, y: 0, z: -2 }, view, PROJ);
  close(c.x, 0, 1e-6);                                                   // le point est maintenant en face
});
