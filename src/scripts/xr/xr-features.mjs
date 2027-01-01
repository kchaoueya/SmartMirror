// WebXR Device API — détection des capacités, négociation de session et voie WebGPU.
// Aucun WebGL ici : le rendu XR passe uniquement par XRGPUBinding (WebXR/WebGPU Binding).
//
// Ce module ne touche pas au DOM : tout ce qui dépend du navigateur (navigator.xr, XRGPUBinding,
// navigator.gpu) est passé en paramètre, ce qui permet de le tester avec des objets simulés.

/** Features demandées en option pour une session immersive-ar. Une feature inconnue est ignorée. */
export const AR_FEATURES = [
  { id: 'webgpu',           role: "Rendu XR par WebGPU (XRGPUBinding) : condition pour recevoir des images XR sans WebGL" },
  { id: 'local',            role: "Espace de référence fixe dans la pièce (position et orientation suivies)" },
  { id: 'local-floor',      role: "Hauteur de l'appareil au-dessus du sol réel" },
  { id: 'plane-detection',  role: "Murs détectés : n'ancrer l'image que sur un vrai mur, pas sur un meuble" },
  { id: 'hit-test',         role: "Trouver le point du mur visé, où ancrer l'image" },
  { id: 'anchors',          role: "Garder l'image fixée au mur quand on se déplace" },
  { id: 'light-estimation', role: "Éclairage de la pièce, pour teinter le vêtement" },
  { id: 'depth-sensing',    role: "Carte de profondeur, pour masquer le vêtement derrière un objet" },
  { id: 'camera-access',    role: "Image de la caméra (détection du corps dans la session)" },
  { id: 'layers',           role: "Couches composées par le système (quad, cylindre) pour un affichage net" },
  { id: 'front-facing',     role: "Caméra frontale (« selfie ») : nécessaire pour un vrai miroir" },
  { id: 'dom-overlay',      role: "Interface HTML au-dessus de la session" },
];

const MODES = ['inline', 'immersive-ar', 'immersive-vr'];

/** Quels modes de session l'appareil accepte-t-il ? (isSessionSupported) */
export async function probeModes(xr) {
  const out = {};
  for (const m of MODES) {
    try { out[m] = Boolean(await xr?.isSessionSupported?.(m)); }
    catch { out[m] = false; }
  }
  return out;
}

/** Compare les features demandées à celles réellement activées. */
export function summarizeFeatures(requestedIds, enabledIds) {
  const enabled = new Set(enabledIds ?? []);
  return requestedIds.map((id) => ({ id, granted: enabled.has(id) }));
}

/**
 * Ouvre la meilleure session possible, dans cet ordre (chaque essai n'est fait que si le mode est supporté) :
 *   1. immersive-ar avec requiredFeatures: ['webgpu']  (+ toutes les autres features en option)
 *   2. inline       avec requiredFeatures: ['webgpu']
 *   3. immersive-ar sans webgpu (features en option seulement)
 *   4. inline simple
 * « webgpu » est REQUIS aux essais 1 et 2 : c'est la seule voie pour obtenir des images XR sans WebGL.
 * Si l'appareil le refuse, on replie sur 3 puis 4 pour que l'application reste utilisable.
 * `allow` restreint les modes essayés (le miroir n'ouvre que « inline » : une session immersive prend la caméra).
 * À appeler depuis un clic (règle du navigateur pour les sessions immersives).
 * @returns {Promise<{mode:'immersive-ar'|'inline'|null, session:object|null, webgpuRequis:boolean, enabled:string[],
 *   features:{id:string,granted:boolean}[], attempts:{mode:string, webgpuRequis:boolean, ok:boolean, error?:string}[], error?:string}>}
 */
