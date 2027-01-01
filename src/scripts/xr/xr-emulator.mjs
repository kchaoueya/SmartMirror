// Appareil WebXR ÉMULÉ (IWER, Meta, licence MIT), chargé seulement avec ?xr=emulateur dans l'adresse.
// Sert à faire fonctionner la voie « WebXR + WebGPU » (XRGPUBinding) sur un PC sans appareil de réalité augmentée.
// Ce qui est émulé : la pose du viewer et la pièce (sol et mur, pour hit-test, ancres et plans). Le rendu WebGPU, lui, est réel.
// Les modules WebGL d'IWER sont retirés par vite.config.mjs (iwerWebGPUOnly).
import { XRDevice } from 'iwer/lib/device/XRDevice.js';
import { metaQuest3 } from 'iwer/lib/device/configs/headset/meta.js';
import { NativePlane } from 'iwer/lib/planes/XRPlane.js';
import { XRRigidTransform } from 'iwer/lib/primitives/XRRigidTransform.js';

const EYE_HEIGHT = 1.6;  // m
const WALL_Z = -3;       // m : mur face au viewer
const HALF = 2.5;        // m : demi-largeur du sol et du mur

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

/** Sol et mur, pour la feature « plane-detection » (axe Y du plan = normale). */
function roomPlanes() {
  const square = [[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => ({ x: x * HALF, y: 0, z: z * HALF }));
  const quarter = Math.SQRT1_2;
  return new Set([
    new NativePlane(new XRRigidTransform({ x: 0, y: 0, z: 0 }), square, 'floor'),
    new NativePlane(new XRRigidTransform({ x: 0, y: HALF, z: WALL_Z }, { x: quarter, y: 0, z: 0, w: quarter }), square, 'wall'),
  ]);
}

/** Pièce simulée, au format attendu par IWER (installSEM). Elle n'est pas dessinée : le miroir reste visible. */
class SimulatedRoom {
  environmentCanvas = document.createElement('canvas');
  trackedPlanes = roomPlanes();
  trackedMeshes = new Set();
  constructor(device) {
    this.container = device.canvasContainer;
    this.environmentCanvas.style.display = 'none'; // canvas vide : il décalerait la couche XR
  }
  /** Appelée à chaque image XR : garde la couche XR exactement sur la zone vidéo du miroir, pas sur toute la page. */
  render() {
    const r = document.getElementById('stage')?.getBoundingClientRect();
    if (!r?.width) return;
    Object.assign(this.container.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px` });
  }
  computeHitTestResults(matrix) { return hitRoom(matrix); }
}

const turn = (axis, angle) => { const q = { x: 0, y: 0, z: 0, w: Math.cos(angle / 2) }; q[axis] = Math.sin(angle / 2); return q; };
const times = (a, b) => ({
  w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
  y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
  z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
});

/** Orientation de l'appareil (degrés) : tourner (yaw), puis pencher (pitch), puis incliner (roll). */
export function orientation({ yaw = 0, pitch = 0, roll = 0 }) {
  const rad = Math.PI / 180;
  return times(times(turn('y', yaw * rad), turn('x', pitch * rad)), turn('z', roll * rad));
}

/**
 * Remplace navigator.xr et XRGPUBinding par l'appareil émulé. À appeler avant createRenderer.
 * @returns {{move(pose:{forward:number, height:number, yaw:number, pitch:number, roll:number}):void}}
 */
export function installXREmulator() {
  const device = new XRDevice({
    ...metaQuest3,
    supportedFeatures: ['viewer', 'local', 'local-floor', 'hit-test', 'anchors', 'plane-detection'],
    userAgent: navigator.userAgent, // on garde l'identité réelle du navigateur
  });
  device.installRuntime({ forceInstall: true }); // Chrome a déjà un navigator.xr natif
  device.installSEM(SimulatedRoom);
  device.stereoEnabled = false;
  device.position.set(0, EYE_HEIGHT, 0);
  // La couche XR est transparente et placée au-dessus de la page : les boutons du miroir doivent rester cliquables.
  device.canvasContainer.style.pointerEvents = 'none';
  return {
    move({ forward, height, ...angles }) {
      device.position.set(0, height, -forward);
      const q = orientation(angles);
      device.quaternion.set(q.x, q.y, q.z, q.w);
    },
  };
}
