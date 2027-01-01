import { defineConfig } from 'vite';
import { existsSync, readFileSync, writeFileSync, statSync, createReadStream, cpSync, copyFileSync } from 'node:fs';
import { resolve, join, extname, sep } from 'node:path';
import { opencvWithoutEval } from './tools/opencv-sans-eval.mjs';
import { siteHeaders } from './tools/site-headers.mjs';

// localhost est un contexte sécurisé : caméra, WebGPU, WebXR et Service Worker fonctionnent sans HTTPS.
// Pour ouvrir le projet depuis un AUTRE appareil (téléphone, autre PC du réseau) il faut HTTPS :
//   npm run dev:https      → https://<IP du PC>:5173
//   npm run preview:https  → https://<IP du PC>:4173 (version construite)
//
// Certificat :
//  1. certs/dev-cert.pem + certs/dev-key.pem s'ils existent (mkcert, voir README) : reconnus par le PC,
//     donc pas d'avertissement et le Service Worker fonctionne aussi en HTTPS ;
//  2. sinon certificat auto-signé (plugin-basic-ssl) : avertissement à accepter dans le navigateur,
//     et Chrome refuse alors d'enregistrer le Service Worker.
// Les fichiers de certs/ sont propres à chaque PC et ne sont jamais committés (.gitignore).
const CERT = 'certs/dev-cert.pem';
const KEY = 'certs/dev-key.pem';
const hasLocalCert = existsSync(CERT) && existsSync(KEY);

// Racine du site : src/ (index.html, pages/, scripts/, assets/, sw.mjs, manifest.webmanifest).
// L'adresse /pages/home.html correspond donc au fichier src/pages/home.html.
const ROOT = resolve('src');

// Fichiers servis TELS QUELS, à la même adresse, en développement comme après le build (rôle de l'ancien
// dossier public/) : Vite ne doit ni les renommer ni les transformer.
//  - sw.mjs : un Service Worker doit garder une adresse fixe, à la racine du site ;
//  - manifest.webmanifest, icônes, vêtements (lus par le catalogue et le Service Worker) ;
//  - assets/lib : OpenCV.js (11 Mo) et MoveNet (modèle), chargés à l'exécution par leur adresse.
// garments/sources (photos originales) n'est pas publié.
const STATIC = ['sw.mjs', 'manifest.webmanifest', 'assets/icons', 'assets/garments', 'assets/lib'];
const NOT_PUBLISHED = [join('assets', 'garments', 'sources')];
const TYPES = {
  '.mjs': 'text/javascript', '.js': 'text/javascript', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.wasm': 'application/wasm', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.task': 'application/octet-stream', '.md': 'text/plain; charset=utf-8',
};

function staticFiles() {
  const isStatic = (rel) => STATIC.some((p) => rel === p || rel.startsWith(p + '/'))
    && !NOT_PUBLISHED.some((p) => rel.split('/').join(sep).startsWith(p));
  const OPENCV = 'assets/lib/opencv.js'; // servi sans « new Function » : voir tools/opencv-sans-eval.mjs
  const opencv = () => opencvWithoutEval(readFileSync(join(ROOT, OPENCV), 'utf8'));
  let outDir, opencvDev;
  return {
    name: 'smartmirror-static-files',
    configResolved(config) { outDir = config.build.outDir; },
    // Développement : servis directement depuis src/, avant les transformations de Vite.
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const rel = decodeURIComponent((req.url ?? '').split('?')[0]).replace(/^\/+/, '');
        const file = join(ROOT, rel);
        if (!isStatic(rel) || !file.startsWith(ROOT) || !existsSync(file) || !statSync(file).isFile()) return next();
        res.setHeader('Content-Type', TYPES[extname(file)] ?? 'application/octet-stream');
        if (rel === 'sw.mjs') res.setHeader('Cache-Control', 'no-cache');
        if (rel === OPENCV) return res.end(opencvDev ??= opencv());
        createReadStream(file).pipe(res);
      });
    },
    // Build : copiés dans dist/ à la même adresse.
    closeBundle() {
      for (const p of STATIC) {
        const from = join(ROOT, p);
        const to = join(outDir, p);
        if (statSync(from).isFile()) copyFileSync(from, to);
        else cpSync(from, to, { recursive: true, filter: (src) => !NOT_PUBLISHED.some((x) => src.startsWith(join(ROOT, x))) });
      }
      writeFileSync(join(outDir, OPENCV), opencv());
    },
  };
}

// IWER (appareil WebXR émulé, ?xr=emulateur) : ses modules WebGL sont remplacés par des coquilles vides, en
// développement comme au build. Il ne reste que sa voie WebGPU (XRGPUBinding).
const IWER_STUBS = {
  'layers/XRWebGLLayer.js': 'export class XRLayer extends EventTarget {}\nexport const XRWebGLLayer = undefined;',
  'depth/XRWebGLBinding.js': 'export const XRWebGLBinding = undefined;\nexport class XRWebGLDepthInformation {}',
  'host/XRHostWebGLBinding.js': 'export const XRHostWebGLBinding = undefined;',
};
function iwerWebGPUOnly() {
  const POLYFILL = '\0iwer-layers-polyfill';
  return {
    name: 'smartmirror-iwer-webgpu-only',
    enforce: 'pre',
    resolveId(id) { return id === 'webxr-layers-polyfill' ? POLYFILL : null; },
    load(id) {
      if (id === POLYFILL) return 'export default class {}';
      const m = id.split('?')[0].replaceAll('\\', '/').match(/\/iwer\/lib\/(.+)$/);
      return (m && IWER_STUBS[m[1]]) ?? null;
    },
  };
}

export default defineConfig(async ({ mode }) => {
  const https = mode === 'https' && hasLocalCert
    ? { cert: readFileSync(CERT), key: readFileSync(KEY) }
    : undefined;
  const plugins = [staticFiles(), iwerWebGPUOnly()];
  if (mode === 'https' && !hasLocalCert) {
    const { default: basicSsl } = await import('@vitejs/plugin-basic-ssl').catch(() => ({ default: null }));
    if (basicSsl) plugins.push(basicSsl({ name: 'smartmirror-ar' }));
  }
  return {
    root: ROOT,
    publicDir: false, // plus de dossier public/ : voir staticFiles()
    plugins,
    optimizeDeps: { exclude: ['iwer'] }, // sinon Vite le prépare sans passer par iwerWebGPUOnly
    server: { host: true, port: 5173, https },
    preview: { host: true, port: 4173, https, headers: siteHeaders(readFileSync('netlify.toml', 'utf8')) },
    build: {
      target: 'es2022',
      outDir: resolve('dist'),
      emptyOutDir: true,
      rollupOptions: {
        input: {
          main:     resolve(ROOT, 'index.html'),
          home:     resolve(ROOT, 'pages/home.html'),
          cart:     resolve(ROOT, 'pages/cart.html'),
          checkout: resolve(ROOT, 'pages/checkout.html'),
          merci:    resolve(ROOT, 'pages/merci.html'),
          info:     resolve(ROOT, 'pages/info.html'),
          // pages/tests/webxr-lab.html (labo de Salma) n'est pas publiée : elle dessine en WebGL, exclu du projet.
        },
      },
    },
  };
});