export async function openBestSession(xr, { features = AR_FEATURES.map((f) => f.id), domOverlayRoot, allow = ['immersive-ar', 'inline'] } = {}) {
  const attempts = [];
  if (!xr) return { mode: null, session: null, webgpuRequis: false, enabled: [], features: [], attempts, error: 'navigator.xr absent' };
  const modes = await probeModes(xr);
  const others = features.filter((f) => f !== 'webgpu' && (f !== 'dom-overlay' || domOverlayRoot));
  const arInit = (withWebGPU) => {
    const init = withWebGPU ? { requiredFeatures: ['webgpu'], optionalFeatures: others } : { optionalFeatures: others };
    if (domOverlayRoot && features.includes('dom-overlay')) init.domOverlay = { root: domOverlayRoot };
    return init;
  };
  const plan = [
    ['immersive-ar', true, () => arInit(true)],
    ['inline', true, () => ({ requiredFeatures: ['webgpu'], optionalFeatures: ['local'] })],
    ['immersive-ar', false, () => arInit(false)],
    ['inline', false, () => ({ optionalFeatures: ['local'] })],
  ];
  for (const [mode, webgpuRequis, makeInit] of plan) {
    if (!modes[mode] || !allow.includes(mode)) continue;
    try {
      const init = makeInit();
      const session = await xr.requestSession(mode, init);
      const enabled = [...(session.enabledFeatures ?? [])];
      attempts.push({ mode, webgpuRequis, ok: true });
      // Features réellement demandées dans cet essai (inline : seulement « local », pour suivre l'orientation).
      const asked = new Set([...(init.requiredFeatures ?? []), ...(init.optionalFeatures ?? [])]);
      if (attempts.some((a) => a.webgpuRequis)) asked.add('webgpu');   // demandée puis refusée : affichée « non », pas « non demandée »
      const summary = summarizeFeatures(features, enabled).map((f) => ({ ...f, requested: asked.has(f.id) }));
      return { mode, session, webgpuRequis, enabled, features: summary, attempts };
    } catch (e) { attempts.push({ mode, webgpuRequis, ok: false, error: `${e.name}: ${e.message}` }); }
  }
  const last = attempts.at(-1);
  return { mode: null, session: null, webgpuRequis: false, enabled: [], features: summarizeFeatures(features, []), attempts, error: last?.error ?? 'aucune session supportée' };
}

/**
 * Relie une session XR à WebGPU : crée XRGPUBinding + une couche de projection, ce qui fait
 * arriver les images XR (sans couche, une session n'en reçoit aucune).
 * `device` : appareil GPU du miroir (Three.js), partagé avec la couche XR. Absent ou refusé : un second appareil est créé.
 * Nécessite la feature « webgpu » dans la session. Aucun XRWebGLLayer n'est jamais créé.
 * @returns {Promise<{ok:true, binding, layer, device}|{ok:false, reason:string}>}
 */
export async function attachWebGPULayer(session, { XRGPUBinding: Binding, gpu, device: shared } = {}) {
  if (!session) return { ok: false, reason: 'pas de session' };
  if (!Binding) return { ok: false, reason: "XRGPUBinding absent (drapeau #webxr-webgpu-binding et #webxr-projection-layers)" };
  if (!(session.enabledFeatures ?? []).includes('webgpu')) return { ok: false, reason: "feature « webgpu » non accordée par l'appareil" };
  try {
    let device = shared, binding = null;
    if (device) {
      // Un appareil AR réel peut refuser un GPUDevice dont l'adaptateur n'est pas xrCompatible : on en crée alors un.
      try { binding = new Binding(session, device); } catch { device = null; }
    }
    if (!device) {
      const adapter = await gpu.requestAdapter({ xrCompatible: true });
      if (!adapter) return { ok: false, reason: 'aucun adaptateur WebGPU compatible XR' };
      device = await adapter.requestDevice();
    }
    binding ??= new Binding(session, device);
    const layer = binding.createProjectionLayer({ colorFormat: binding.getPreferredColorFormat() });
    session.updateRenderState({ layers: [layer] });
    return { ok: true, binding, layer, device };
  } catch (e) { return { ok: false, reason: `${e.name}: ${e.message}` }; }
}

/**
 * Dessine une image de la couche XR : fond transparent, puis `draw` dans chaque vue (un œil = une vue).
 * @param {(pass:GPURenderPassEncoder, view:object, index:number) => void} [draw]
 */
export function renderXRLayer({ binding, layer, device }, views, draw) {
  const encoder = device.createCommandEncoder();
  for (const [i, view] of views.entries()) {
    const sub = binding.getViewSubImage(layer, view);
    const pass = encoder.beginRenderPass({
      colorAttachments: [{
        view: sub.colorTexture.createView(sub.getViewDescriptor()),
        loadOp: 'clear', storeOp: 'store', clearValue: { r: 0, g: 0, b: 0, a: 0 },
      }],
    });
    draw?.(pass, view, i);
    pass.end();
  }
  device.queue.submit([encoder.finish()]);
}

/** Roulis et tangage (radians) d'un quaternion d'orientation, comme utilisés par la compensation de tilt. */
export function tiltFromQuaternion({ x, y, z, w }) {
  return {
    roll: Math.atan2(2 * (w * z + x * y), 1 - 2 * (y * y + z * z)),
    pitch: Math.atan2(2 * (w * x + y * z), 1 - 2 * (x * x + y * y)),
  };
}
