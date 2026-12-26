// Propriétaire : Salma — vérifie la liste des fonctionnalités du labo WebXR (sans navigateur ni casque).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { FEATURES } from '../pages-tests/webxr/features/index.mjs';
import { seededRandom } from '../pages-tests/webxr/marker.mjs';

const ATTENDUES = [
  'anchors', 'light-estimation', 'depth-sensing', 'hand-tracking', 'dom-overlay',
  'plane-detection', 'mesh-detection', 'image-tracking', 'hit-test', 'layers',
];

test('les 10 fonctionnalités de l’encadrant, dans son ordre', () => {
  assert.deepEqual(FEATURES.map((f) => f.id), ATTENDUES);
});

test('chaque fonctionnalité est complète', () => {
  for (const f of FEATURES) {
    for (const k of ['title', 'what', 'forUs', 'howTo']) assert.ok(f[k]?.length > 10 || k === 'title', `${f.id}.${k}`);
    assert.ok(['oui', 'possible', 'non'].includes(f.verdict), `${f.id}.verdict`);
    assert.ok(f.modes.length > 0 && f.modes.every((m) => m.startsWith('immersive-')), `${f.id}.modes`);
    assert.ok(Array.isArray(f.required) && Array.isArray(f.optional), `${f.id} required/optional`);
    assert.equal(typeof f.frame, 'function', `${f.id}.frame`);
    // Une fonctionnalité doit être demandée à requestSession(), sinon le test ne prouve rien.
    assert.ok([...f.required, ...f.optional].includes(f.id), `${f.id} pas demandée`);
  }
});

test('depth-sensing fournit les paramètres obligatoires de requestSession()', () => {
  const depth = FEATURES.find((f) => f.id === 'depth-sensing');
  const init = depth.prepare();
  assert.ok(init.depthSensing.usagePreference.length > 0);
  assert.ok(init.depthSensing.dataFormatPreference.length > 0);
});

test('le motif d’image-tracking est toujours le même (graine fixe)', () => {
  const a = seededRandom(), b = seededRandom();
  for (let i = 0; i < 100; i++) assert.equal(a(), b());
});
