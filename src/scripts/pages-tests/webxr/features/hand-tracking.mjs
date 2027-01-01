// Propriétaire : Salma — WebXR « hand-tracking » : 25 articulations par main (casques : Quest, Vision Pro…).
import { fmt, poseDistance } from '../helpers.mjs';

const JOINTS = 25;

export default {
  id: 'hand-tracking',
  title: 'Hand tracking',
  verdict: 'non',
  what: 'Suit chaque articulation des mains (poignet, phalanges, bouts des doigts) en 3D.',
  forUs: 'Choisir un vêtement par geste (pincer) — mais seulement avec un casque : les téléphones Android ne le proposent pas.',
  howTo: 'Sur le téléphone, la session doit être REFUSÉE (résultat attendu). Sur un casque : levez les mains, des boules suivent les doigts ; pincez pouce + index.',
  modes: ['immersive-ar', 'immersive-vr'],
  required: ['hand-tracking'],
  optional: [],

  start(ctx) {
    const { THREE, scene } = ctx;
    ctx.joints = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.008, 12, 8),
      new THREE.MeshStandardMaterial({ color: 0x38bdf8 }),
      JOINTS * 2,
    );
    ctx.joints.count = 0;
    scene.add(ctx.joints);
    ctx.m = new THREE.Matrix4();
  },

  frame(ctx, frame) {
    let k = 0;
    const lines = [];
    for (const source of ctx.session.inputSources) {
      if (!source.hand) continue;
      for (const joint of source.hand.values()) {
        const pose = frame.getJointPose(joint, ctx.refSpace);
        if (!pose || k >= JOINTS * 2) continue;
        ctx.joints.setMatrixAt(k++, ctx.m.fromArray(pose.transform.matrix));
      }
      const thumb = frame.getJointPose(source.hand.get('thumb-tip'), ctx.refSpace);
      const index = frame.getJointPose(source.hand.get('index-finger-tip'), ctx.refSpace);
      const gap = thumb && index ? poseDistance(thumb, index) : NaN;
      lines.push(`${source.handedness} : pouce–index ${fmt(gap * 100, 1)} cm${gap < 0.02 ? ' → PINCEMENT' : ''}`);
    }
    ctx.joints.count = k;
    ctx.joints.instanceMatrix.needsUpdate = true;
    ctx.info(lines.length ? lines.join(' · ') : 'Aucune main vue — levez les mains devant le casque.');
  },
};
