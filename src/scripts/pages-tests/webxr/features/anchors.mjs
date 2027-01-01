// Propriétaire : Salma — WebXR « anchors » : un point fixé dans la pièce, que ARCore recale quand il comprend mieux la scène.
import { makeReticle, makeCube, fmt } from '../helpers.mjs';

export default {
  id: 'anchors',
  title: 'Anchors (ancres)',
  verdict: 'possible',
  what: 'Crée une ancre : une position réelle que le système suit et corrige dans le temps (l’objet ne « glisse » pas).',
  forUs: 'Garder un repère au sol (position conseillée devant le miroir) stable même quand on bouge le téléphone.',
  howTo: 'Visez le sol jusqu’à voir l’anneau vert, touchez l’écran : un cube orange est ancré. Marchez autour : il doit rester en place.',
  modes: ['immersive-ar'],
  required: ['anchors', 'hit-test'], // on crée les ancres à partir d'un résultat de hit-test
  optional: [],

  async start(ctx) {
    const { THREE, session, scene } = ctx;
    const viewer = await session.requestReferenceSpace('viewer');
    ctx.hitSource = await session.requestHitTestSource({ space: viewer });
    ctx.reticle = makeReticle(THREE);
    scene.add(ctx.reticle);
    ctx.lastHit = null;
    ctx.anchors = new Map(); // XRAnchor -> cube
    ctx.onSelect = async () => {
      if (!ctx.lastHit?.createAnchor) {
        ctx.log('createAnchor() indisponible sur ce résultat de hit-test.', 'error');
        return;
      }
      try {
        const anchor = await ctx.lastHit.createAnchor();
        const cube = makeCube(THREE, 0.1, 0xf97316);
        scene.add(cube);
        ctx.anchors.set(anchor, cube);
        ctx.log(`Ancre n° ${ctx.anchors.size} créée.`);
      } catch (e) {
        ctx.log(`Ancre refusée : ${e.message}`, 'error');
      }
    };
    session.addEventListener('select', ctx.onSelect);
  },

  frame(ctx, frame) {
    const hits = frame.getHitTestResults(ctx.hitSource);
    ctx.lastHit = hits[0] ?? null;
    const pose = ctx.lastHit?.getPose(ctx.refSpace);
    ctx.reticle.visible = !!pose;
    if (pose) ctx.reticle.matrix.fromArray(pose.transform.matrix);

    let tracked = 0;
    for (const [anchor, cube] of ctx.anchors) {
      if (!frame.trackedAnchors?.has(anchor)) { cube.visible = false; continue; } // ancre perdue (pour l'instant)
      const p = frame.getPose(anchor.anchorSpace, ctx.refSpace);
      cube.visible = !!p;
      if (p) { cube.matrix.fromArray(p.transform.matrix); tracked++; }
    }
    const first = ctx.anchors.size ? frame.getPose([...ctx.anchors.keys()][0].anchorSpace, ctx.refSpace) : null;
    const pos = first?.transform.position;
    ctx.info(`Ancres : ${tracked}/${ctx.anchors.size} suivies`
      + (pos ? ` · 1re ancre (${fmt(pos.x)}, ${fmt(pos.y)}, ${fmt(pos.z)}) m` : '')
      + (pose ? '' : ' · visez une surface'));
  },

  end(ctx) {
    ctx.hitSource?.cancel();
    for (const anchor of ctx.anchors?.keys() ?? []) anchor.delete?.();
    ctx.session.removeEventListener('select', ctx.onSelect);
  },
};
