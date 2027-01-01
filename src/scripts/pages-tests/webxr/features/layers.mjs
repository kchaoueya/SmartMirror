// Propriétaire : Salma — WebXR « layers » : un panneau 2D (quad layer) affiché directement par le système.
// Three.js (r187) utilise déjà une « projection layer » si le navigateur gère les layers ; on y ajoute un quad.

const LABEL_W = 512, LABEL_H = 256;

function drawLabel(text) {
  const c = document.createElement('canvas');
  c.width = LABEL_W; c.height = LABEL_H;
  const g = c.getContext('2d');
  g.fillStyle = '#1e293b'; g.fillRect(0, 0, LABEL_W, LABEL_H);
  g.fillStyle = '#fff'; g.font = 'bold 44px system-ui, sans-serif'; g.textAlign = 'center';
  g.fillText('Quad layer', LABEL_W / 2, 100);
  g.font = '30px system-ui, sans-serif';
  g.fillText(text, LABEL_W / 2, 170);
  return c;
}

export default {
  id: 'layers',
  title: 'Layers',
  verdict: 'possible',
  what: 'Le système affiche lui-même des calques (texte, vidéo, image) : plus net et moins coûteux que de les dessiner en 3D.',
  forUs: 'Un panneau d’infos du vêtement très lisible — utile surtout sur casque ; sur téléphone, souvent indisponible.',
  howTo: 'Un panneau « Quad layer » doit apparaître 1 m devant vous. S’il n’apparaît pas, le texte en haut indique pourquoi (résultat normal sur beaucoup de téléphones).',
  modes: ['immersive-ar', 'immersive-vr'],
  required: [],
  optional: ['layers'], // facultatif : on veut une session même sans layers pour afficher le diagnostic

  start(ctx) {
    const { session, renderer } = ctx;
    const hasFeature = session.enabledFeatures ? session.enabledFeatures.includes('layers') : 'inconnu';
    const layers = session.renderState.layers ?? [];
    const canQuad = typeof XRWebGLBinding !== 'undefined' && 'createQuadLayer' in XRWebGLBinding.prototype;
    ctx.status = `fonction « layers » activée : ${hasFeature} · calques en cours : ${layers.length} · createQuadLayer : ${canQuad ? 'oui' : 'non'}`;
    if (!canQuad || layers.length === 0) {
      ctx.status += ' → Three.js utilise un baseLayer classique ; impossible d’ajouter un quad.';
      return;
    }
    const binding = renderer.xr.getBinding();
    ctx.quad = binding.createQuadLayer({
      space: ctx.refSpace,
      viewPixelWidth: LABEL_W,
      viewPixelHeight: LABEL_H,
      layout: 'mono',
      width: 0.25, // demi-largeur/hauteur en m (le quad fait 0,5 × 0,25 m)
      height: 0.125,
      transform: new XRRigidTransform({ x: 0, y: 0, z: -1 }),
    });
    session.updateRenderState({ layers: [...layers, ctx.quad] }); // le dernier calque est affiché au-dessus
    ctx.binding = binding;
    ctx.label = drawLabel('dessiné par le système');
    ctx.status += ' → quad ajouté.';
  },

  frame(ctx, frame) {
    ctx.info(ctx.status);
    if (!ctx.quad || !(ctx.quad.needsRedraw || !ctx.drawn)) return;
    const gl = ctx.renderer.getContext();
    const sub = ctx.binding.getSubImage(ctx.quad, frame);
    gl.bindTexture(gl.TEXTURE_2D, sub.colorTexture);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, gl.RGBA, gl.UNSIGNED_BYTE, ctx.label);
    gl.bindTexture(gl.TEXTURE_2D, null);
    ctx.renderer.resetState(); // Three.js ne sait pas qu'on a touché à l'état WebGL
    ctx.drawn = true;
  },
};
