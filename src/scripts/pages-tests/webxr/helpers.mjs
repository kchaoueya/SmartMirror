// Propriétaire : Salma — labo WebXR : petits objets 3D et formatage partagés par les fonctionnalités.
// THREE est passé en paramètre (ctx.THREE) : ces fonctions restent importables sans navigateur (tests Node).

/** Anneau posé à plat, qui indique où une surface a été trouvée (hit-test, anchors). */
export function makeReticle(THREE) {
  const ring = new THREE.Mesh(
    new THREE.RingGeometry(0.06, 0.08, 32).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: 0x22c55e }),
  );
  ring.matrixAutoUpdate = false; // sa matrice vient directement de la pose WebXR
  ring.visible = false;
  return ring;
}

/** Petit cube coloré (objet posé dans la pièce). */
export function makeCube(THREE, size = 0.1, color = 0x2d6be4) {
  const cube = new THREE.Mesh(
    new THREE.BoxGeometry(size, size, size).translate(0, size / 2, 0), // posé SUR la surface, pas à moitié dedans
    new THREE.MeshStandardMaterial({ color, roughness: 0.5 }),
  );
  cube.matrixAutoUpdate = false;
  return cube;
}

/** Distance (m) entre deux poses WebXR (positions de leurs transformations). */
export function poseDistance(a, b) {
  const p = a.transform.position, q = b.transform.position;
  return Math.hypot(p.x - q.x, p.y - q.y, p.z - q.z);
}

/** Nombre avec n décimales, ou « — ». */
export const fmt = (v, n = 2) => (Number.isFinite(v) ? v.toFixed(n) : '—');

/** Lumière d'appoint pour les fonctionnalités qui ne gèrent pas l'éclairage elles-mêmes. */
export function addDefaultLights(THREE, scene) {
  scene.add(new THREE.HemisphereLight(0xffffff, 0x444444, 2));
}
