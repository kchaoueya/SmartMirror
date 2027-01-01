// Contrôleur WebXR du miroir : ouvre la session, la relie à WebGPU et exploite ses features à chaque image XR.
//  - Session « inline » (par défaut) : pose du viewer → compensation de l'inclinaison du miroir.
//  - Session « immersive-ar » : en plus, mesure de l'espace devant le miroir (rien n'est dessiné sur la vidéo) :
//      local-floor      hauteur du miroir → direction du rayon qui vise le sol à 2 m ;
//      hit-test         point du sol touché par ce rayon ;
//      anchors          ce point reste fixé à la pièce : sa distance suit les déplacements du miroir ;
//      plane-detection  distance du mur d'en face : y a-t-il assez de place ?
// « webgpu » est demandé en feature REQUISE : c'est la condition pour que le navigateur livre des images XR sans WebGL.
// Aucun XRWebGLLayer n'est jamais créé. Si l'appareil refuse, le miroir continue sans données XR.
import { openBestSession, attachWebGPULayer, clearXRLayer, tiltFromQuaternion } from './xr-features.mjs';
import { floorAim, floorDistance, isFloor, spaceGuide, wallAhead } from './xr-space.mjs';

const DEFAULT_HEIGHT = 1.4; // m : hauteur supposée du miroir sans « local-floor »

/**
 * @param {object} opts
 * @param {(roll:number, pitch:number) => void} [opts.onTilt]  inclinaison à chaque image XR (radians)
 * @param {(status:object) => void} [opts.onStatus]  état de la session, environ 4 fois par seconde
 * @param {object} [opts.xr]  navigator.xr (injectable pour les tests)
 * @param {Function} [opts.Binding]  XRGPUBinding
 * @param {object} [opts.gpu]  navigator.gpu
 * @param {object} [opts.device]  GPUDevice du miroir, partagé avec la couche XR (un seul appareil GPU)
 * @param {Function} [opts.Ray]  XRRay (direction du hit-test)
 */
export function createXRController({ onTilt, onStatus, xr = globalThis.navigator?.xr, Binding = globalThis.XRGPUBinding, gpu = globalThis.navigator?.gpu, device,
  Ray = globalThis.XRRay } = {}) {
  let session = null;
  let token = 0;   // invalide la boucle d'une session précédente
  const status = () => ({ active: false, mode: null, webgpuRequis: false, webgpuLayer: false, frames: 0, poseNull: 0,
    hitResults: 0, anchors: 0, anchorDistance: null, planes: 0, wallDistance: null, height: null,
    tracked: true, visibility: 'visible', guide: null, features: [], note: '' });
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
    const ar = r.mode === 'immersive-ar';
    const has = (f) => r.enabled.includes(f);
    st.active = true; st.mode = r.mode; st.webgpuRequis = r.webgpuRequis;
    st.features = r.enabled;
    session.addEventListener?.('end', () => { if (token === my) { session = null; st.active = false; emit(); } });
    session.addEventListener?.('visibilitychange', () => { st.visibility = session?.visibilityState ?? 'hidden'; emit(); });

    const layer = await attachWebGPULayer(session, { XRGPUBinding: Binding, gpu, device });
    st.webgpuLayer = layer.ok;
    st.note = layer.ok ? '' : `pas d'images XR : ${layer.reason}`;

    const space = await session.requestReferenceSpace(ar ? 'local' : 'viewer').catch(() => null);
    const floor = ar && has('local-floor') ? await session.requestReferenceSpace('local-floor').catch(() => null) : null;
    const viewer = ar && has('hit-test') ? await session.requestReferenceSpace('viewer').catch(() => null) : null;
    // Rayon de hit-test : redemandé quand la hauteur du miroir change, pour viser toujours le sol à 2 m.
    let hitSource = null, hitHeight = null, hitBusy = false;
    function aim(height) {
      if (!viewer || hitBusy || (hitHeight !== null && Math.abs(height - hitHeight) < 0.1)) return;
      hitBusy = true; hitHeight = height;
      const offsetRay = Ray ? new Ray({ x: 0, y: 0, z: 0, w: 1 }, { ...floorAim(height), w: 0 }) : undefined;
      session.requestHitTestSource({ space: viewer, ...(offsetRay && { offsetRay }) }).then(
        (s) => { if (token !== my) return s.cancel?.(); hitSource?.cancel?.(); hitSource = s; },
        (e) => { st.note += ` hit-test : ${e.name}`; },
      ).finally(() => { hitBusy = false; });
    }

    let anchor = null, anchoring = false;

    function measureSpace(frame, pose) {
      st.height = floor ? frame.getViewerPose(floor)?.transform.position.y ?? st.height : null;
      aim(st.height > 0.3 ? st.height : DEFAULT_HEIGHT);

      const hits = hitSource ? frame.getHitTestResults(hitSource) : [];
      st.hitResults += hits.length;
      if (!anchor && !anchoring && has('anchors') && st.visibility === 'visible') {
        const hit = hits.find((h) => { const p = h.getPose(space)?.transform; return p && isFloor(p.matrix); }); // ni mur ni table
        if (hit) {
          anchoring = true;
          hit.createAnchor().then((a) => { anchor = a; st.anchors++; }, () => {}).finally(() => { anchoring = false; });
        }
      }
      if (anchor && frame.trackedAnchors?.has(anchor)) {
        const p = frame.getPose(anchor.anchorSpace, space)?.transform.position;
        if (p) st.anchorDistance = floorDistance(p, pose.transform.position);
      }

      if (has('plane-detection') && frame.detectedPlanes) {
        st.planes = frame.detectedPlanes.size;
        const walls = [...frame.detectedPlanes].map((pl) => frame.getPose(pl.planeSpace, space)?.transform.matrix)
          .map((m) => (m ? wallAhead(pose.transform.matrix, m) : null)).filter((d) => d !== null);
        st.wallDistance = walls.length ? Math.min(...walls) : null;
      }
    }

    const loop = (_t, frame) => {
      if (token !== my || !session) return;
      session.requestAnimationFrame(loop);
      st.frames++;
      const pose = space && frame.getViewerPose(space);
      st.tracked = Boolean(pose);
      if (!pose) st.poseNull++;
      else {
        const t = tiltFromQuaternion(pose.transform.orientation);
        onTilt?.(t.roll, t.pitch);
        if (ar) measureSpace(frame, pose);
      }
      if (ar) st.guide = spaceGuide({ wall: st.wallDistance, tracked: st.tracked });
      if (pose && layer.ok) {
        try { clearXRLayer(layer, pose.views); } catch (e) { st.note = `rendu XR : ${e.message}`; layer.ok = false; st.webgpuLayer = false; }
      }
      if (st.frames % 15 === 1) emit();
    };
    session.requestAnimationFrame(loop);
    emit();
    return true;
  }

  return { start, end, get status() { return { ...st }; } };
}
