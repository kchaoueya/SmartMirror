// Contrôleur WebXR du miroir : ouvre la session, la relie à WebGPU et exploite ses features à chaque image XR.
//  - Session « inline » (par défaut) : pose du viewer → compensation de l'inclinaison du miroir.
//  - Session « immersive-ar » : l'essayage (webcam + vêtement) est dessiné dans la couche XR, ancré à un mur :
//      hit-test         point du mur visé ;
//      plane-detection  seuls les vrais murs détectés sont acceptés, pas les meubles ;
//      anchors          l'image y reste fixée quand on se déplace ;
//      local-floor      hauteur de l'appareil au-dessus du sol ;
//      webgpu           dessin dans la couche de projection (XRGPUBinding), avec les matrices de chaque vue.
//    La boucle XR pilote alors toute l'application (onFrame) : sur un vrai appareil, celle de la page s'arrête.
// « webgpu » est demandé en feature REQUISE : c'est la condition pour que le navigateur livre des images XR sans WebGL.
// Aucun XRWebGLLayer n'est jamais créé. Si l'appareil refuse, le miroir continue sans données XR.
import { openBestSession, attachWebGPULayer, renderXRLayer, tiltFromQuaternion } from './xr-features.mjs';
import { createMirrorPanel } from './xr-mirror.mjs';
import { faceViewer, fillView, floorDistance, multiply4, onDetectedWall, viewGuide } from './xr-space.mjs';

/**
 * @param {object} opts
 * @param {(roll:number, pitch:number) => void} [opts.onTilt]  inclinaison à chaque image XR (radians)
 * @param {(status:object) => void} [opts.onStatus]  état de la session, environ 4 fois par seconde
 * @param {object} [opts.xr]  navigator.xr (injectable pour les tests)
 * @param {Function} [opts.Binding]  XRGPUBinding
 * @param {object} [opts.gpu]  navigator.gpu
 * @param {object} [opts.device]  GPUDevice du miroir, partagé avec la couche XR (un seul appareil GPU)
 * @param {() => void} [opts.onFrame]  étape de l'application, appelée à chaque image d'une session immersive
 * @param {() => {video:HTMLVideoElement, garment:GPUTexture, aspect:number}|null} [opts.source]  contenu du miroir
 * @param {Function} [opts.makePanel]  createMirrorPanel (remplaçable dans les tests)
 */
