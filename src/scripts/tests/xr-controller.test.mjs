import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createXRController } from '../xr/xr-controller.mjs';

// Objets simulés : une session dont on déclenche les images à la main.
function world({ webgpu = true, mode = 'inline', features = [], hitNormalY = 0 } = {}) {
  const cbs = [];
  const submitted = [];
  const anchorSpace = {};
  const anchor = { anchorSpace };
  const at = (x, y, z, ny = 1) => ({ position: { x, y, z }, matrix: [1, 0, 0, 0, 0, ny, 1 - ny, 0, 0, 0, 1, 0, x, y, z, 1] });
  const hit = { createAnchor: async () => anchor, getPose: () => ({ transform: at(0, 1.5, -2.5, hitNormalY) }) };
  const session = {
    enabledFeatures: [...features, ...(webgpu ? ['webgpu'] : []), 'viewer'],
    visibilityState: 'visible',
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
    getViewerPose: () => ({ transform: { orientation: { x: 0, y: 0, z: 0, w: 1 }, position: { x: 0, y: 1.5, z: 0 }, matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 1.5, 0, 1] }, views: [{ projectionMatrix: [1, 0, 0, 0, 0, 1] }] }),
    getHitTestResults: () => [hit],
    trackedAnchors: { has: () => tracked },
    getPose: () => ({ transform: at(0, 1.5, -2.52, 0) }),
    detectedPlanes: new Set([{ planeSpace: {}, polygon: [[-2, -1.4], [2, -1.4], [2, 1.4], [-2, 1.4]].map(([x, z]) => ({ x, z })) }]),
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

const settle = () => new Promise((r) => setTimeout(r, 0));
const AR = { webgpu: true, mode: 'immersive-ar', features: ['hit-test', 'anchors', 'plane-detection'] };
const source = () => ({ video: {}, garment: {}, aspect: 1 });

test('immersive-ar : image ancrée au mur visé, puis dessiné dans la couche XR', async () => {
  const w = world(AR);
  const drawn = []; let steps = 0;
  const makePanel = () => ({ update: () => true, draw: (_pass, _view, i, hung) => drawn.push([i, hung]) });
  const ctl = createXRController({ xr: w.xr, gpu: w.gpu, Binding: w.Binding, source, makePanel, onFrame: () => steps++ });
  assert.equal(await ctl.start({ immersive: true }), true);
  assert.equal(ctl.status.mode, 'immersive-ar');
  w.tick(w.frame()); await settle();
  assert.equal(ctl.status.anchors, 1);
  assert.ok(Math.abs(drawn[0][1].halfH - 2.5 * 1.005) < 1e-5); // l'image remplit la vue
  w.tick(w.frame(true));
  const [view, hung] = drawn.at(-1);
  assert.equal(view, 0);
  assert.ok(Math.abs(hung.model[14] + 2.52) < 1e-5);     // l'ancre suivie remplace le point de hit-test
  assert.ok(Math.abs(ctl.status.anchorDistance - 2.52) < 1e-5);
  assert.match(ctl.status.guide.text, /ancrée au mur/);
  assert.equal(steps, 2);                               // l'application avance avec la boucle XR
  assert.equal(ctl.driving, true);
  await ctl.end();
  assert.equal(ctl.driving, false);
});

test('une seule ancre tant qu\'on ne redemande pas ; hang() en pose une nouvelle ; jamais sur le sol', async () => {
  for (const [hitNormalY, first, second] of [[0, 1, 2], [1, 0, 0]]) {
    const w = world({ ...AR, hitNormalY });
    const ctl = createXRController({ xr: w.xr, gpu: w.gpu, Binding: w.Binding });
    await ctl.start({ immersive: true });
    for (let i = 0; i < 3; i++) { w.tick(w.frame()); await settle(); }
    assert.ok(ctl.status.hitResults > 0);
    assert.equal(ctl.status.anchors, first);
    ctl.hang(); w.tick(w.frame()); await settle();
    assert.equal(ctl.status.anchors, second);
  }
});

test('couche XR sur un autre appareil GPU : pas de miroir XR, la page garde la main', async () => {
  const w = world(AR);
  const panels = [];
  const ctl = createXRController({ xr: w.xr, gpu: w.gpu, Binding: class { constructor() { throw new Error('appareil refusé'); } }, device: {}, source, makePanel: () => panels.push(1) });
  await ctl.start({ immersive: true });
  w.tick(w.frame());
  assert.equal(panels.length, 0);
  assert.equal(ctl.driving, false);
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
