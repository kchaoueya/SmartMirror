import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  AR_FEATURES, probeModes, summarizeFeatures, openBestSession, attachWebGPULayer, tiltFromQuaternion,
} from '../xr/xr-features.mjs';

const fakeXR = ({ supported = {}, grant = [], failAr = false, webgpu = false } = {}) => ({
  isSessionSupported: async (m) => Boolean(supported[m]),
  requestSession: async (mode, init) => {
    if (mode === 'immersive-ar' && failAr) throw Object.assign(new Error('refusée'), { name: 'NotSupportedError' });
    const required = init?.requiredFeatures ?? [];
    if (required.includes('webgpu') && !webgpu) throw Object.assign(new Error('One or more required features are not supported'), { name: 'NotSupportedError' });
    const asked = [...required, ...(init?.optionalFeatures ?? [])];
    return { mode, enabledFeatures: asked.filter((f) => grant.includes(f) || (f === 'webgpu' && webgpu)).concat(mode === 'inline' ? ['viewer'] : []) };
  },
});

test('probeModes : un mode qui lève une erreur compte comme non supporté', async () => {
  const xr = { isSessionSupported: async (m) => { if (m === 'immersive-vr') throw new Error('x'); return m === 'inline'; } };
  assert.deepEqual(await probeModes(xr), { inline: true, 'immersive-ar': false, 'immersive-vr': false });
  assert.deepEqual(await probeModes(undefined), { inline: false, 'immersive-ar': false, 'immersive-vr': false });
});

test('summarizeFeatures : marque accordé / refusé', () => {
  assert.deepEqual(summarizeFeatures(['a', 'b'], ['b']), [{ id: 'a', granted: false }, { id: 'b', granted: true }]);
});

test('openBestSession : immersive-ar quand il est supporté, avec les features accordées', async () => {
  const r = await openBestSession(fakeXR({ supported: { 'immersive-ar': true, inline: true }, grant: ['local', 'hit-test', 'anchors'] }));
  assert.equal(r.mode, 'immersive-ar');
  assert.deepEqual(r.enabled, ['local', 'hit-test', 'anchors']);
  assert.equal(r.features.find((f) => f.id === 'webgpu').granted, false);
  assert.equal(r.features.find((f) => f.id === 'hit-test').granted, true);
});

test('openBestSession : repli sur inline si immersive-ar est refusée', async () => {
  const r = await openBestSession(fakeXR({ supported: { 'immersive-ar': true, inline: true }, failAr: true }));
  assert.equal(r.mode, 'inline');
  assert.equal(r.webgpuRequis, false);
  assert.ok(r.attempts.some((a) => !a.ok && /NotSupportedError/.test(a.error)));
});

test("openBestSession : requiredFeatures ['webgpu'] est tenté en premier, et accepté si l'appareil le permet", async () => {
  const r = await openBestSession(fakeXR({ supported: { 'immersive-ar': true, inline: true }, grant: ['local'], webgpu: true }));
  assert.equal(r.mode, 'immersive-ar');
  assert.equal(r.webgpuRequis, true);
  assert.ok(r.enabled.includes('webgpu'));
  assert.deepEqual(r.attempts, [{ mode: 'immersive-ar', webgpuRequis: true, ok: true }]);
});

test("openBestSession : webgpu refusé partout → repli sans webgpu, les essais sont tous tracés", async () => {
  const r = await openBestSession(fakeXR({ supported: { 'immersive-ar': true, inline: true }, grant: ['local'], webgpu: false }));
  assert.equal(r.mode, 'immersive-ar');
  assert.equal(r.webgpuRequis, false);
  assert.deepEqual(r.attempts.map((a) => [a.mode, a.webgpuRequis, a.ok]), [
    ['immersive-ar', true, false], ['inline', true, false], ['immersive-ar', false, true],
  ]);
});

test("openBestSession : sur un PC sans immersive-ar, inline + webgpu est tenté", async () => {
  const r = await openBestSession(fakeXR({ supported: { inline: true }, webgpu: true }));
  assert.equal(r.mode, 'inline');
  assert.equal(r.webgpuRequis, true);
});

test('openBestSession : aucune session supportée, ou navigator.xr absent', async () => {
  const none = await openBestSession(fakeXR());
  assert.equal(none.mode, null);
  assert.deepEqual(none.attempts, []);
  assert.equal((await openBestSession(undefined)).error, 'navigator.xr absent');
});

test('openBestSession : dom-overlay seulement avec une racine', async () => {
  let init;
  const xr = { isSessionSupported: async (m) => m === 'immersive-ar', requestSession: async (_m, i) => { init = i; return { enabledFeatures: [] }; } };
  await openBestSession(xr);
  assert.ok(!init.optionalFeatures.includes('dom-overlay'));
  await openBestSession(xr, { domOverlayRoot: {} });
  assert.ok(init.optionalFeatures.includes('dom-overlay'));
  assert.deepEqual(init.domOverlay, { root: {} });
});

