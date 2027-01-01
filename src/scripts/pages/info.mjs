// Page info.html : script séparé de la page, car la politique de sécurité (netlify.toml) interdit le code dans le HTML.
const FAQ = [
  { q: "Sur quel navigateur fonctionne l'essayage AR ?", a: "L'essayage AR nécessite Chrome ou Edge en version récente sur desktop ou Android. Il n'est pas disponible sur Safari ni sur iOS pour le moment, en raison des limitations WebGPU sur ces plateformes." },
  { q: "Je ne vois pas le vêtement s'afficher — que faire ?", a: "Assure-toi de te placer à 1,5–2 m de la caméra, de face, avec les épaules ET les hanches visibles. Un bon éclairage aide MoveNet à te détecter. Si le problème persiste, vérifie que WebGPU est activé dans chrome://flags." },
  { q: "Les articles sont-ils vérifiés avant publication ?", a: "Oui. Chaque article est examiné par notre équipe avant d'être mis en ligne. On vérifie l'état déclaré, les photos et la cohérence de la description." },
  { q: "Puis-je retourner un article ?", a: "En cas de non-conformité avérée (état réel très différent de la description), tu disposes de 48 h après réception pour nous contacter. On étudie chaque cas individuellement." },
  { q: "Combien de temps prend la livraison ?", a: "Entre 3 et 7 jours ouvrables partout en Tunisie. Un SMS de suivi te sera envoyé dès la prise en charge du colis." },
  { q: "Comment payer ?", a: "Uniquement à la livraison (espèces) ou par virement bancaire. Les coordonnées bancaires sont communiquées par SMS après confirmation de commande." },
  { q: "Je veux vendre — comment ça se passe ?", a: "Envoie-nous ta liste d'articles avec photos à contact@smartmirror.tn. On prépare la fiche et la texture AR sous 48 h, puis on met l'article en ligne. Commission de 10 % à la vente, livraison gérée par SmartMirror." },
];

document.getElementById('faq-list').innerHTML = FAQ.map((f, i) => `
  <div class="faq-item" id="faq-${i}">
    <button class="faq-q" aria-expanded="false" aria-controls="faq-a-${i}">
      ${f.q}<span class="faq-icon">+</span>
    </button>
    <div class="faq-a" id="faq-a-${i}">${f.a}</div>
  </div>`).join('');

document.getElementById('faq-list').addEventListener('click', e => {
  const btn = e.target.closest('.faq-q');
  if (!btn) return;
  const item = btn.closest('.faq-item');
  const isOpen = item.classList.contains('open');
  document.querySelectorAll('.faq-item.open').forEach(el => el.classList.remove('open'));
  if (!isOpen) item.classList.add('open');
});

/* Hash routing */
const SECTIONS = ['comment-ca-marche', 'a-propos', 'vendre', 'faq', 'conditions'];

function showSection(id) {
  const target = SECTIONS.includes(id) ? id : 'comment-ca-marche';
  SECTIONS.forEach(s => {
    document.getElementById('section-' + s)?.classList.toggle('active', s === target);
  });
  document.querySelectorAll('.sidebar a').forEach(a => {
    a.classList.toggle('active', a.dataset.section === target);
  });
  document.title = 'SmartMirror — ' + (document.querySelector('.sidebar a.active')?.textContent.trim().replace(/^.\s*/, '') || 'Infos');
}

window.addEventListener('hashchange', () => showSection(location.hash.slice(1)));
showSection(location.hash.slice(1));
