// Propriétaire : Salma — labo WebXR : ouverture d'une session immersive pour UNE fonctionnalité.
//
// Rendu : Three.js en WebGL (WebGLRenderer + renderer.xr). L'application, elle, dessine en WebGPU ; mais
// WebXR ne sait pas encore afficher une session immersive avec WebGPU de façon standard (XRGPUBinding est
// expérimental) : ce labo utilise donc WebGL, uniquement pour tester les fonctionnalités.
import { addDefaultLights } from './helpers.mjs';

/** Premier mode de session pris en charge parmi ceux demandés (ex. ['immersive-ar', 'immersive-vr']). */
export async function pickMode(modes) {
  if (!navigator.xr) return null;
  for (const m of modes) {
    if (await navigator.xr.isSessionSupported(m).catch(() => false)) return m;
  }
  return null;
}

/**
 * Ouvre la session, prépare Three.js et lance la boucle de la fonctionnalité.
 * @param {typeof import('three')} THREE
 * @param {object} feature  un module de features/ (voir features/index.mjs)
 * @param {{overlay: HTMLElement, canvas: HTMLCanvasElement, info(t:string):void, log(t:string, level?:string):void,
 *          addButton(label:string, fn:Function):HTMLButtonElement, markerWidthMeters():number, ended():void}} ui
 * @returns {Promise<XRSession>}
 */
export async function runFeature(THREE, feature, ui) {
  const mode = await pickMode(feature.modes);
  if (!mode) throw new Error(`aucun mode pris en charge parmi : ${feature.modes.join(', ')}`);

  const required = feature.required ?? [];
  // dom-overlay est toujours demandé en option : sans lui, on ne voit aucun texte pendant la session.
  const optional = [...new Set([...(feature.optional ?? []), 'dom-overlay'])].filter((f) => !required.includes(f));
  const init = {
    requiredFeatures: required,
    optionalFeatures: optional,
    domOverlay: { root: ui.overlay },
    ...((await feature.prepare?.(ui)) ?? {}),
  };
  ui.log(`Demande de session ${mode} — obligatoires : [${required.join(', ')}], optionnelles : [${optional.join(', ')}]`);
  const session = await navigator.xr.requestSession(mode, init); // refusée si une fonctionnalité obligatoire manque

  const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
  renderer.setPixelRatio(window.devicePixelRatio);
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType(feature.space ?? 'local'); // origine = position du téléphone au départ
  renderer.domElement.style.display = 'none'; // en session immersive, c'est le navigateur qui affiche l'image
  document.body.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(70, window.innerWidth / window.innerHeight, 0.01, 50);
  if (!feature.ownLights) addDefaultLights(THREE, scene);

  await renderer.xr.setSession(session);
  const ctx = {
    THREE, session, renderer, scene, camera, mode,
    refSpace: renderer.xr.getReferenceSpace(),
    info: ui.info, log: ui.log, overlay: ui.overlay, canvas: ui.canvas, addButton: ui.addButton,
  };
  const enabled = session.enabledFeatures;
  ui.log(`Session ouverte. Fonctionnalités activées : ${enabled ? `[${enabled.join(', ')}]` : '(liste non fournie par ce navigateur)'}`
    + ` · overlay : ${session.domOverlayState?.type ?? 'non'}`);

  try {
    await feature.start?.(ctx);
  } catch (e) {
    ui.log(`Erreur au démarrage de « ${feature.id} » : ${e.message}`, 'error');
  }

  let lastError = '';
  renderer.setAnimationLoop((time, frame) => {
    if (frame) {
      try {
        feature.frame?.(ctx, frame, time);
      } catch (e) {
        if (e.message !== lastError) ui.log(`Erreur pendant la session : ${e.message}`, 'error'); // une seule fois par message
        lastError = e.message;
      }
    }
    renderer.render(scene, camera);
  });

  session.addEventListener('end', () => {
    renderer.setAnimationLoop(null);
    try { feature.end?.(ctx); } catch { /* session déjà fermée */ }
    renderer.dispose();
    renderer.domElement.remove();
    ui.log(`Session « ${feature.id} » fermée.`);
    ui.ended();
  });
  return session;
}
