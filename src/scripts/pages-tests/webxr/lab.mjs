// Propriétaire : Salma — labo WebXR (page de test src/pages/tests/webxr-lab.html).
// Teste, une par une, les fonctionnalités de la WebXR Device API citées par l'encadrant, sans toucher à l'application.
import * as THREE from 'three';
import { FEATURES } from './features/index.mjs';
import { runFeature } from './xr-session.mjs';
import { drawMarker } from './marker.mjs';

const $ = (id) => document.getElementById(id);
const VERDICT = { oui: 'Utilisable', possible: 'Possible', non: 'Pas pour nous' };
const results = {}; // id -> texte du dernier essai (pour le rapport)
let session = null;

// ---------- Journal ----------
function log(text, level = 'info') {
  const line = document.createElement('div');
  line.className = level;
  line.textContent = `${new Date().toLocaleTimeString()}  ${text}`;
  $('log').prepend(line);
  (level === 'error' ? console.warn : console.log)('[webxr-lab]', text);
}

// ---------- Support du navigateur ----------
async function checkSupport() {
  const rows = [
    ['Contexte sécurisé (HTTPS)', window.isSecureContext],
    ['navigator.xr', 'xr' in navigator],
  ];
  for (const mode of ['inline', 'immersive-ar', 'immersive-vr']) {
    rows.push([`Session ${mode}`, navigator.xr ? await navigator.xr.isSessionSupported(mode).catch(() => false) : false]);
  }
  rows.push(['XRWebGLBinding (layers)', typeof XRWebGLBinding !== 'undefined']);
  rows.push(['XRGPUBinding (WebXR + WebGPU)', typeof XRGPUBinding !== 'undefined']);
  $('support').replaceChildren(...rows.map(([k, ok]) => {
    const li = document.createElement('li');
    li.className = ok ? 'ok' : 'ko';
    li.textContent = `${ok ? '✔' : '✘'} ${k}`;
    return li;
  }));
  results.support = rows.map(([k, ok]) => `${k} : ${ok ? 'oui' : 'non'}`).join('\n');
  if (!window.isSecureContext) log('Page non sécurisée : WebXR exige HTTPS (ou localhost).', 'error');
}

// ---------- Overlay (dom-overlay) ----------
const ui = {
  overlay: $('overlay'),
  canvas: $('depth'),
  info: (t) => { $('xr-info').textContent = t; },
  log,
  addButton(label, fn) {
    const b = document.createElement('button');
    b.textContent = label;
    b.addEventListener('click', fn);
    $('xr-buttons').append(b);
    return b;
  },
  markerWidthMeters: () => Math.max(1, Number($('marker-cm').value) || 15) / 100,
  ended() {
    session = null;
    ui.overlay.hidden = true;
    $('xr-buttons').replaceChildren();
    ui.info('');
    setBusy(false);
  },
};
// Un toucher sur un bouton de l'overlay ne doit pas être aussi un « select » dans la scène AR.
ui.overlay.addEventListener('beforexrselect', (e) => { if (e.target.closest('button')) e.preventDefault(); });
$('xr-exit').addEventListener('click', () => session?.end());

function setBusy(busy) {
  for (const b of document.querySelectorAll('[data-xr]')) b.disabled = busy;
}

async function test(feature) {
  if (session) return;
  setBusy(true);
  ui.overlay.hidden = false;
  ui.info(`${feature.title} — démarrage…`);
  try {
    session = await runFeature(THREE, feature, ui);
    results[feature.id] = `session ouverte (${session.enabledFeatures ? session.enabledFeatures.join(', ') : 'liste inconnue'})`;
    log(`« ${feature.id} » : session ouverte.`);
  } catch (e) {
    results[feature.id] = `refusée : ${e.name} — ${e.message}`;
    log(`« ${feature.id} » refusée : ${e.name} — ${e.message}`, 'error');
    ui.ended();
  }
  $(`res-${feature.id}`).textContent = results[feature.id];
}

