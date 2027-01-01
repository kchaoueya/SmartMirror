// Propriétaire : Tasnim — S2 (maillage), S3 (application de l'homographie), S4 (offsets, masquage)
import { GRID } from '../contracts.mjs';

// Grille par défaut : PlaneGeometry ordonne ses sommets ligne par ligne, gauche→droite, haut→bas — même
// convention que geometry.js. setGeometry() la remplace par le maillage en pièces du skinning (Salma).

/**
 * Base de l'ombrage « volume » : 0 au centre du buste, 1 sur les bords (le tissu tourne et s'éloigne de la lumière,
 * comme sur un cylindre). Calculée une fois par vêtement à partir des coordonnées de texture.
 * Les manches reçoivent 60 % de cet assombrissement : elles restent lisibles devant le buste.
 * @param {Float32Array} uv  [u0,v0, u1,v1, ...]
 * @param {Uint8Array} [layer]  0 = buste, 1 = manche
 * @returns {Float32Array}  1 valeur par sommet, entre 0 et 1
 */
export function volumeBase(uv, layer) {
  const n = uv.length / 2;
  let lo = Infinity, hi = -Infinity;
  for (let i = 0; i < n; i++) {
    if (layer && layer[i]) continue;          // les bornes viennent du buste seul
    lo = Math.min(lo, uv[i * 2]); hi = Math.max(hi, uv[i * 2]);
  }
  if (!(hi > lo)) { lo = 0; hi = 1; }          // pas de buste identifiable : toute la texture
  const c = (lo + hi) / 2, half = (hi - lo) / 2;
  const out = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const t = (uv[i * 2] - c) / half;
    const b = Math.min(1, t * t);
    out[i] = layer && layer[i] ? b * 0.6 : b;
  }
  return out;
}

export class GarmentMesh {
  constructor(THREE, scene) {
    this.THREE = THREE;
    this.scene = scene;
    this._texture = null; // référence gardée pour libérer la mémoire GPU au changement de haut
    this._volume = 0.3;   // force de l'ombrage 2.5D (0 = image plate, 1 = très marqué)
    this._base = null;    // volumeBase() du maillage courant

    // Géométrie subdivisée : chaque quad est découpé en 2 triangles → la texture se déforme correctement sous perspective.
    const geo = new THREE.PlaneGeometry(1, 1, GRID.cols, GRID.rows);
    // alphaTest : les pixels transparents sont jetés et n'écrivent pas de profondeur. Sinon le vide autour
    // d'une manche (dessinée devant le buste, voir setGeometry) masquerait le buste derrière elle.
    const mat = new THREE.MeshBasicNodeMaterial({ transparent: true, alphaTest: 0.1, side: THREE.DoubleSide });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.visible = false;
    scene.add(this.mesh);
  }

  /**
   * Remplace la grille par un maillage quelconque (skinning des manches : buste + 2 manches, Salma).
   * Appelé une fois par vêtement. Les sommets de profondeur > 0 (manches) passent DEVANT le buste quand le
   * bras le croise (bras le long du corps, bras croisés).
   * @param {Float32Array} uv  coordonnées de texture 0..1 (v vers le haut), 2 par sommet
   * @param {Uint32Array} index  triangles (3 indices chacun)
   * @param {Uint8Array} [layer]  0 = buste, 1 = manche, 1 par sommet
   */
  setGeometry(uv, index, layer) {
    const { THREE } = this;
    const count = uv.length / 2;
    const position = new Float32Array(count * 3);
    if (layer) for (let i = 0; i < count; i++) position[i * 3 + 2] = layer[i] ? 0.5 : 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    // Couleur par sommet = ombrage de volume (multipliée par la texture). Ajoutée ici seulement : la grille
    // par défaut n'a pas cet attribut et ne doit pas l'utiliser.
    this._base = volumeBase(uv, layer);
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(count * 3).fill(1), 3));
    this.mesh.geometry.dispose();
    this.mesh.geometry = geo;
    this.mesh.material.vertexColors = true;
    this.mesh.material.needsUpdate = true;
    this.setVolume(this._volume);
  }

  /** Force de l'ombrage 2.5D, de 0 (image plate) à 1. Peut être changée à tout moment. */
  setVolume(v) {
    this._volume = Math.max(0, Math.min(1, v));
    const color = this.mesh.geometry.attributes.color;
    if (!color || !this._base) return;
    for (let i = 0; i < this._base.length; i++) {
      const shade = 1 - this._volume * 0.45 * this._base[i];   // au plus −45 % sur le bord, à volume = 1
      color.setXYZ(i, shade, shade, shade);
    }
    color.needsUpdate = true;
  }

  /** @param {Float32Array} vertices  [x0,y0, x1,y1, ...] pixels écran, dans l'ordre des sommets de la géométrie */
  setVertices(vertices) {
    const pos = this.mesh.geometry.attributes.position;
    for (let i = 0; i < pos.count; i++) {
      // y_scène = -y_écran (caméra orthographique : 0 en haut, -h en bas)
      pos.setXY(i, vertices[i * 2], -vertices[i * 2 + 1]);
    }
    pos.needsUpdate = true;
    this.mesh.geometry.computeBoundingSphere();
  }

  setVisible(visible) {
    this.mesh.visible = visible;
  }

  /** @param {THREE.Texture} texture  texture chargée par loadGarmentTexture() */
  setTexture(texture) {
    if (texture === this._texture) return; // même texture : rien à faire
    if (this._texture) this._texture.dispose(); // libère la mémoire GPU de l'ancienne
    this._texture = texture;
    this.mesh.material.map = texture;
    this.mesh.material.needsUpdate = true;
  }

  dispose() {
    if (this._texture) this._texture.dispose();
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.scene.remove(this.mesh);
    this.mesh = null;
  }
}

export { GRID };
