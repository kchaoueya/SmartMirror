// Propriétaire : Salma — WebXR « mesh-detection » : maillage 3D de la pièce (Meta Quest 3 seulement aujourd'hui).

export default {
  id: 'mesh-detection',
  title: 'Mesh detection',
  verdict: 'non',
  what: 'Donne le maillage 3D (triangles) des objets et murs de la pièce, avec parfois une étiquette (table, mur…).',
  forUs: 'Occlusion fine par les meubles — inutile pour un miroir et absent des téléphones.',
  howTo: 'Sur le téléphone, la session doit être REFUSÉE (résultat attendu). Sur Quest 3 : les maillages s’affichent en fil de fer.',
  modes: ['immersive-ar'],
  required: ['mesh-detection'],
  optional: [],

  start(ctx) {
    ctx.meshes = new Map(); // XRMesh -> { obj, changed }
  },

  frame(ctx, frame) {
    const { THREE, scene } = ctx;
    const detected = frame.detectedMeshes;
    if (!detected) { ctx.info('frame.detectedMeshes absent : fonctionnalité non exposée par ce navigateur.'); return; }

    for (const [mesh, entry] of ctx.meshes) {
      if (!detected.has(mesh)) { scene.remove(entry.obj); entry.obj.geometry.dispose(); ctx.meshes.delete(mesh); }
    }
    const labels = new Set();
    for (const mesh of detected) {
      if (mesh.semanticLabel) labels.add(mesh.semanticLabel);
      let entry = ctx.meshes.get(mesh);
      if (!entry || entry.changed < mesh.lastChangedTime) {
        if (entry) { scene.remove(entry.obj); entry.obj.geometry.dispose(); }
        const geo = new THREE.BufferGeometry();
        geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(mesh.vertices), 3));
        geo.setIndex(new THREE.BufferAttribute(new Uint32Array(mesh.indices), 1));
        const obj = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ color: 0xfacc15, wireframe: true }));
        obj.matrixAutoUpdate = false;
        scene.add(obj);
        entry = { obj, changed: mesh.lastChangedTime };
        ctx.meshes.set(mesh, entry);
      }
      const pose = frame.getPose(mesh.meshSpace, ctx.refSpace);
      entry.obj.visible = !!pose;
      if (pose) entry.obj.matrix.fromArray(pose.transform.matrix);
    }
    ctx.info(`Maillages : ${detected.size}${labels.size ? ` · étiquettes : ${[...labels].join(', ')}` : ''}`);
  },
};