test('attachWebGPULayer : refus explicites, sans jamais utiliser WebGL', async () => {
  assert.match((await attachWebGPULayer(null)).reason, /pas de session/);
  assert.match((await attachWebGPULayer({ enabledFeatures: [] }, {})).reason, /XRGPUBinding absent/);
  assert.match((await attachWebGPULayer({ enabledFeatures: ['local'] }, { XRGPUBinding: class {} })).reason, /webgpu/);
});

test('attachWebGPULayer : crée la liaison, la couche de projection et l\'active', async () => {
  const calls = [];
  class Binding {
    constructor(session, device) { calls.push(['new', device.id]); }
    getPreferredColorFormat() { return 'bgra8unorm'; }
    createProjectionLayer(init) { calls.push(['layer', init.colorFormat]); return { kind: 'projection' }; }
  }
  const session = { enabledFeatures: ['webgpu'], updateRenderState: (s) => calls.push(['state', s.layers.length]) };
  const gpu = { requestAdapter: async (o) => { calls.push(['adapter', o.xrCompatible]); return { requestDevice: async () => ({ id: 'dev' }) }; } };
  const r = await attachWebGPULayer(session, { XRGPUBinding: Binding, gpu });
  assert.equal(r.ok, true);
  assert.deepEqual(calls, [['adapter', true], ['new', 'dev'], ['layer', 'bgra8unorm'], ['state', 1]]);
});

test('attachWebGPULayer : une erreur du navigateur est rapportée, pas propagée', async () => {
  class Binding { constructor() { throw Object.assign(new Error('InvalidState'), { name: 'InvalidStateError' }); } }
  const gpu = { requestAdapter: async () => ({ requestDevice: async () => ({}) }) };
  const r = await attachWebGPULayer({ enabledFeatures: ['webgpu'] }, { XRGPUBinding: Binding, gpu });
  assert.equal(r.ok, false);
  assert.match(r.reason, /InvalidStateError/);
});

test('tiltFromQuaternion : identité = aucune inclinaison ; rotation de 0,2 rad autour de Z', () => {
  const id = tiltFromQuaternion({ x: 0, y: 0, z: 0, w: 1 });
  assert.equal(id.roll, 0); assert.equal(id.pitch, 0);
  const a = 0.2;
  const t = tiltFromQuaternion({ x: 0, y: 0, z: Math.sin(a / 2), w: Math.cos(a / 2) });
  assert.ok(Math.abs(t.roll - a) < 1e-9);
});

test('catalogue : chaque feature a un rôle, et « webgpu » est en tête', () => {
  assert.equal(AR_FEATURES[0].id, 'webgpu');
  assert.ok(AR_FEATURES.every((f) => f.id && f.role));
});

test("openBestSession : l'inline de repli ne demande que « local » (inclinaison)", async () => {
  const r = await openBestSession(fakeXR({ supported: { inline: true }, webgpu: false }));
  assert.equal(r.mode, 'inline');
  assert.ok(r.features.filter((f) => f.id !== 'webgpu').every((f) => f.requested === (f.id === 'local')));
  assert.equal(r.features.find((f) => f.id === 'webgpu').requested, true);   // tentée en inline puis refusée
  const ar = await openBestSession(fakeXR({ supported: { 'immersive-ar': true }, grant: ['local'] }));
  assert.equal(ar.features.find((f) => f.id === 'local').requested, true);
  assert.equal(ar.features.find((f) => f.id === 'webgpu').requested, true);   // tentée (requise) puis refusée
  assert.equal(ar.features.find((f) => f.id === 'webgpu').granted, false);
});

test('attachWebGPULayer : partage le GPUDevice du miroir, sinon en crée un compatible XR', async () => {
  const session = { enabledFeatures: ['webgpu'], updateRenderState() {} };
  const own = { id: 'xr' }, mirror = { id: 'miroir' };
  let asked = 0;
  const gpu = { requestAdapter: async (o) => { asked++; assert.equal(o.xrCompatible, true); return { requestDevice: async () => own }; } };
  const binding = (accepts) => class {
    constructor(_s, d) { if (!accepts(d)) throw new Error('non compatible'); }
    getPreferredColorFormat() { return 'bgra8unorm'; }
    createProjectionLayer() { return {}; }
  };
  const a = await attachWebGPULayer(session, { XRGPUBinding: binding(() => true), gpu, device: mirror });
  assert.equal(a.device, mirror); assert.equal(asked, 0);
  const b = await attachWebGPULayer(session, { XRGPUBinding: binding((d) => d === own), gpu, device: mirror });
  assert.equal(b.ok, true); assert.equal(b.device, own); assert.equal(asked, 1);
});
