// Propriétaire : Tasnim — S1 (F09), S2 (redimensionnement), S6 (WebXR inline)
import * as THREE from 'three/webgpu';
import { createXRController } from '../xr/xr-controller.mjs';

/**
 * @param {HTMLCanvasElement} canvas
 * @param {HTMLVideoElement} [video]  webcam, montrée dans le miroir de la session XR immersive
 * @returns {Promise<{renderer, scene, camera, backend: string,
 *   resize(w,h):void, render():void,
 *   startXRSession(root?:HTMLElement):Promise<boolean>,
 *   endXRSession():Promise<void>}>}
 */
export async function createRenderer(canvas, video = null) {
  if (!navigator.gpu) {
    const err = new Error("WebGPU n'est pas disponible sur ce navigateur.");
    err.code = 'webgpu-unavailable';
    throw err;
  }

  // Sans adaptateur WebGPU, Three.js se replierait tout seul sur WebGL : on s'arrête avant.
  if (!await navigator.gpu.requestAdapter()) {
    const err = new Error('Aucun adaptateur WebGPU disponible.');
    err.code = 'webgpu-unavailable';
    throw err;
  }

  const renderer = new THREE.WebGPURenderer({ canvas, alpha: true, antialias: true, forceWebGL: false });
  await renderer.init();

  if (!renderer.backend?.isWebGPUBackend) {
    const err = new Error("Le backend WebGPU n'a pas pu être activé (repli WebGL détecté).");
    err.code = 'webgpu-unavailable';
    throw err;
  }

  const backend = renderer.backend.constructor.name;
  renderer.setClearColor(0x000000, 0);
  renderer.setPixelRatio(window.devicePixelRatio);

  // Three.js XR désactivé : la session WebXR est gérée par xr-controller.mjs (XRGPUBinding, WebGPU uniquement).
  renderer.xr.enabled = false;

  const scene = new THREE.Scene();

  // Caméra orthographique en pixels : y_scène = -y_écran (0 en haut, -h en bas)
  const camera = new THREE.OrthographicCamera(0, 640, 0, -480, -10, 10);
  camera.position.z = 1;
  // updateStyle = false partout : la taille AFFICHÉE du canvas reste celle du CSS (100 % de #stage).
  // Avec true, Three.js écrit style.width/height en pixels : le canvas restait figé à sa première taille
  // et le bas du vêtement était coupé dès que la zone vidéo s'agrandissait.
  renderer.setSize(640, 480, false);
  let sizeW = 640, sizeH = 480;

  function resize(w, h) {
    renderer.setSize(w, h, false);
    sizeW = w;
    sizeH = h;
    camera.right = w;
    camera.bottom = -h;
    camera.updateProjectionMatrix();
  }

  // setAnimationLoop remplace requestAnimationFrame : WebXR l'exige pour recevoir le XRFrame.
  // Il fonctionne aussi hors session XR (comportement identique à rAF).
  renderer.setAnimationLoop((time, frame) => {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    // Comparaison en pixels CSS (canvas.width, lui, est multiplié par devicePixelRatio).
    if (w > 0 && h > 0 && (w !== sizeW || h !== sizeH)) resize(w, h);
    if (!xr.driving) renderer.render(scene, camera); // session immersive : le vêtement est dessiné dans la couche XR
  });

  // render() est conservé pour la compatibilité avec main.js (Eya peut retirer ctx.gfx.render()).
  function render() {}

  // Session WebXR du miroir : voir scripts/xr/xr-controller.mjs (webgpu requis, couche XRGPUBinding, pose, image ancrée au mur).
  let onTiltCb = null;
  let onFrameCb = null;

  // Vêtement dessiné dans une texture (et non sur le canvas de la page), pour le miroir de la couche XR.
  let garmentTarget = null;
  function mirrorSource() {
    if (!video) return null;
    const ratio = renderer.getPixelRatio();
    const w = Math.round(sizeW * ratio), h = Math.round(sizeH * ratio);
    garmentTarget ??= new THREE.RenderTarget(w, h, { samples: 4 });
    if (garmentTarget.width !== w || garmentTarget.height !== h) garmentTarget.setSize(w, h);
    renderer.setRenderTarget(garmentTarget);
    renderer.render(scene, camera);
    renderer.setRenderTarget(null);
    return { video, garment: renderer.backend.get(garmentTarget.texture).texture, aspect: sizeW / sizeH };
  }

  const xr = createXRController({
    device: renderer.backend.device, // la couche XR partage l'appareil GPU de Three.js
    onTilt: (roll, pitch) => onTiltCb?.(roll, pitch),
    onFrame: () => onFrameCb?.(),
    source: mirrorSource,
    onStatus: (s) => { xrStatus = s; },
  });
  let xrStatus = xr.status;

  /**
   * Ouvre la session WebXR « inline » du miroir (WebXR Device API, sans plein écran).
   * @param {(roll:number, pitch:number) => void} [onOrientation]  inclinaison du device en radians à chaque image XR
   *   (roll = axe Z, pitch = axe X), utilisée par main.mjs pour compenser le mouvement du téléphone.
   * @param {{immersive?:boolean, onFrame?:() => void}} [opts]  immersive : session immersive-ar (appareil émulé, qui refuse webgpu en inline)
   *   onFrame : étape de l'application, appelée à chaque image XR d'une session immersive
   * @returns {Promise<boolean>}  true = session ouverte, false = non supporté (repli sans XR)
   */
  async function startXRSession(onOrientation, { immersive = false, onFrame } = {}) {
    onTiltCb = onOrientation ?? null;
    onFrameCb = onFrame ?? null;
    const ok = await xr.start({ immersive });
    console.info(ok
      ? `[XR] Session ${xr.status.mode} ouverte — webgpu ${xr.status.webgpuLayer ? 'actif (images XR reçues)' : 'non accordé : pas d\'images XR'}`
      : `[XR] Session non démarrée : ${xr.status.note}`);
    return ok;
  }

  /** Bascule sur une session immersive-ar (clic requis) ; le miroir quitte alors l'écran jusqu'à la fin de la session. */
  async function startImmersiveSession() {
    const ok = await xr.start({ immersive: true });
    if (!ok) await xr.start();   // repli : on garde la session inline
    return ok;
  }

  /** Ferme proprement la session WebXR active et libère les ressources. */
  async function endXRSession() {
    await xr.end();
    console.info('[XR] Session fermée');
  }

  return { renderer, scene, camera, backend, resize, render, startXRSession, startImmersiveSession, endXRSession, reframe: xr.hang, xrDriving: () => xr.driving, xrStatus: () => xrStatus };
}

export { THREE };
