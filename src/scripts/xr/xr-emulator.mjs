// Appareil WebXR ÉMULÉ (IWER, Meta, licence MIT), chargé seulement avec ?xr=emulateur dans l'adresse.
// Sert à faire fonctionner la voie « WebXR + WebGPU » (XRGPUBinding) sur un PC sans appareil de réalité augmentée.
// Ce qui est émulé : la pose du viewer et la pièce (sol et mur, pour hit-test et ancres). Le rendu WebGPU, lui, est réel.
// Les modules WebGL d'IWER sont retirés par vite.config.mjs (iwerWebGPUOnly).
import { XRDevice } from 'iwer/lib/device/XRDevice.js';
import { metaQuest3 } from 'iwer/lib/device/configs/headset/meta.js';

const EYE_HEIGHT = 1.6;  // m
const WALL_Z = -2;       // m : mur face au viewer

/**
 * Rayon → point touché le plus proche dans la pièce simulée (sol y = 0, mur z = WALL_Z).
 * @param {ArrayLike<number>} m  matrice 4×4 (colonnes) du rayon : origine = translation, direction = −Z
 * @returns {Float32Array[]}  0 ou 1 matrice de pose
 */
export function hitRoom(m) {
  const o = [m[12], m[13], m[14]];
  const d = [-m[8], -m[9], -m[10]];
  const hits = [];
  if (d[1] < -1e-4) hits.push(-o[1] / d[1]);
  if (d[2] < -1e-4) hits.push((WALL_Z - o[2]) / d[2]);
  const t = Math.min(...hits.filter((x) => x > 0));
  if (!Number.isFinite(t)) return [];
  return [new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, o[0] + t * d[0], o[1] + t * d[1], o[2] + t * d[2], 1])];
}

/** Pièce simulée, au format attendu par IWER (installSEM). Rien n'est dessiné : le miroir reste visible. */
class SimulatedRoom {
  environmentCanvas = document.createElement('canvas');
  trackedPlanes = new Set();
  trackedMeshes = new Set();
  render() {}
  computeHitTestResults(matrix) { return hitRoom(matrix); }
}

/** Remplace navigator.xr et XRGPUBinding par l'appareil émulé. À appeler avant createRenderer. */
export function installXREmulator() {
  const device = new XRDevice({
    ...metaQuest3,
    supportedFeatures: ['viewer', 'local', 'local-floor', 'hit-test', 'anchors'],
    userAgent: navigator.userAgent, // on garde l'identité réelle du navigateur
  });
  device.installRuntime({ forceInstall: true }); // Chrome a déjà un navigator.xr natif
  device.installSEM(SimulatedRoom);
  device.stereoEnabled = false;
  device.position.set(0, EYE_HEIGHT, 0);
  // La couche XR est transparente et placée au-dessus de la page : les boutons du miroir doivent rester cliquables.
  device.canvasContainer.style.pointerEvents = 'none';
  return device;
}