export function createXRController({ onTilt, onStatus, xr = globalThis.navigator?.xr, Binding = globalThis.XRGPUBinding, gpu = globalThis.navigator?.gpu, device,
  onFrame, source, makePanel = createMirrorPanel } = {}) {
  let session = null;
  let token = 0;   // invalide la boucle d'une session précédente
  let wantHang = false; // ancrer (ou recadrer) l'image dès qu'un mur est visé
  let lastDraw = -Infinity;
  const status = () => ({ active: false, mode: null, webgpuRequis: false, webgpuLayer: false, frames: 0, poseNull: 0,
    hitResults: 0, anchors: 0, anchorDistance: null, planes: 0, height: null,
    tracked: true, visibility: 'visible', guide: null, features: [], note: '' });
  let st = status();
  const emit = () => onStatus?.({ ...st });

  async function end() {
    const s = session; session = null; token++;
    if (s) await s.end().catch(() => {});
  }

  /** Recadre l'image sur le mur visé à la prochaine image XR. */
  function hang() { wantHang = true; }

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

    // « local » est fixe. Dans « viewer », attaché à l'appareil, la pose est toujours l'identité : aucune inclinaison mesurée.
    const space = await session.requestReferenceSpace('local').catch(() => null);
    const floor = ar && has('local-floor') ? await session.requestReferenceSpace('local-floor').catch(() => null) : null;
    const viewer = ar && has('hit-test') ? await session.requestReferenceSpace('viewer').catch(() => null) : null;
    let hitSource = null, panel = null;
    if (viewer) {
      try { hitSource = await session.requestHitTestSource({ space: viewer }); } // rayon : droit devant
      catch (e) { st.note += ` hit-test : ${e.name}`; }
    }
    if (ar && layer.ok && source) {
      // Les images du miroir sont sur le GPUDevice de Three.js : la couche XR doit utiliser le même.
      if (device && layer.device !== device) st.note += ' miroir XR : appareil GPU non partagé';
      else {
        try { panel = makePanel(layer.device, layer.binding.getPreferredColorFormat()); }
        catch (e) { st.note += ` miroir XR : ${e.message}`; }
      }
    }
    let anchor = null, anchoring = false, place = null, view0 = null; // place : point d'ancrage ; view0 : image par rapport à lui
    wantHang = ar;

    function updatePlace(frame, pose) {
      const hits = hitSource ? frame.getHitTestResults(hitSource) : [];
      st.hitResults += hits.length;
      if (wantHang && !anchoring && st.visibility === 'visible') {
        const planes = wallPlanes(frame);
        for (const hit of hits) {
          const m = hit.getPose(space)?.transform.matrix;
          if (!m || !onDetectedWall(m, planes)) continue; // ni sol, ni plafond, ni meuble
          wantHang = false;
          place = m;
          view0 = faceViewer(m, pose.transform.matrix);
          if (has('anchors') && hit.createAnchor) {
            anchoring = true;
            hit.createAnchor().then((a) => { anchor?.delete?.(); anchor = a; st.anchors++; }, () => { anchor?.delete?.(); anchor = null; }).finally(() => { anchoring = false; });
          }
          break;
        }
      }
      // L'ancre suit les corrections de l'appareil : sa pose remplace celle du hit-test.
      if (anchor && !anchoring && frame.trackedAnchors?.has(anchor)) place = frame.getPose(anchor.anchorSpace, space)?.transform.matrix ?? place;
    }

    /** Contour des plans détectés, dans l'espace de la session. */
    function wallPlanes(frame) {
      if (!has('plane-detection') || !frame.detectedPlanes) return [];
      st.planes = frame.detectedPlanes.size;
      return [...frame.detectedPlanes].map((p) => ({ matrix: frame.getPose(p.planeSpace, space)?.transform.matrix, polygon: p.polygon }))
        .filter((p) => p.matrix);
    }

    const loop = (_t, frame) => {
      if (token !== my || !session) return;
      session.requestAnimationFrame(loop);
      st.frames++;
      const pose = space && frame.getViewerPose(space);
      st.tracked = Boolean(pose);
      let draw;
      if (!pose) st.poseNull++;
      else if (!ar) {
        const t = tiltFromQuaternion(pose.transform.orientation);
        onTilt?.(t.roll, t.pitch);
      } else {
        st.height = floor ? frame.getViewerPose(floor)?.transform.position.y ?? st.height : null;
        updatePlace(frame, pose);
      }
      if (ar && panel) {
        onFrame?.();
        const content = source();
        if (pose && place && content && panel.update(content)) {
          const model = multiply4(place, view0.local);
          const [x, y, z] = model.subarray(12);
          st.anchorDistance = floorDistance({ x, y, z }, pose.transform.position);
          draw = (pass, view, i) => panel.draw(pass, view, i, { model, ...fillView(view.projectionMatrix, content.aspect, view0.distance) });
        }
        lastDraw = performance.now();
      }
      if (ar) st.guide = viewGuide({ distance: st.anchorDistance, tracked: st.tracked });
      if (pose && layer.ok) {
        try { renderXRLayer(layer, pose.views, draw); } catch (e) { st.note = `rendu XR : ${e.message}`; layer.ok = false; st.webgpuLayer = false; panel = null; }
      }
      if (st.frames % 15 === 1) emit();
    };
    session.addEventListener?.('end', () => { panel?.destroy?.(); panel = null; });
    session.requestAnimationFrame(loop);
    emit();
    return true;
  }

  return {
    start, end, hang,
    /** La session immersive affiche-t-elle le miroir en ce moment ? (sinon la page reprend la main) */
    get driving() { return Boolean(session) && performance.now() - lastDraw < 500; },
    get status() { return { ...st }; },
  };
}
