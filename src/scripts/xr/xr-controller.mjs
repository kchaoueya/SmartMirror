// Contrôleur WebXR du miroir : ouvre la session, la relie à WebGPU et fournit la pose à la boucle de rendu.
//  - Session « inline » (par défaut) : pose du viewer → compensation de l'inclinaison du miroir.
//  - Session « immersive-ar » (sur demande) : en plus, hit-test (point du sol visé) et ancre (repère fixe dans la pièce).
// « webgpu » est demandé en feature REQUISE : c'est la condition pour que le navigateur livre des images XR sans WebGL.
// Aucun XRWebGLLayer n'est jamais créé. Si l'appareil refuse, le miroir continue sans données XR.
import { openBestSession, attachWebGPULayer, clearXRLayer, tiltFromQuaternion } from './xr-features.mjs';

/**
 * @param {object} opts
 * @param {(roll:number, pitch:number) => void} [opts.onTilt]  inclinaison à chaque image XR (radians)
 * @param {(status:object) => void} [opts.onStatus]  état de la session, environ 4 fois par seconde
 * @param {object} [opts.xr]  navigator.xr (injectable pour les tests)
 * @param {Function} [opts.Binding]  XRGPUBinding
 * @param {object} [opts.gpu]  navigator.gpu
 * @param {object} [opts.device]  GPUDevice du miroir, partagé avec la couche XR (un seul appareil GPU)
 */
export function createXRController({ onTilt, onStatus, xr = globalThis.navigator?.xr, Binding = globalThis.XRGPUBinding, gpu = globalThis.navigator?.gpu, device } = {}) {
  let session = null;
  let token = 0;   // invalide la boucle d'une session précédente
  const status = () => ({ active: false, mode: null, webgpuRequis: false, webgpuLayer: false, frames: 0, poseNull: 0,
    hitResults: 0, anchors: 0, anchorDistance: null, features: [], note: '' });
  let st = status();
  const emit = () => onStatus?.({ ...st });

  async function end() {
    const s = session; session = null; token++;
    if (s) await s.end().catch(() => {});
  }

  /**
   * @param {{immersive?:boolean}} [opts]  immersive : tente immersive-ar (clic de l'utilisateur requis)
   * @returns {Promise<boolean>}  true si une session est ouverte
   */
  async function start({ immersive = false } = {}) {
    await end();
    st = status();
    const r = await openBestSession(xr, { allow: immersive ? ['immersive-ar', 'inline'] : ['inline'] });
    if (!r.session) { st.note = r.error ?? 'session refusée'; emit(); return false; }
    const my = ++token;
    session = r.session;
    st.active = true; st.mode = r.mode; st.webgpuRequis = r.webgpuRequis;
    st.features = r.enabled;
    session.addEventListener?.('end', () => { if (token === my) { session = null; st.active = false; emit(); } });

    const layer = await attachWebGPULayer(session, { XRGPUBinding: Binding, gpu, device });
    st.webgpuLayer = layer.ok;
    st.note = layer.ok ? '' : `pas d'images XR : ${layer.reason}`;

    const space = await session.requestReferenceSpace(r.mode === 'immersive-ar' ? 'local' : 'viewer').catch(() => null);
    let hitSource = null, anchor = null;
    if (r.mode === 'immersive-ar' && r.enabled.includes('hit-test')) {
      try { hitSource = await session.requestHitTestSource({ space: await session.requestReferenceSpace('viewer') }); }
      catch (e) { st.note += ` hit-test : ${e.name}`; }
    }
    const canAnchor = r.enabled.includes('anchors');

    const loop = (_t, frame) => {
      if (token !== my || !session) return;
      session.requestAnimationFrame(loop);
      st.frames++;
      const pose = space && frame.getViewerPose(space);
      if (!pose) st.poseNull++;
      else {
        const t = tiltFromQuaternion(pose.transform.orientation);
        onTilt?.(t.roll, t.pitch);
        if (layer.ok) { try { clearXRLayer(layer, pose.views); } catch (e) { st.note = `rendu XR : ${e.message}`; layer.ok = false; st.webgpuLayer = false; } }
      }
      if (hitSource) {
        const res = frame.getHitTestResults(hitSource);
        st.hitResults += res.length;
        // Première position touchée : on l'ancre, puis on suit la distance viewer → ancre.
        if (res[0] && canAnchor && !anchor) {
          anchor = 'pending';
          res[0].createAnchor().then((a) => { anchor = a; st.anchors++; }, () => { anchor = null; });
        }
      }
      if (anchor && anchor !== 'pending' && pose && frame.trackedAnchors?.has(anchor)) {
        const p = frame.getPose(anchor.anchorSpace, space)?.transform.position;
        const v = pose.transform.position;
        if (p) st.anchorDistance = Math.hypot(p.x - v.x, p.y - v.y, p.z - v.z);
      }
      if (st.frames % 15 === 1) emit();
    };
    session.requestAnimationFrame(loop);
    emit();
    return true;
  }

  return { start, end, get status() { return { ...st }; } };
}
