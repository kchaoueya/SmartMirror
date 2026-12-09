// Propriétaire : Salma — WebXR « image-tracking » : retrouver une image connue (le motif généré) dans la pièce.
import { drawMarker } from '../marker.mjs';
import { fmt } from '../helpers.mjs';

export default {
  id: 'image-tracking',
  title: 'Image tracking',
  verdict: 'non',
  what: 'Reconnaît une image donnée à l’avance (affiche, étiquette) et donne sa position et son orientation en 3D.',
  forUs: 'Un repère imprimé (ex. au sol ou sur le miroir) pour caler la scène — expérimental, derrière un drapeau Chrome.',
  howTo: 'Activez chrome://flags « WebXR Incubations ». Affichez le motif de la page sur un écran d’ordinateur (ou imprimez-le) et réglez sa largeur réelle en cm avant de lancer. Visez-le : un cadre vert le recouvre.',
  modes: ['immersive-ar'],
  required: ['image-tracking'],
  optional: [],

  // L'image à suivre se donne à requestSession(), avec sa largeur RÉELLE.
  async prepare(ui) {
    const bitmap = await createImageBitmap(drawMarker(512));
    return { trackedImages: [{ image: bitmap, widthInMeters: ui.markerWidthMeters() }] };
  },

  async start(ctx) {
    const { THREE, scene, session } = ctx;
    const scores = await session.getTrackedImageScores?.();
    ctx.log(`Score du motif : ${scores ? scores.join(', ') : '?'} (« untrackable » = motif refusé par ARCore)`);
    ctx.frameObj = new THREE.Group();
    ctx.frameObj.matrixAutoUpdate = false;
    ctx.frameObj.visible = false;
    scene.add(ctx.frameObj);
    ctx.sizeSet = false;
  },

  frame(ctx, frame) {
    const { THREE } = ctx;
    const results = frame.getImageTrackingResults?.() ?? [];
    const r = results[0];
    const pose = r && frame.getPose(r.imageSpace, ctx.refSpace);
    ctx.frameObj.visible = !!pose;
    if (!pose) { ctx.info('Motif non trouvé — visez-le de face, bien éclairé.'); return; }
    if (!ctx.sizeSet) { // cadre à la taille mesurée par le système (l'image est dans le plan x/z de son repère)
      const w = r.measuredWidthInMeters;
      const plane = new THREE.Mesh(
        new THREE.PlaneGeometry(w, w).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.4 }),
      );
      ctx.frameObj.add(plane, new THREE.AxesHelper(w / 2));
      ctx.sizeSet = true;
    }
    ctx.frameObj.matrix.fromArray(pose.transform.matrix);
    const p = pose.transform.position;
    ctx.info(`Motif ${r.trackingState} · largeur mesurée ${fmt(r.measuredWidthInMeters * 100, 1)} cm · position (${fmt(p.x)}, ${fmt(p.y)}, ${fmt(p.z)}) m`);
  },
};
