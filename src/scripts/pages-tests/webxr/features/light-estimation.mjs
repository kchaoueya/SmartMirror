// Propriétaire : Salma — WebXR « light-estimation » : lumière réelle de la pièce (direction, intensité, ambiance).
import { fmt } from '../helpers.mjs';

export default {
  id: 'light-estimation',
  title: 'Light estimation',
  verdict: 'oui',
  what: 'Estime l’éclairage réel : lumière principale (direction + couleur) et lumière d’ambiance (harmoniques sphériques).',
  forUs: 'Éclairer le vêtement 3D comme la pièce, pour qu’il ne paraisse pas « collé » sur l’image.',
  howTo: 'Regardez les deux boules (mate et métal) à 1 m devant vous. Allumez/éteignez une lampe ou tournez-vous vers une fenêtre : leur éclairage doit changer.',
  modes: ['immersive-ar'],
  required: ['light-estimation'],
  optional: [],
  ownLights: true, // pas de lumière par défaut : seule la lumière estimée éclaire la scène

  async start(ctx) {
    const { THREE, session, scene } = ctx;
    ctx.probe = await session.requestLightProbe();
    ctx.ambient = new THREE.LightProbe();
    ctx.sun = new THREE.DirectionalLight(0xffffff, 0);
    scene.add(ctx.ambient, ctx.sun, ctx.sun.target);
    const geo = new THREE.SphereGeometry(0.1, 48, 24);
    const matte = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 }));
    const metal = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ color: 0xdddddd, roughness: 0.15, metalness: 1 }));
    matte.position.set(-0.15, -0.1, -1);
    metal.position.set(0.15, -0.1, -1);
    ctx.sun.target.position.set(0, -0.1, -1);
    scene.add(matte, metal);
  },

  frame(ctx, frame) {
    const est = frame.getLightEstimate(ctx.probe);
    if (!est) { ctx.info('Pas encore d’estimation — attendez une ou deux secondes.'); return; }
    ctx.ambient.sh.fromArray(est.sphericalHarmonicsCoefficients); // 9 coefficients × RVB = 27 nombres
    const d = est.primaryLightDirection, c = est.primaryLightIntensity;
    const max = Math.max(c.x, c.y, c.z, 1e-6);
    ctx.sun.position.copy(ctx.sun.target.position).add(d); // la lumière vient DE cette direction vers les boules
    ctx.sun.color.setRGB(c.x / max, c.y / max, c.z / max);
    ctx.sun.intensity = max;
    ctx.info(`Lumière principale : direction (${fmt(d.x)}, ${fmt(d.y)}, ${fmt(d.z)}) · intensité RVB (${fmt(c.x)}, ${fmt(c.y)}, ${fmt(c.z)})`);
  },
};
