// Panneau « Essayage ancré (WebXR) » : consigne mesurée par la session, bouton pour recadrer l'image et,
// avec ?xr=emulateur, réglages pour déplacer l'appareil émulé (sur un vrai appareil, c'est l'utilisateur qui bouge).
const $ = (id) => document.getElementById(id);
const MOVES = ['forward', 'height', 'yaw', 'pitch', 'roll'];

/**
 * @param {object} o
 * @param {() => void} o.onHang  ancrer l'image sur le mur visé
 * @param {{move(pose:object):void}|null} o.emulator  appareil émulé, null sur un vrai appareil
 */
export function bindXRPanel({ onHang, emulator }) {
  $('xr-hang').addEventListener('click', onHang);
  const sliders = MOVES.map((id) => $(`xr-${id}`));
  const apply = () => emulator.move(Object.fromEntries(MOVES.map((id, i) => [id, +sliders[i].value])));
  $('xr-emulator').hidden = !emulator;
  if (!emulator) return;
  sliders.forEach((s) => s.addEventListener('input', apply));
  $('xr-center').addEventListener('click', () => { sliders.forEach((s) => { s.value = s.defaultValue; }); apply(); });
}

/** À appeler à chaque image : n'écrit dans la page que si le texte change. */
export function updateXRPanel(status) {
  const on = Boolean(status?.active && status.guide);
  const panel = $('xr-panel');
  if (panel.hidden === on) panel.hidden = !on;
  if (!on) return;
  const out = $('xr-guide');
  if (out.textContent !== status.guide.text) out.textContent = status.guide.text;
  out.classList.toggle('ok', status.guide.ok);
}
