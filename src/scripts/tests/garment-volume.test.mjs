import { test } from 'node:test';
import assert from 'node:assert/strict';
import { volumeBase } from '../render/garment-mesh.mjs';

test('volumeBase : 0 au centre du buste, 1 sur les bords, symétrique', () => {
  // 5 sommets de buste répartis en u de 0,2 à 0,8
  const uv = new Float32Array([0.2, 0, 0.35, 0, 0.5, 0, 0.65, 0, 0.8, 0]);
  const b = volumeBase(uv, new Uint8Array(5));
  assert.ok(Math.abs(b[2]) < 1e-6);
  assert.ok(Math.abs(b[0] - 1) < 1e-6 && Math.abs(b[4] - 1) < 1e-6);
  assert.ok(Math.abs(b[1] - b[3]) < 1e-6);
  assert.ok(b[1] > b[2] && b[1] < b[0]);
});

test('volumeBase : les manches sont moins assombries que le buste et ne changent pas les bornes', () => {
  // buste de 0,3 à 0,7 ; une manche très à gauche (u = 0,05)
  const uv = new Float32Array([0.3, 0, 0.7, 0, 0.05, 0]);
  const b = volumeBase(uv, new Uint8Array([0, 0, 1]));
  assert.ok(Math.abs(b[0] - 1) < 1e-6);
  assert.ok(Math.abs(b[2] - 0.6) < 1e-6);      // plafonné à 1 puis × 0,6
});

test('volumeBase : sans buste identifiable, toute la texture sert de référence ; toutes les valeurs dans [0,1]', () => {
  const uv = new Float32Array([0, 0, 1, 0, 0.5, 0]);
  const b = volumeBase(uv, new Uint8Array([1, 1, 1]));
  for (const v of b) assert.ok(v >= 0 && v <= 1);
  const plain = volumeBase(new Float32Array([0.1, 0, 0.9, 0]), undefined);
  assert.ok(Math.abs(plain[0] - 1) < 1e-6);
});
