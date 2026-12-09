// Mode AR (EXPÉRIMENTAL) : essayage sur une AUTRE personne, filmée par la caméra ARRIÈRE du téléphone,
// avec l'API WebXR (session « immersive-ar », Chrome Android).
//
// Étapes (les mêmes que le plan) :
//  1. Lire l'image de la caméra (option « camera-access ») : une passe WebGL la réduit dans une petite image
//     lue par le processeur (readPixels), qui est donnée à MediaPipe Pose.
//  2. Placer le vêtement : repères → coins (geometry.mjs, comme le mode miroir) → homographie → dessin WebGL.
//  3. Lumière (« light-estimation ») : le vêtement s'assombrit si la lumière baisse ; suivi du mouvement du
//     téléphone (pose XR) pour recaler le vêtement entre deux détections.
//  4. Cette page n'est atteinte que depuis un bouton visible quand immersive-ar est supporté (index.html).
//
// Rien de ce fichier n'est exécuté par l'essayage normal (src/scripts/main.mjs).
import { createPoseDetector, torsoReliability } from '../vision/pose.mjs';
import { LM, DEFAULT_ADJUST } from '../contracts.mjs';
import { frameFromSizes, torsoToDisplay } from '../vision/coords.mjs';
import { TorsoFilter } from '../vision/filters.mjs';
import { destinationCorners, estimateHips, DEFAULT_TORSO_RATIO } from '../vision/geometry.mjs';
import { homographyFrom4 } from '../vision/skinning.mjs';
import {
  invert3x3, toColumnMajor, relativeRotation, rotationVector, screenShift, shiftPoints, lightTint,
  distance3, projectPoint,
} from './ar-math.mjs';

const $ = (id) => document.getElementById(id);

// Image envoyée à MediaPipe : même proportions que la caméra (864×1920 sur le Galaxy A32), 288×640.
const CAM_W = 288;
const CAM_H = 640;
const INFER_INTERVAL_MS = 66;   // ≈ 15 détections/s au plus
const LOST_AFTER_MS = 600;      // sans détection depuis ce délai, le vêtement est masqué
const LIGHT_REF_FRAMES = 30;    // images moyennées pour fixer la lumière de référence

const settings = {
  flipY: false,    // l'image de la caméra est-elle à l'envers dans la texture ? (vérifier la vignette)
  comp: 0,         // compensation du mouvement du téléphone : 0 = arrêt, 1 = signe +, -1 = signe −
  debug: true,     // repères et coins affichés par-dessus
};

// Marque au sol : « hit-test » vise le sol au centre de l'écran, « anchors » y fixe une marque dans la pièce.
// Les boutons n'écrivent que dans cet objet ; la boucle XR (start) le lit à chaque image.
const anchorCmd = { supported: false, want: false, clear: false, has: false };

let detector = null;
let catalog = null;
let garment = null;         // entrée du catalogue affichée
let session = null;

// ─── Page ───────────────────────────────────────────────────────────────────

function say(msg, bad = false) {
  const el = $('status');
  el.textContent = msg;
  el.className = bad ? 'bad' : '';
}

async function init() {
  if (!navigator.xr) return say('WebXR indisponible dans ce navigateur (utilisez Chrome sur Android).', true);
  const ok = await navigator.xr.isSessionSupported('immersive-ar').catch(() => false);
  if (!ok) return say('immersive-ar non supporté sur cet appareil (il faut Chrome sur un téléphone Android compatible ARCore).', true);

  say('Chargement du catalogue et du modèle de pose…');
  try {
    catalog = await (await fetch('/assets/garments/catalog.json')).json();
    const wanted = new URLSearchParams(location.search).get('g');
    garment = catalog.garments.find((g) => g.id === wanted) ?? catalog.garments[0];
    detector = await createPoseDetector();
  } catch (e) {
    return say(`Chargement impossible : ${e.message}`, true);
  }
  buildGarmentButtons();
  $('btn-ar').disabled = false;
  say(`Prêt. Vêtement : ${garment.name}. Filmez la personne EN PIED, à 2–3 m, avec la caméra arrière.`);
}

function buildGarmentButtons() {
  const box = $('garments');
  box.replaceChildren();
  for (const g of catalog.garments) {
    const b = document.createElement('button');
    b.textContent = g.name;
    b.addEventListener('click', () => { garment = g; session?.onGarment?.(g); });
    box.append(b);
  }
}

