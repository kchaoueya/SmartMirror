import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createXRController } from '../xr/xr-controller.mjs';

// Objets simulés : une session dont on déclenche les images à la main.
function world({ webgpu = true, mode = 'inline', features = [] } = {}) {
  const cbs = [];
  const submitted = [];
  const anchorSpace = {};
  const anchor = { anchorSpace };
  const hit = { createAnchor: async () => anchor };
  const session = {
    enabledFeatures: [...features, ...(webgpu ? ['webgpu'] : []), 'viewer'],
    addEventListener() {},
    updateRenderState() {},
    requestReferenceSpace: async (t) => ({ t }),
    requestHitTestSource: async () => ({}),
    requestAnimationFrame: (cb) => { cbs.push(cb); return cbs.length; },
    end: async () => {},
  };
  const xr = {
    isSessionSupported: async (m) => m === mode || m === 'inline',
    requestSession: async (m, init) => {
      if (init?.requiredFeatures?.includes('webgpu') && !webgpu) throw Object.assign(new Error('non supporté'), { name: 'NotSupportedError' });
      return session;
    },
  };
  class Binding {
    getPreferredColorFormat() { return 'bgra8unorm'; }
    createProjectionLayer() { return {}; }
    getViewSubImage() { return { colorTexture: { createView: () => ({}) }, getViewDescriptor: () => ({}) }; }
  }
  const device = { createCommandEncoder: () => ({ beginRenderPass: () => ({ end() {} }), finish: () => ({}) }), queue: { submit: (x) => submitted.push(x) } };
  const gpu = { requestAdapter: async () => ({ requestDevice: async () => device }) };
  const frame = (tracked = false) => ({
    getViewerPose: () => ({ transform: { orientation: { x: 0, y: 0, z: 0, w: 1 }, position: { x: 0, y: 0, z: 0 } }, views: [{}] }),
    getHitTestResults: () => [hit],
    trackedAnchors: { has: () => tracked },
    getPose: () => ({ transform: { position: { x: 0, y: -1.2, z: -0.5 } } }),
  });
  const tick = (f) => { const c = cbs.splice(0); c.forEach((cb) => cb(0, f)); };
  return { xr, gpu, Binding, frame, tick, submitted, cbs };
}

test('session inline avec webgpu : les images XR arrivent, la pose alimente onTilt, la couche est effacée en WebGPU', async () => {
  const w = world({ webgpu: true });
  const tilts = [];
  const ctl = createXRController({ xr: w.xr, gpu: w.gpu, Binding: w.Binding, onTilt: (r, p) => tilts.push([r, p]) });
  assert.equal(await ctl.start(), true);
  assert.equal(ctl.status.mode, 'inline');
  assert.equal(ctl.status.webgpuRequis, true);
  assert.equal(ctl.status.webgpuLayer, true);
  w.tick(w.frame()); w.tick(w.frame());
  assert.equal(ctl.status.frames, 2);
  assert.deepEqual(tilts, [[0, 0], [0, 0]]);
  assert.equal(w.submitted.length, 2);
});

test("webgpu refusé : le miroir continue, aucune image XR n'est attendue, la raison est donnée", async () => {
  const w = world({ webgpu: false });
  const ctl = createXRController({ xr: w.xr, gpu: w.gpu, Binding: w.Binding });
  assert.equal(await ctl.start(), true);
  assert.equal(ctl.status.webgpuRequis, false);
  assert.equal(ctl.status.webgpuLayer, false);
  assert.match(ctl.status.note, /pas d'images XR/);
});

test('immersive-ar : hit-test, ancre créée, puis distance viewer → ancre suivie', async () => {
  const w = world({ webgpu: true, mode: 'immersive-ar', features: ['hit-test', 'anchors'] });
  const ctl = createXRController({ xr: w.xr, gpu: w.gpu, Binding: w.Binding });
  assert.equal(await ctl.start({ immersive: true }), true);
  assert.equal(ctl.status.mode, 'immersive-ar');
  w.tick(w.frame());
  await new Promise((r) => setTimeout(r, 0));          // la promesse createAnchor se résout
  assert.equal(ctl.status.hitResults >= 1, true);
  assert.equal(ctl.status.anchors, 1);
  w.tick(w.frame(true));
  assert.ok(Math.abs(ctl.status.anchorDistance - Math.hypot(1.2, 0.5)) < 1e-9);
});

test('le miroir (inline) ne tente jamais immersive-ar', async () => {
  const asked = [];
  const w = world({ webgpu: true, mode: 'immersive-ar' });
  const xr = { isSessionSupported: w.xr.isSessionSupported, requestSession: async (m, i) => { asked.push(m); return w.xr.requestSession(m, i); } };
  const ctl = createXRController({ xr, gpu: w.gpu, Binding: w.Binding });
  await ctl.start();
  assert.deepEqual([...new Set(asked)], ['inline']);
});

test('navigator.xr absent : start renvoie false avec une raison', async () => {
  const ctl = createXRController({ xr: undefined, gpu: undefined, Binding: undefined });
  assert.equal(await ctl.start(), false);
  assert.match(ctl.status.note, /navigator\.xr absent/);
});
