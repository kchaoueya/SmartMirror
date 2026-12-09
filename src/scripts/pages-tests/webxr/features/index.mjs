// Propriétaire : Salma — liste des fonctionnalités WebXR du labo, dans l'ordre donné par l'encadrant.
//
// Chaque module exporte un objet :
//   id, title            identifiant WebXR (nom de la « feature ») et titre affiché
//   verdict              'oui' | 'possible' | 'non' : utilisable pour SmartMirror AR (voir README)
//   what, forUs, howTo   ce que c'est, à quoi ça nous servirait, comment le tester
//   modes                modes de session essayés dans l'ordre ('immersive-ar', 'immersive-vr')
//   required, optional   fonctionnalités demandées à requestSession()
//   prepare(ui)?         paramètres supplémentaires de requestSession() (ex. depthSensing)
//   start(ctx)?, frame(ctx, frame, time)?, end(ctx)?   cycle de vie de la session
// THREE arrive par ctx.THREE : aucun module n'importe de code navigateur au chargement (testable sous Node).
import anchors from './anchors.mjs';
import lightEstimation from './light-estimation.mjs';
import depthSensing from './depth-sensing.mjs';
import handTracking from './hand-tracking.mjs';
import domOverlay from './dom-overlay.mjs';
import planeDetection from './plane-detection.mjs';
import meshDetection from './mesh-detection.mjs';
import imageTracking from './image-tracking.mjs';
import hitTest from './hit-test.mjs';
import layers from './layers.mjs';

export const FEATURES = [
  anchors, lightEstimation, depthSensing, handTracking, domOverlay,
  planeDetection, meshDetection, imageTracking, hitTest, layers,
];
