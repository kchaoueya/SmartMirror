// Propriétaire : Salma — WebXR « hit-test » : trouver une surface réelle (sol, table) devant le téléphone.
import { makeReticle, makeCube, poseDistance, fmt } from '../helpers.mjs';

export default {
  id: 'hit-test',
  title: 'Hit test',
  verdict: 'possible',
  what: 'Lance un rayon depuis le téléphone et renvoie le point où il touche une surface réelle détectée par ARCore.',
  forUs: 'Repérer le sol pour placer un repère (où se tenir devant le miroir) ou poser un vêtement à plat.',
  howTo: 'Caméra arrière : visez le sol en bougeant un peu le téléphone. Un anneau vert apparaît sur la surface ; touchez l’écran pour y poser un cube.',
  modes: ['immersive-ar'],
  required: ['hit-test'],
  optional: [],

  async start(ctx) {
    const { THREE, session, scene } = ctx;
    const viewer = await session.requestReferenceSpace('viewer'); // rayon = direction où regarde le téléphone
    ctx.hitSource = await session.requestHitTestSource({ space: viewer });
    ctx.reticle = makeReticle(THREE);
    scene.add(ctx.reticle);
    ctx.placed = 0;
    ctx.onSelect = () => {
      if (!ctx.reticle.visible) return;
      const cube = makeCube(THREE);
      cube.matrix.copy(ctx.reticle.matrix);
      scene.add(cube);
      ctx.placed++;
    };
    session.addEventListener('select', ctx.onSelect);
  },

  frame(ctx, frame) {
    const hits = frame.getHitTestResults(ctx.hitSource);
    const pose = hits.length ? hits[0].getPose(ctx.refSpace) : null;
    ctx.reticle.visible = !!pose;
    if (!pose) {
      ctx.info(`Aucune surface trouvée — bougez lentement le téléphone. Cubes posés : ${ctx.placed}`);
      return;
    }
    ctx.reticle.matrix.fromArray(pose.transform.matrix);
    const viewer = frame.getViewerPose(ctx.refSpace);
    ctx.info(`Surface à ${viewer ? fmt(poseDistance(viewer, pose)) : '—'} m · ${hits.length} résultat(s) · cubes posés : ${ctx.placed}`);
  },

  end(ctx) {
    ctx.hitSource?.cancel();
    ctx.session.removeEventListener('select', ctx.onSelect);
  },
};
