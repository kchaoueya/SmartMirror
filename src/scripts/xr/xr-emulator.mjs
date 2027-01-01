// Appareil WebXR ÉMULÉ (IWER, Meta, licence MIT), chargé seulement avec ?xr=emulateur dans l'adresse.
// Sert à faire fonctionner la voie « WebXR + WebGPU » (XRGPUBinding) sur un PC sans appareil de réalité augmentée.
// Ce qui est émulé : la pose du viewer et la pièce (hit-test, ancres, plans ; elle n'est pas dessinée). Le rendu WebGPU, lui, est réel.
// Les modules WebGL d'IWER sont retirés par vite.config.mjs (iwerWebGPUOnly).
import { XRDevice } from 'iwer/lib/device/XRDevice.js';
import { metaQuest3 } from 'iwer/lib/device/configs/headset/meta.js';
import { NativePlane } from 'iwer/lib/planes/XRPlane.js';
import { XRRigidTransform } from 'iwer/lib/primitives/XRRigidTransform.js';

/** Pièce simulée (m) : viewer au départ en x = 0, z = 0, face au mur z = −3. */
const ROOM = { min: [-2.5, 0, -3], max: [2.5, 2.8, 2.5] };
const EYE_HEIGHT = 1.6;            // m
const FOV = (42 * Math.PI) / 180;  // champ vertical, proche de celui d'un téléphone

/**
 * Rayon → point touché dans la pièce simulée (les six faces de ROOM).
 * @param {ArrayLike<number>} m  matrice 4×4 (colonnes) du rayon : origine = translation, direction = −Z
 * @returns {Float32Array[]}  0 ou 1 matrice de pose ; son axe Y est la normale de la face, vers l'intérieur
 */
export function hitRoom(m) {
  const o = [m[12], m[13], m[14]];
  const d = [-m[8], -m[9], -m[10]];
  let t = Infinity, axis = -1;
  for (let i = 0; i < 3; i++) {
    if (Math.abs(d[i]) < 1e-6) continue;
    const ti = ((d[i] > 0 ? ROOM.max[i] : ROOM.min[i]) - o[i]) / d[i];
    if (ti > 0 && ti < t) { t = ti; axis = i; }
  }
  if (axis < 0) return [];
  const y = [0, 0, 0]; y[axis] = -Math.sign(d[axis]);
  const x = axis === 1 ? [1, 0, 0] : [y[2], 0, -y[0]];
  const z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
  return [new Float32Array([...x, 0, ...y, 0, ...z, 0, ...o.map((v, i) => v + t * d[i]), 1])];
}

/** Sol et murs, pour la feature « plane-detection » (axe Y du plan = normale vers l'intérieur). */
function roomPlanes() {
  const [w, h, l] = ROOM.max.map((v, i) => (v - ROOM.min[i]) / 2);
  const [cx, cy, cz] = ROOM.max.map((v, i) => (v + ROOM.min[i]) / 2);
  const q = Math.SQRT1_2;
  const plane = (label, x, y, z, rotation, a, b) => new NativePlane(new XRRigidTransform({ x, y, z }, rotation),
    [[-a, -b], [a, -b], [a, b], [-a, b]].map(([px, pz]) => ({ x: px, y: 0, z: pz })), label);
  return new Set([
    plane('floor', cx, 0, cz, { x: 0, y: 0, z: 0, w: 1 }, w, l),
    plane('wall', cx, cy, ROOM.min[2], { x: q, y: 0, z: 0, w: q }, w, h),
    plane('wall', cx, cy, ROOM.max[2], { x: -q, y: 0, z: 0, w: q }, w, h),
    plane('wall', ROOM.min[0], cy, cz, { x: 0, y: 0, z: -q, w: q }, h, l),
    plane('wall', ROOM.max[0], cy, cz, { x: 0, y: 0, z: q, w: q }, h, l),
  ]);
}

/** Pièce simulée, au format attendu par IWER (installSEM). */
class SimulatedRoom {
  environmentCanvas = document.createElement('canvas');
  trackedPlanes = roomPlanes();
  trackedMeshes = new Set();
  constructor(device) {
    this.device = device;
    Object.assign(this.environmentCanvas.style, { position: 'absolute', inset: '0', width: '100%', height: '100%', background: '#2b2321' });
  }
  /** Appelée par IWER à chaque image XR : place la vue XR exactement sur la zone vidéo du miroir. */
  render() {
    const r = document.getElementById('stage')?.getBoundingClientRect();
    if (r?.width) {
      Object.assign(this.device.canvasContainer.style, {
        left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, borderRadius: '10px',
      });
    }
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
  device.ipd = 0; // un seul écran, comme un téléphone : la vue est au centre, pas sur l'œil gauche
  device.fovy = FOV;
  device.position.set(0, EYE_HEIGHT, 0);
  // La vue XR est placée au-dessus de la page : les boutons du miroir doivent rester cliquables.
  device.canvasContainer.style.pointerEvents = 'none';
  return {
    move({ forward, height, ...angles }) {
      device.position.set(0, height, -forward);
      const q = orientation(angles);
      device.quaternion.set(q.x, q.y, q.z, q.w);
    },
  };
}
