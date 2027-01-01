// Page cart.html : script séparé de la page, car la politique de sécurité (netlify.toml) interdit le code dans le HTML.
function getCart() { try { return JSON.parse(localStorage.getItem('sm_cart') || '[]'); } catch { return []; } }
function saveCart(c) { try { localStorage.setItem('sm_cart', JSON.stringify(c)); } catch {} }

function render() {
  const cart = getCart();
  const itemsEl = document.getElementById('cart-items');
  const summaryEl = document.getElementById('summary-lines');

  if (!cart.length) {
    document.getElementById('page').innerHTML = `
      <div class="empty-cart" style="grid-column:1/-1">
        <div style="font-size:2.5rem">🛍</div>
        <p>Votre panier est vide.</p>
        <a href="/pages/home.html" class="btn-back">Voir le catalogue</a>
      </div>`;
    return;
  }

  itemsEl.innerHTML = cart.map((item, i) => `
    <div class="item" data-index="${i}">
      <div class="item-img"><img src="${item.texture}" alt="${item.name}" /></div>
      <div class="item-info">
        <div class="item-name">${item.name}</div>
        <div class="item-meta">Taille ${item.size}</div>
        <div class="item-controls">
          <button class="qty-btn" data-action="dec" data-index="${i}">−</button>
          <span class="qty-val">${item.qty}</span>
          <button class="qty-btn" data-action="inc" data-index="${i}">+</button>
        </div>
      </div>
      <div style="display:flex;flex-direction:column;align-items:flex-end;gap:.5rem">
        <div class="item-price">${item.price * item.qty} DT</div>
        <button class="item-remove" data-index="${i}">Retirer</button>
      </div>
    </div>`).join('');

  const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
  summaryEl.innerHTML = cart.map(i => `
    <div class="summary-line"><span>${i.name} ×${i.qty}</span><span>${i.price * i.qty} DT</span></div>`).join('')
    + `<div class="summary-line total"><span>Total</span><span class="val">${subtotal} DT</span></div>`;

  itemsEl.addEventListener('click', e => {
    const btn = e.target.closest('[data-action],[data-index].item-remove');
    if (!btn) return;
    const idx = parseInt(btn.dataset.index);
    const c = getCart();
    if (btn.classList.contains('item-remove')) {
      c.splice(idx, 1);
    } else if (btn.dataset.action === 'inc') {
      c[idx].qty++;
    } else if (btn.dataset.action === 'dec') {
      if (c[idx].qty > 1) c[idx].qty--; else c.splice(idx, 1);
    }
    saveCart(c);
    render();
  });
}

render();
