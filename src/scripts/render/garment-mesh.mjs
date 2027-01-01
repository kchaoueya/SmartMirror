// Propriétaire : Tasnim — S2 (maillage), S3 (application de l'homographie), S4 (offsets, masquage)
import { GRID } from '../contracts.mjs';

// Grille par défaut : PlaneGeometry ordonne ses sommets ligne par ligne, gauche→droite, haut→bas — même
// convention que geometry.js. setGeometry() la remplace par le maillage en pièces du skinning (Salma).

export class GarmentMesh {
  constructor(THREE, scene) {
    this.THREE = THREE;
    this.scene = scene;
    // Texture affichée. Elle appartient à TextureCache (textures.mjs), qui la libère : le maillage ne la
    // libère jamais, sinon une couleur gardée en cache serait détruite au premier changement de couleur.
    this._texture = null;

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
   * @param {Float32Array} [shade]  ombrage de volume 0..1 par sommet (skinning.shadeVertices), multiplié à la texture
   */
  setGeometry(uv, index, layer, shade) {
    const { THREE } = this;
    const count = uv.length / 2;
    const position = new Float32Array(count * 3);
    if (layer) for (let i = 0; i < count; i++) position[i * 3 + 2] = layer[i] ? 0.5 : 0;
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(position, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(index, 1));
    if (shade) {
      const color = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) color[i * 3] = color[i * 3 + 1] = color[i * 3 + 2] = shade[i];
      geo.setAttribute('color', new THREE.BufferAttribute(color, 3));
    }
    const mat = this.mesh.material;
    if (mat.vertexColors !== Boolean(shade)) { mat.vertexColors = Boolean(shade); mat.needsUpdate = true; }
    this.mesh.geometry.dispose();
    this.mesh.geometry = geo;
  }

  /**
   * Éclairage de la pièce (textures.sceneTint) : multiplie la couleur du vêtement, en sRGB 0..~1,1.
   * @param {number[]} rgb
   */
  setTint(rgb) {
    this.mesh.material.color.setRGB(rgb[0], rgb[1], rgb[2], this.THREE.SRGBColorSpace);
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

  /** @param {THREE.Texture} texture  texture de loadGarmentTexture() ou variantTexture(), libérée par son propriétaire */
  setTexture(texture) {
    if (texture === this._texture) return; // même texture : rien à faire
    this._texture = texture;
    this.mesh.material.map = texture;
    this.mesh.material.needsUpdate = true;
  }

  /** Libère le maillage et son matériau ; la texture reste à la charge de son propriétaire (TextureCache). */
  dispose() {
    this._texture = null;
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
    this.scene.remove(this.mesh);
    this.mesh = null;
  }
}

export { GRID };
