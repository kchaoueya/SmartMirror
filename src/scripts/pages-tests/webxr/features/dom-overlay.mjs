// Propriétaire : Salma — WebXR « dom-overlay » : garder du HTML (boutons, textes) par-dessus la vue AR.

export default {
  id: 'dom-overlay',
  title: 'DOM overlay',
  verdict: 'oui',
  what: 'Affiche un élément HTML de la page par-dessus la session AR plein écran (sinon on ne voit que la 3D).',
  forUs: 'Garder l’interface de l’essayage (choix du vêtement, taille, panier) pendant le mode AR.',
  howTo: 'Un cube tourne devant vous. Le texte et les boutons en haut doivent rester visibles ; « Changer la couleur » doit modifier le cube sans déclencher de « select » AR.',
  modes: ['immersive-ar'],
  required: ['dom-overlay'],
  optional: [],

  start(ctx) {
    const { THREE, scene, session } = ctx;
    ctx.cube = new THREE.Mesh(new THREE.BoxGeometry(0.15, 0.15, 0.15), new THREE.MeshStandardMaterial({ color: 0x2d6be4 }));
    ctx.cube.position.set(0, 0, -0.8);
    scene.add(ctx.cube);
    ctx.selects = 0;
    ctx.onSelect = () => ctx.selects++; // ne doit PAS augmenter quand on touche le bouton de l'overlay
    session.addEventListener('select', ctx.onSelect);
    ctx.addButton('Changer la couleur', () => ctx.cube.material.color.setHSL(Math.random(), 0.7, 0.5));
  },

  frame(ctx, frame, time) {
    ctx.cube.rotation.set(time / 2000, time / 1500, 0);
    ctx.info(`Overlay : ${ctx.session.domOverlayState?.type ?? 'absent'} · touchers AR (« select ») hors boutons : ${ctx.selects}`);
  },

  end(ctx) {
    ctx.session.removeEventListener('select', ctx.onSelect);
  },
};
