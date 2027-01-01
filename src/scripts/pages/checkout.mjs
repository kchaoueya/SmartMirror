// Page checkout.html : script séparé de la page, car la politique de sécurité (netlify.toml) interdit le code dans le HTML.
function getCart() { try { return JSON.parse(localStorage.getItem('sm_cart') || '[]'); } catch { return []; } }

/* Summary */
const cart = getCart();
if (!cart.length) { window.location.href = '/pages/cart.html'; }

const subtotal = cart.reduce((s, i) => s + i.price * i.qty, 0);
document.getElementById('s-items').innerHTML = cart.map(i => `
  <div class="s-item">
    <div class="s-img"><img src="${i.texture}" alt="${i.name}" /></div>
    <div class="s-name">${i.name}<br><small style="color:var(--muted)">Taille ${i.size} · ×${i.qty}</small></div>
    <div class="s-price">${i.price * i.qty} DT</div>
  </div>`).join('');
document.getElementById('s-lines').innerHTML = `
  <div class="s-line"><span>Sous-total</span><span>${subtotal} DT</span></div>
  <div class="s-line"><span>Livraison</span><span style="color:var(--neu-fg)">Gratuite</span></div>
  <div class="s-total"><span>Total</span><span>${subtotal} DT</span></div>`;

/* Payment options */
let selectedMethod = 'cod';
document.querySelectorAll('.pay-option').forEach(opt => {
  opt.addEventListener('click', () => {
    document.querySelectorAll('.pay-option').forEach(o => o.classList.remove('selected'));
    opt.classList.add('selected');
    selectedMethod = opt.dataset.method;
  });
});

/* Validation + submit */
function req(id, errId, check) {
  const el = document.getElementById(id);
  const ok = check(el.value.trim());
  el.classList.toggle('err', !ok);
  document.getElementById(errId).classList.toggle('show', !ok);
  return ok;
}

document.getElementById('checkout-form').addEventListener('submit', e => {
  e.preventDefault();
  const ok = [
    req('f-prenom',  'e-prenom',  v => v.length > 0),
    req('f-nom',     'e-nom',     v => v.length > 0),
    req('f-tel',     'e-tel',     v => /^[+\d\s]{8,}$/.test(v)),
    req('f-adresse', 'e-adresse', v => v.length > 0),
    req('f-ville',   'e-ville',   v => v.length > 0),
    req('f-wilaya',  'e-wilaya',  v => v.length > 0),
  ].every(Boolean);
  if (!ok) return;

  const order = {
    id: 'SM-' + Date.now().toString(36).toUpperCase(),
    date: new Date().toLocaleDateString('fr-TN'),
    items: cart,
    total: subtotal,
    payment: selectedMethod,
    shipping: {
      prenom: document.getElementById('f-prenom').value.trim(),
      nom:    document.getElementById('f-nom').value.trim(),
      tel:    document.getElementById('f-tel').value.trim(),
      adresse:document.getElementById('f-adresse').value.trim(),
      ville:  document.getElementById('f-ville').value.trim(),
      wilaya: document.getElementById('f-wilaya').value,
      note:   document.getElementById('f-note').value.trim(),
    }
  };
  try { localStorage.setItem('sm_last_order', JSON.stringify(order)); localStorage.removeItem('sm_cart'); } catch {}
  window.location.href = '/pages/merci.html';
});