$('btn-ar').addEventListener('click', () => start().catch((e) => {
  document.body.classList.remove('ar');
  session = null;
  say(`Erreur au démarrage de l'AR : ${e.name}: ${e.message}`, true);
}));
$('b-flip').addEventListener('click', () => { settings.flipY = !settings.flipY; refreshButtons(); });
$('b-comp').addEventListener('click', () => { settings.comp = settings.comp === 0 ? 1 : settings.comp === 1 ? -1 : 0; refreshButtons(); });
$('b-dbg').addEventListener('click', () => { settings.debug = !settings.debug; refreshButtons(); });
$('b-anchor').addEventListener('click', () => {
  if (!anchorCmd.supported) return;
  if (anchorCmd.has) anchorCmd.clear = true; else anchorCmd.want = true;
});
$('b-quit').addEventListener('click', () => session?.end().catch(() => {}));
$('ar-root').addEventListener('beforexrselect', (e) => e.preventDefault());

function refreshButtons() {
  $('b-flip').textContent = `Image caméra : ${settings.flipY ? 'inversée' : 'normale'}`;
  $('b-comp').textContent = `Recalage gyro : ${settings.comp === 0 ? 'arrêt' : settings.comp > 0 ? 'signe +' : 'signe −'}`;
  $('b-dbg').textContent = `Repères : ${settings.debug ? 'oui' : 'non'}`;
  $('b-anchor').textContent = !anchorCmd.supported ? 'Marque au sol : indisponible' : anchorCmd.has ? 'Retirer la marque' : 'Marque au sol';
}
refreshButtons();

// ─── WebGL ──────────────────────────────────────────────────────────────────

const VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }
`;

// Passe 1 : image de la caméra → petite image (CAM_W × CAM_H).
const FRAG_CAM = `
precision mediump float;
uniform sampler2D uCam;
uniform vec2 uSize;
uniform float uFlip;
void main() {
  vec2 uv = gl_FragCoord.xy / uSize;
  if (uFlip > 0.5) uv.y = 1.0 - uv.y;
  gl_FragColor = vec4(texture2D(uCam, uv).rgb, 1.0);
}
`;

// Passe 2 : vêtement. Pour chaque pixel de l'écran, l'inverse de l'homographie donne le point de la texture.
const FRAG_GARMENT = `
precision highp float;
uniform sampler2D uTex;
uniform mat3 uInv;       // pixel écran (y vers le bas) → pixel de texture
uniform vec2 uVp;        // taille de la zone dessinée
uniform vec2 uOff;       // origine de la zone dans le tampon
uniform vec2 uTexSize;
uniform vec3 uTint;
void main() {
  vec2 p = vec2(gl_FragCoord.x - uOff.x, uVp.y - (gl_FragCoord.y - uOff.y));
  vec3 h = uInv * vec3(p, 1.0);
  if (h.z <= 0.0) discard;
  vec2 uv = (h.xy / h.z) / uTexSize;
  if (uv.x < 0.0 || uv.x > 1.0 || uv.y < 0.0 || uv.y > 1.0) discard;
  vec4 c = texture2D(uTex, uv);               // alpha prémultiplié (voir loadTexture)
  if (c.a < 0.02) discard;
  gl_FragColor = vec4(c.rgb * uTint, c.a);
}
`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(`Shader : ${gl.getShaderInfoLog(s)}`);
  return s;
}
function program(gl, frag) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag));
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(`Programme : ${gl.getProgramInfoLog(p)}`);
  return p;
}

async function loadTexture(gl, g) {
  const img = new Image();
  img.src = g.texture;
  await img.decode();
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);   // pas de mipmap : textures non carrées
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return { tex, w: img.naturalWidth, h: img.naturalHeight, g };
}

// ─── Session AR ─────────────────────────────────────────────────────────────

async function start() {
  const canvas = document.createElement('canvas');
  const gl = canvas.getContext('webgl', { xrCompatible: true, alpha: true, antialias: false });
  if (!gl) throw new Error('WebGL indisponible');

  const xr = await navigator.xr.requestSession('immersive-ar', {
    requiredFeatures: ['local'],
    optionalFeatures: ['light-estimation', 'camera-access', 'dom-overlay', 'hit-test', 'anchors'],
    domOverlay: { root: $('ar-root') },
  });
  session = xr;
  const enabled = [...(xr.enabledFeatures ?? [])];
  if (!enabled.includes('camera-access')) {
    await xr.end().catch(() => {});
    session = null;
    throw new Error('camera-access refusé : impossible de lire l\'image de la caméra');
  }
  document.body.classList.add('ar');
  try { await gl.makeXRCompatible?.(); } catch { /* déjà compatible */ }

  const layer = new XRWebGLLayer(xr, gl);
  xr.updateRenderState({ baseLayer: layer });
  const space = await xr.requestReferenceSpace('local');
  const binding = new XRWebGLBinding(xr, gl);
  let probe = null;
  try { probe = await xr.requestLightProbe(); } catch { probe = null; }

  // Hit-test : un rayon part du centre de l'écran (espace « viewer ») et renvoie le plan détecté le plus proche.
  let hitSource = null;
  if (enabled.includes('hit-test')) {
    try { hitSource = await xr.requestHitTestSource({ space: await xr.requestReferenceSpace('viewer') }); }
    catch { hitSource = null; }
  }
  anchorCmd.supported = Boolean(hitSource) && enabled.includes('anchors');
  anchorCmd.want = anchorCmd.clear = anchorCmd.has = false;
  refreshButtons();
  let anchor = null;
  let hitDist = null, anchorDist = null, anchorErr = '';

  // Géométrie : un grand triangle qui couvre tout l'écran.
  const vbo = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, vbo);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);

  const pCam = program(gl, FRAG_CAM);
  const pGar = program(gl, FRAG_GARMENT);
  const uCam = (n) => gl.getUniformLocation(pCam, n);
  const uGar = (n) => gl.getUniformLocation(pGar, n);

  // Petite image (CAM_W × CAM_H) où l'on copie la caméra, puis lue par le processeur.
  const smallTex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, smallTex);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, CAM_W, CAM_H, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  const smallFbo = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, smallFbo);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, smallTex, 0);

  const pixels = new Uint8Array(CAM_W * CAM_H * 4);
  const thumb = $('thumb');
  thumb.width = CAM_W;
  thumb.height = CAM_H;
  const thumbCtx = thumb.getContext('2d', { willReadFrequently: true });
  const image = thumbCtx.createImageData(CAM_W, CAM_H);

  let garmentTex = await loadTexture(gl, garment);
  xr.onGarment = async (g) => { const t = await loadTexture(gl, g); gl.deleteTexture(garmentTex.tex); garmentTex = t; };

  const filter = new TorsoFilter({ mode: 'kalman' });
  const dbg = $('ar-dbg');
  const dbgCtx = dbg.getContext('2d');

  // État du suivi.
  let det = null;                  // derniers repères lissés (pixels de la zone dessinée)
  let detQ = null;                 // orientation du téléphone au moment de la détection
  let detAt = 0;
  let lastInfer = 0, lastTs = -1, lastHud = 0;
  let msGrab = 0, msDetect = 0, level = 'none';
  let frames = 0, inferCount = 0;
  const t0 = performance.now();
  const lightRef = [0, 0, 0];
  let lightN = 0;
  let tint = [1, 1, 1];

  const onFrame = (_t, frame) => {
    xr.requestAnimationFrame(onFrame);
    const pose = frame.getViewerPose(space);
    if (!pose) return;
    frames++;
    const now = performance.now();
    const view = pose.views[0];
    const vp = layer.getViewport(view);
    const q = pose.transform.orientation;

    // 0. Marque au sol : distance au sol visé (hit-test) et ancre fixée dans la pièce (anchors).
    let hitPos = null, anchorPos = null;
    hitDist = null;
    if (hitSource) {
      const results = frame.getHitTestResults(hitSource);
      if (results.length) {
        const hp = results[0].getPose(space);
        if (hp) { hitPos = hp.transform.position; hitDist = distance3(hitPos, pose.transform.position); }
        if (anchorCmd.want && anchorCmd.supported) {
          anchorCmd.want = false;
          results[0].createAnchor()
            .then((a) => { anchor?.delete(); anchor = a; anchorCmd.has = true; anchorErr = ''; refreshButtons(); })
            .catch((e) => { anchorErr = `${e.name}`; });
        }
      }
    }
    if (anchorCmd.clear) { anchor?.delete(); anchor = null; anchorCmd.clear = false; anchorCmd.has = false; refreshButtons(); }
    anchorDist = null;
    if (anchor && frame.trackedAnchors?.has(anchor)) {
      const ap = frame.getPose(anchor.anchorSpace, space);
      if (ap) { anchorPos = ap.transform.position; anchorDist = distance3(anchorPos, pose.transform.position); }
    }

    // 1. Lecture de la caméra + détection de pose (cadence limitée).
    if (view.camera && detector && now - lastInfer >= INFER_INTERVAL_MS) {
      lastInfer = now;
      const a = performance.now();
      const camTex = binding.getCameraImage(view.camera);
      gl.bindFramebuffer(gl.FRAMEBUFFER, smallFbo);
      gl.viewport(0, 0, CAM_W, CAM_H);
      gl.disable(gl.BLEND);
      gl.useProgram(pCam);
      gl.activeTexture(gl.TEXTURE0);
      gl.bindTexture(gl.TEXTURE_2D, camTex);
      gl.uniform1i(uCam('uCam'), 0);
      gl.uniform2f(uCam('uSize'), CAM_W, CAM_H);
      gl.uniform1f(uCam('uFlip'), settings.flipY ? 1 : 0);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.readPixels(0, 0, CAM_W, CAM_H, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
      gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
      // readPixels range les lignes du BAS vers le haut : on les remet à l'endroit.
      for (let y = 0; y < CAM_H; y++) {
        const src = (CAM_H - 1 - y) * CAM_W * 4;
        image.data.set(pixels.subarray(src, src + CAM_W * 4), y * CAM_W * 4);
      }
      thumbCtx.putImageData(image, 0, 0);
      const b = performance.now();
      msGrab += 0.2 * (b - a - msGrab);

      lastTs = Math.max(now, lastTs + 1);
      const res = detector.landmarker.detectForVideo(thumb, lastTs);
      msDetect += 0.2 * (performance.now() - b - msDetect);
      inferCount++;
      const lm = res.landmarks?.[0];
      if (lm) {
        const pick = (i) => ({ x: lm[i].x, y: lm[i].y, visibility: lm[i].visibility ?? 0 });
        const raw = {
          leftShoulder: pick(LM.LEFT_SHOULDER), rightShoulder: pick(LM.RIGHT_SHOULDER),
          leftHip: pick(LM.LEFT_HIP), rightHip: pick(LM.RIGHT_HIP), timestamp: lastTs,
        };
        level = torsoReliability(raw);
        if (level !== 'none') {
          // Caméra arrière : pas de miroir (mirror = false), image affichée sur toute la zone dessinée.
          const disp = frameFromSizes(CAM_W, CAM_H, vp.width, vp.height, false);
          let torso = torsoToDisplay(raw, disp);
          if (level === 'shoulders') torso = estimateHips(torso, DEFAULT_TORSO_RATIO);
          det = filter.update(torso, now);
          detQ = { x: q.x, y: q.y, z: q.z, w: q.w };
          detAt = now;
        }
      } else level = 'none';
    }

    // 2. Lumière estimée → teinte du vêtement.
    if (probe) {
      const est = frame.getLightEstimate(probe);
      if (est) {
        const i = est.primaryLightIntensity;
        const cur = [i.x, i.y, i.z];
        if (lightN < LIGHT_REF_FRAMES) { cur.forEach((v, k) => { lightRef[k] = (lightRef[k] * lightN + v) / (lightN + 1); }); lightN++; }
        else tint = lightTint(cur, lightRef);
      }
    }

    // 3. Dessin : on efface en transparent (la caméra reste visible), puis le vêtement.
    gl.bindFramebuffer(gl.FRAMEBUFFER, layer.framebuffer);
    gl.viewport(vp.x, vp.y, vp.width, vp.height);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    let corners = null;
    if (det && now - detAt < LOST_AFTER_MS) {
      corners = destinationCorners(det, garment.fit, DEFAULT_ADJUST);
      if (settings.comp !== 0 && detQ) {
        // Recalage entre deux détections : le téléphone a tourné depuis → le contenu a glissé à l'écran.
        const P = view.projectionMatrix;
        const rv = rotationVector(relativeRotation(detQ, q));
        const { dx, dy } = screenShift(rv, (P[0] * vp.width) / 2, (P[5] * vp.height) / 2, settings.comp);
        corners = shiftPoints(corners, dx, dy);
      }
    }
    if (corners && garmentTex.g === garment) {
      const [tw, th] = [garmentTex.w, garmentTex.h];
      const src = garment.anchors ?? [[0, 0], [tw, 0], [tw, th], [0, th]];
      const H = homographyFrom4(src, corners.map((p) => [p.x, p.y]));
      const inv = H && invert3x3(H);
      if (inv) {
        gl.useProgram(pGar);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, garmentTex.tex);
        gl.uniform1i(uGar('uTex'), 0);
        gl.uniformMatrix3fv(uGar('uInv'), false, toColumnMajor(inv));
        gl.uniform2f(uGar('uVp'), vp.width, vp.height);
        gl.uniform2f(uGar('uOff'), vp.x, vp.y);
        gl.uniform2f(uGar('uTexSize'), tw, th);
        gl.uniform3f(uGar('uTint'), tint[0], tint[1], tint[2]);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);   // alpha prémultiplié
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.disable(gl.BLEND);
      }
    }

    // 4. Repères de contrôle (page superposée, en pixels CSS) et tableau de bord.
    if (dbg.width !== innerWidth || dbg.height !== innerHeight) { dbg.width = innerWidth; dbg.height = innerHeight; }
    dbgCtx.clearRect(0, 0, dbg.width, dbg.height);
    if (settings.debug && det && now - detAt < LOST_AFTER_MS) {
      const k = dbg.width / vp.width;
      dbgCtx.fillStyle = '#00e5ff';
      for (const key of ['sl', 'sr', 'hl', 'hr']) {
        dbgCtx.beginPath();
        dbgCtx.arc(det[key].x * k, det[key].y * k, 6, 0, 2 * Math.PI);
        dbgCtx.fill();
      }
      if (corners) {
        dbgCtx.strokeStyle = '#ffeb3b';
        dbgCtx.lineWidth = 2;
        dbgCtx.beginPath();
        corners.forEach((p, i) => (i ? dbgCtx.lineTo(p.x * k, p.y * k) : dbgCtx.moveTo(p.x * k, p.y * k)));
        dbgCtx.closePath();
        dbgCtx.stroke();
      }
    }
    {
      const toCss = (p) => {
        const n = projectPoint(p, view.transform.inverse.matrix, view.projectionMatrix);
        return n && { x: (n.x * 0.5 + 0.5) * dbg.width, y: (1 - (n.y * 0.5 + 0.5)) * dbg.height };
      };
      if (hitSource && settings.debug) {                      // viseur au centre + point visé
        dbgCtx.strokeStyle = '#fff'; dbgCtx.lineWidth = 2;
        const cx = dbg.width / 2, cy = dbg.height / 2;
        dbgCtx.beginPath(); dbgCtx.moveTo(cx - 12, cy); dbgCtx.lineTo(cx + 12, cy); dbgCtx.moveTo(cx, cy - 12); dbgCtx.lineTo(cx, cy + 12); dbgCtx.stroke();
        const h = hitPos && toCss(hitPos);
        if (h) { dbgCtx.strokeStyle = '#ff9800'; dbgCtx.beginPath(); dbgCtx.arc(h.x, h.y, 10, 0, 2 * Math.PI); dbgCtx.stroke(); }
      }
      const a = anchorPos && toCss(anchorPos);                // la marque reste fixe dans la pièce
      if (a) {
        dbgCtx.fillStyle = 'rgba(0,200,83,.85)';
        dbgCtx.beginPath(); dbgCtx.arc(a.x, a.y, 14, 0, 2 * Math.PI); dbgCtx.fill();
        dbgCtx.fillStyle = '#fff'; dbgCtx.font = '14px system-ui'; dbgCtx.textAlign = 'center';
        dbgCtx.fillText(`${anchorDist.toFixed(1)} m`, a.x, a.y - 22);
      }
    }
    if (now - lastHud > 250) {
      lastHud = now;
      const sec = (now - t0) / 1000;
      $('hud').textContent =
        `rendu ${(frames / sec).toFixed(0)} img/s · détection ${(inferCount / sec).toFixed(1)} /s\n` +
        `lecture caméra ${msGrab.toFixed(1)} ms · MediaPipe ${msDetect.toFixed(1)} ms\n` +
        `buste : ${level} · ${det && now - detAt < LOST_AFTER_MS ? 'suivi' : 'perdu'}\n` +
        `lumière : ${probe ? tint.map((v) => v.toFixed(2)).join(' / ') : 'indisponible'}\n` +
        `sol visé : ${!hitSource ? 'hit-test indisponible' : hitDist === null ? 'aucun plan détecté' : hitDist.toFixed(2) + ' m'}\n` +
        `marque : ${!anchorCmd.supported ? 'anchors indisponible' : !anchor ? 'non posée' : anchorDist === null ? 'perdue de vue' : anchorDist.toFixed(2) + ' m'}${anchorErr ? ' (' + anchorErr + ')' : ''}\n` +
        `options : ${enabled.join(', ')}`;
    }
  };

  xr.addEventListener('end', () => {
    document.body.classList.remove('ar');
    session = null;
    say('Session AR terminée.');
  });
  xr.requestAnimationFrame(onFrame);
}

init();
