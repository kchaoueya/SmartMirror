// Propriétaire : Salma — WebXR « plane-detection » : liste des surfaces planes (sol, murs, tables) avec leur contour.

export default {
  id: 'plane-detection',
  title: 'Plane detection',
  verdict: 'possible',
  what: 'Donne toutes les surfaces planes trouvées par ARCore : orientation (horizontale/verticale) et contour (polygone).',
  forUs: 'Trouver le sol et le mur derrière la personne (fond) ; en pratique le hit-test suffit pour nous.',
  howTo: 'Sur Chrome Android il faut peut-être activer chrome://flags « WebXR Incubations ». Balayez lentement le sol et les murs : les contours apparaissent (vert = horizontal, violet = vertical).',
  modes: ['immersive-ar'],
  required: ['plane-detection'],
  optional: [],

  start(ctx) {
    ctx.planes = new Map(); // XRPlane -> { line, changed }
  },

  frame(ctx, frame) {
    const { THREE, scene } = ctx;
    const detected = frame.detectedPlanes;
    if (!detected) { ctx.info('frame.detectedPlanes absent : fonctionnalité non exposée par ce navigateur.'); return; }

    for (const [plane, entry] of ctx.planes) {
      if (!detected.has(plane)) { scene.remove(entry.line); entry.line.geometry.dispose(); ctx.planes.delete(plane); }
    }
    let horizontal = 0, vertical = 0;
    for (const plane of detected) {
      if (plane.orientation === 'horizontal') horizontal++; else vertical++;
      let entry = ctx.planes.get(plane);
      if (!entry || entry.changed < plane.lastChangedTime) { // contour mis à jour : on reconstruit la ligne
        if (entry) { scene.remove(entry.line); entry.line.geometry.dispose(); }
        const pts = plane.polygon.map((p) => new THREE.Vector3(p.x, p.y, p.z));
        const line = new THREE.LineLoop(
          new THREE.BufferGeometry().setFromPoints(pts),
          new THREE.LineBasicMaterial({ color: plane.orientation === 'horizontal' ? 0x22c55e : 0xa855f7 }),
        );
        line.matrixAutoUpdate = false;
        scene.add(line);
        entry = { line, changed: plane.lastChangedTime };
        ctx.planes.set(plane, entry);
      }
      const pose = frame.getPose(plane.planeSpace, ctx.refSpace);
      entry.line.visible = !!pose;
      if (pose) entry.line.matrix.fromArray(pose.transform.matrix);
    }
    ctx.info(`Plans : ${detected.size} (horizontaux ${horizontal}, verticaux ${vertical})`);
  },
};