// ---------- Vérification groupée : une seule session avec tout en optionnel ----------
async function checkAll() {
  if (session) return;
  if (!navigator.xr || !(await navigator.xr.isSessionSupported('immersive-ar').catch(() => false))) {
    log('immersive-ar non pris en charge : vérification groupée impossible.', 'error');
    return;
  }
  setBusy(true);
  try {
    const s = await navigator.xr.requestSession('immersive-ar', {
      optionalFeatures: FEATURES.map((f) => f.id),
      domOverlay: { root: ui.overlay },
      depthSensing: { usagePreference: ['cpu-optimized', 'gpu-optimized'], dataFormatPreference: ['luminance-alpha', 'float32'] },
    });
    const enabled = s.enabledFeatures;
    await s.end();
    if (!enabled) {
      log('Ce navigateur ne fournit pas session.enabledFeatures : testez chaque fonctionnalité avec son bouton.', 'error');
    } else {
      for (const f of FEATURES) {
        const ok = enabled.includes(f.id);
        results[`groupe-${f.id}`] = ok ? 'accordée' : 'non accordée';
        $(`grp-${f.id}`).textContent = ok ? '✔ accordée' : '✘ non accordée';
        $(`grp-${f.id}`).className = `grp ${ok ? 'ok' : 'ko'}`;
      }
      log(`Vérification groupée : ${enabled.join(', ')}`);
    }
  } catch (e) {
    log(`Vérification groupée refusée : ${e.name} — ${e.message}`, 'error');
  }
  setBusy(false);
}

// ---------- Rapport à copier ----------
async function copyReport() {
  const lines = [
    `Labo WebXR — ${new Date().toLocaleString()}`,
    `Navigateur : ${navigator.userAgent}`,
    '', '[Support]', results.support ?? '(non vérifié)',
    '', '[Vérification groupée]',
    ...FEATURES.map((f) => `${f.id} : ${results[`groupe-${f.id}`] ?? '—'}`),
    '', '[Essais individuels]',
    ...FEATURES.map((f) => `${f.id} : ${results[f.id] ?? 'non testé'}`),
  ];
  const text = lines.join('\n');
  try {
    await navigator.clipboard.writeText(text);
    log('Rapport copié dans le presse-papiers.');
  } catch {
    $('report').value = text; // presse-papiers refusé : on l'affiche pour copie manuelle
    $('report').hidden = false;
    log('Copie automatique refusée : rapport affiché sous le journal.', 'error');
  }
}

// ---------- Cartes ----------
function card(f) {
  const el = document.createElement('article');
  el.className = `card v-${f.verdict}`;
  el.innerHTML = `
    <header><h3></h3><span class="badge"></span></header>
    <p><b>C’est quoi :</b> <span data-k="what"></span></p>
    <p><b>Pour nous :</b> <span data-k="forUs"></span></p>
    <p><b>Test :</b> <span data-k="howTo"></span></p>
    <p class="meta">requestSession : <code data-k="feat"></code> · <span class="grp" id="grp-${f.id}">—</span></p>
    <button data-xr>Tester</button> <small id="res-${f.id}"></small>`;
  el.querySelector('h3').textContent = `${f.title} (${f.id})`;
  el.querySelector('.badge').textContent = VERDICT[f.verdict];
  for (const k of ['what', 'forUs', 'howTo']) el.querySelector(`[data-k="${k}"]`).textContent = f[k];
  el.querySelector('[data-k="feat"]').textContent =
    `${f.modes.join(' / ')} · obligatoire [${f.required.join(', ')}] · optionnelle [${f.optional.join(', ')}]`;
  el.querySelector('button').addEventListener('click', () => test(f));
  return el;
}

$('cards').replaceChildren(...FEATURES.map(card));
$('check-all').addEventListener('click', checkAll);
$('copy').addEventListener('click', copyReport);
drawMarker(512, $('marker'));
checkSupport();
