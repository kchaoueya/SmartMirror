// Propriétaire : Salma — WebXR « depth-sensing » : distance (m) de chaque point de l'image.
import { fmt } from '../helpers.mjs';

const GRID_W = 48, GRID_H = 64; // carte de profondeur réduite affichée dans l'overlay (portrait)
const MAX_DEPTH = 4; // m : au-delà, couleur la plus froide

export default {
  id: 'depth-sensing',
  title: 'Depth sensing',
  verdict: 'oui',
  what: 'Donne la profondeur de la scène : pour chaque point de l’image, sa distance au téléphone en mètres.',
  forUs: 'Savoir si la personne est trop près / trop loin, et cacher le vêtement derrière un bras (occlusion).',
  howTo: 'Visez une personne ou un objet : la distance au centre de l’écran s’affiche, avec la carte de profondeur en bas (rouge = près, bleu = loin).',
  modes: ['immersive-ar'],
  required: ['depth-sensing'],
  optional: [],

  // Paramètres obligatoires de requestSession() pour la profondeur.
  prepare() {
    return {
      depthSensing: {
        usagePreference: ['cpu-optimized'], // lecture en JavaScript (getDepthInMeters)
        dataFormatPreference: ['luminance-alpha', 'float32'],
      },
    };
  },

  start(ctx) {
    const s = ctx.session;
    ctx.log(`Profondeur : usage ${s.depthUsage ?? '?'}, format ${s.depthDataFormat ?? '?'}`);
    ctx.canvas.width = GRID_W;
    ctx.canvas.height = GRID_H;
    ctx.canvas.hidden = false;
    ctx.img = ctx.canvas.getContext('2d').createImageData(GRID_W, GRID_H);
    ctx.n = 0;
  },

  frame(ctx, frame) {
    const view = frame.getViewerPose(ctx.refSpace)?.views[0];
    const depth = view && frame.getDepthInformation(view); // valable seulement pendant ce rappel
    if (!depth) { ctx.info('Pas encore de profondeur — bougez un peu le téléphone.'); return; }
    const center = depth.getDepthInMeters(0.5, 0.5);
    ctx.info(`Centre : ${fmt(center)} m · carte ${depth.width}×${depth.height} · 1 unité = ${fmt(depth.rawValueToMeters, 4)} m`);

    if (ctx.n++ % 10) return; // carte redessinée ~6 fois par seconde suffit
    const px = ctx.img.data;
    for (let y = 0; y < GRID_H; y++) {
      for (let x = 0; x < GRID_W; x++) {
        const m = depth.getDepthInMeters((x + 0.5) / GRID_W, (y + 0.5) / GRID_H);
        const t = Math.min(1, Math.max(0, m / MAX_DEPTH)); // 0 = près, 1 = loin
        const i = (y * GRID_W + x) * 4;
        px[i] = 255 * (1 - t); px[i + 1] = 60; px[i + 2] = 255 * t; px[i + 3] = m > 0 ? 255 : 0;
      }
    }
    ctx.canvas.getContext('2d').putImageData(ctx.img, 0, 0);
  },

  end(ctx) {
    ctx.canvas.hidden = true;
  },
};
