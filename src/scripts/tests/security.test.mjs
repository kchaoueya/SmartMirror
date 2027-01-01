// Sécurité du site : politique CSP (netlify.toml), pages sans script intégré, OpenCV.js sans génération de code.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { dirname } from 'node:path';
import { siteHeaders } from '../../../tools/site-headers.mjs';
import { opencvWithoutEval } from '../../../tools/opencv-sans-eval.mjs';

const read = (path) => readFileSync(new URL(`../../../${path}`, import.meta.url), 'utf8');
const headers = siteHeaders(read('netlify.toml'));
const csp = Object.fromEntries(headers['Content-Security-Policy'].split(';').map((d) => d.trim().split(/\s+/)).map(([k, ...v]) => [k, v]));

test('CSP : scripts du site seulement, ni code dans le HTML, ni code fabriqué à partir de texte', () => {
  assert.deepEqual(csp['script-src'], ["'self'", "'wasm-unsafe-eval'"]);
  assert.deepEqual(csp['default-src'], ["'self'"]);
  for (const d of ['object-src', 'base-uri', 'frame-ancestors']) assert.deepEqual(csp[d], ["'none'"]);
  assert.ok(!/https?:|\*/.test(headers['Content-Security-Policy']), 'aucun site extérieur autorisé');
});

test('autres en-têtes : type de fichier, cadre, adresse d\'origine, caméra et WebXR réservés au site', () => {
  assert.equal(headers['X-Content-Type-Options'], 'nosniff');
  assert.equal(headers['X-Frame-Options'], 'DENY');
  assert.ok(headers['Referrer-Policy'] && headers['Strict-Transport-Security']);
  assert.match(headers['Permissions-Policy'], /camera=\(self\)/);
  assert.match(headers['Permissions-Policy'], /xr-spatial-tracking=\(self\)/);
});

test('pages publiées : aucun script intégré, aucune ressource extérieure (la CSP les bloquerait)', () => {
  const pages = readdirSync(new URL('../../pages/', import.meta.url)).filter((f) => f.endsWith('.html')).map((f) => `src/pages/${f}`);
  assert.ok(pages.length >= 5);
  for (const page of ['src/index.html', ...pages]) {
    const html = read(page);
    for (const [, attrs, code] of html.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
      assert.match(attrs, /src="\//, page); assert.equal(code.trim(), '', page);
    }
    assert.ok(!/<[^>]+\son\w+\s*=/i.test(html), `${page} : gestionnaire onclick=… dans le HTML`);
    assert.ok(!/<(?:link|script|img|iframe)[^>]+(?:href|src)="(?:https?:)?\/\//i.test(html), `${page} : ressource extérieure`);
  }
  assert.ok(!/url\(["']?(?:https?:)?\/\//.test(read('src/styles/fonts.css') + read('src/styles/styles.css')));
});

test('OpenCV.js modifié : fonctionne là où la génération de code est interdite, mêmes résultats que l\'original', async () => {
  const file = new URL('../../assets/lib/opencv.js', import.meta.url), path = fileURLToPath(file);
  const source = readFileSync(file, 'utf8');
  const load = async (code, strings) => {
    const mod = { exports: {} };
    const context = vm.createContext({ module: mod, exports: mod.exports, require: createRequire(file), __filename: path, __dirname: dirname(path), process, console, Buffer, setTimeout }, { codeGeneration: { strings, wasm: true } });
    vm.runInContext(code, context);
    let cv = mod.exports;
    if (!cv.Mat) await new Promise((r) => { cv.onRuntimeInitialized = r; });
    delete cv.then;
    return { cv, context };
  };
  const [a, b] = await Promise.all([load(source, true), load(opencvWithoutEval(source), false)]);
  assert.throws(() => vm.runInContext('new Function("return 1")', b.context)); // l'interdiction est bien active
  const compute = ({ cv }) => {
    const src = cv.matFromArray(4, 1, cv.CV_32FC2, [0, 0, 100, 0, 100, 100, 0, 100]);
    const dst = cv.matFromArray(4, 1, cv.CV_32FC2, [10, 5, 120, 9, 111, 130, 4, 99]);
    const H = cv.getPerspectiveTransform(src, dst), out = new cv.Mat();
    cv.perspectiveTransform(src, out, H);
    const gray = new cv.Mat(40, 40, cv.CV_8UC1, new cv.Scalar(7)), m = cv.mean(gray);
    const r = [...H.data64F, ...out.data32F, ...m, out.rows, gray.size().width];
    for (const x of [src, dst, H, out, gray]) x.delete();
    return r;
  };
  const expected = compute(a), got = compute(b);
  assert.equal(got.length, expected.length); assert.deepEqual(got, expected);
  assert.ok(Math.abs(got[9] - 10) < 1e-3);
  assert.throws(() => b.cv.getPerspectiveTransform(), (e) => /called with 0 arguments|invalid number of arguments/.test(e.message));
});

test('OpenCV.js : une autre version est refusée au lieu d\'être servie à moitié modifiée', () => {
  assert.throws(() => opencvWithoutEval('var cv = {}'), /introuvable/);
});
