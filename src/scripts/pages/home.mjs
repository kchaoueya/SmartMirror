// Page home.html : script séparé de la page, car la politique de sécurité (netlify.toml) interdit le code dans le HTML.
const META = {
  'tshirt-strass': { price:25, condition:'Bon état',      sizes:['S','M','L'],    vendor:'Maryem B.', desc:'T-shirt blanc pailleté, porté deux fois seulement. Très bonne qualité, coupe droite.' },
  'tshirt-raye':   { price:18, condition:'Très bon état', sizes:['XS','S','M'],   vendor:'Farah K.',  desc:'Rayures marines classiques, impeccable après lavage. Tissu léger parfait pour l\'été.' },
  'pull-gris':     { price:32, condition:'Bon état',      sizes:['M','L','XL'],   vendor:'Nour A.',   desc:'Pull chaud pour l\'hiver, coloris gris chiné doux. Matière douce et confortable.' },
  'pull-jaune':    { price:28, condition:'Neuf',          sizes:['S','M'],        vendor:'Sana M.',   desc:'Pull soleil jamais porté, encore étiqueté. Couleur tendance, coupe oversize légère.' },
  'sweat':         { price:45, condition:'Très bon état', sizes:['L','XL','XXL'], vendor:'Lina T.',   desc:'Sweat oversize tendance, super confortable. Intérieur molletonné doux, idéal au quotidien.' },
};

let allGarments = [];
let currentCat = 'all';
let activeGarment = null;
let selectedSize = null;

/* ── CART ── */
function getCart() {
  try { return JSON.parse(localStorage.getItem('sm_cart') || '[]'); } catch { return []; }
}
function saveCart(cart) {
  try { localStorage.setItem('sm_cart', JSON.stringify(cart)); } catch {}
}
function cartCount() { return getCart().reduce((n, i) => n + i.qty, 0); }
function updateBadge() {
  const n = cartCount();
  const badge = document.getElementById('cart-badge');
  badge.textContent = n;
  badge.hidden = n === 0;
}

function addToCart() {
  if (!activeGarment) return;
  const m = META[activeGarment.id];
  const size = selectedSize || m.sizes[0];
  const cart = getCart();
  const existing = cart.find(i => i.id === activeGarment.id && i.size === size);
  if (existing) existing.qty++;
  else cart.push({ id: activeGarment.id, name: activeGarment.name, price: m.price, size, texture: activeGarment.texture, qty: 1 });
  saveCart(cart);
  updateBadge();
  showToast(`${activeGarment.name} ajouté au panier ✓`);
  closePanel();
}

/* ── TOAST ── */
let toastTimer;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

/* ── PANEL ── */
function openPanel(g) {
  activeGarment = g;
  selectedSize = null;
  const m = META[g.id] || { price:30, condition:'Bon état', sizes:['M'], vendor:'Vendeur', desc:'' };

  document.getElementById('panel-img').src = g.texture;
  document.getElementById('panel-img').alt = g.name;
  document.getElementById('panel-vendor').textContent = m.vendor;
  document.getElementById('panel-name').textContent = g.name;
  document.getElementById('panel-price').innerHTML = `${m.price} <span>DT</span>`;
  document.getElementById('panel-desc').textContent = m.desc;
  document.getElementById('btn-ar').href = `/#${g.id}`;

  const sizesEl = document.getElementById('panel-sizes');
  sizesEl.innerHTML = m.sizes.map((s, i) =>
    `<button class="size-btn${i === 0 ? ' selected' : ''}" data-size="${s}">${s}</button>`
  ).join('');
  selectedSize = m.sizes[0];

  sizesEl.addEventListener('click', e => {
    const btn = e.target.closest('.size-btn');
    if (!btn) return;
    sizesEl.querySelectorAll('.size-btn').forEach(b => b.classList.remove('selected'));
    btn.classList.add('selected');
    selectedSize = btn.dataset.size;
  }, { once: false });

  document.getElementById('backdrop').classList.add('show');
  document.getElementById('panel').classList.add('show');
  document.body.style.overflow = 'hidden';
}

function closePanel() {
  document.getElementById('backdrop').classList.remove('show');
  document.getElementById('panel').classList.remove('show');
  document.body.style.overflow = '';
  activeGarment = null;
}

document.getElementById('panel-close').addEventListener('click', closePanel);
document.getElementById('backdrop').addEventListener('click', closePanel);
document.getElementById('btn-add-cart').addEventListener('click', addToCart);

/* ── CATALOG ── */
async function loadCatalog() {
  const res = await fetch('/assets/garments/catalog.json');
  const data = await res.json();
  allGarments = data.garments;
  document.getElementById('stat-count').textContent = allGarments.length;
  renderGrid();
}

function renderGrid() {
  const filtered = currentCat === 'all' ? allGarments : allGarments.filter(g => g.category === currentCat);
  document.getElementById('count').textContent = `${filtered.length} article${filtered.length !== 1 ? 's' : ''}`;

  if (!filtered.length) {
    document.getElementById('grid').innerHTML = '<div class="empty">Aucun article dans cette catégorie.</div>';
    return;
  }
  document.getElementById('grid').innerHTML = filtered.map(g => {
    const m = META[g.id] || { price:30, condition:'Bon état', sizes:['M'], vendor:'Vendeur', desc:'' };
    const isNew = m.condition === 'Neuf';
    return `
      <article class="card" data-id="${g.id}">
        <div class="card-img">
          <img src="${g.texture}" alt="${g.name}" loading="lazy" />
          <div class="card-badges"><span class="badge ${isNew ? 'badge-new' : 'badge-cond'}">${m.condition}</span></div>
          <span class="badge-size">${m.sizes[0]}</span>
        </div>
        <div class="card-body">
          <div class="card-vendor">${m.vendor}</div>
          <div class="card-name">${g.name}</div>
          <div class="card-desc">${m.desc.slice(0,60)}…</div>
          <div class="card-footer">
            <div class="card-price">${m.price} <span>DT</span></div>
            <button class="btn-dark">Voir</button>
          </div>
        </div>
      </article>`;
  }).join('');

  document.getElementById('grid').querySelectorAll('.card').forEach(card => {
    card.addEventListener('click', () => {
      const g = allGarments.find(g => g.id === card.dataset.id);
      if (g) openPanel(g);
    });
  });
}

document.getElementById('filters').addEventListener('click', e => {
  const btn = e.target.closest('.chip');
  if (!btn) return;
  document.querySelectorAll('.chip').forEach(c => c.classList.remove('active'));
  btn.classList.add('active');
  currentCat = btn.dataset.cat;
  renderGrid();
});

updateBadge();
loadCatalog().catch(() => {
  document.getElementById('grid').innerHTML = '<div class="empty">Impossible de charger le catalogue.</div>';
});
