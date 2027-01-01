// Page merci.html : script séparé de la page, car la politique de sécurité (netlify.toml) interdit le code dans le HTML.
try {
  const order = JSON.parse(localStorage.getItem('sm_last_order') || 'null');
  if (!order) { window.location.href = '/pages/home.html'; }

  document.getElementById('order-id').textContent = order.id;
  document.getElementById('order-total').textContent = order.total + ' DT';

  document.getElementById('order-items').innerHTML = order.items.map(i => `
    <div class="item-row">
      <div class="item-img"><img src="${i.texture}" alt="${i.name}" /></div>
      <div><div class="item-name">${i.name}</div><div class="item-meta">Taille ${i.size} · ×${i.qty}</div></div>
      <div class="item-price">${i.price * i.qty} DT</div>
    </div>`).join('');

  const s = order.shipping;
  const payLabel = order.payment === 'cod' ? 'Paiement à la livraison' : 'Virement bancaire';
  document.getElementById('order-shipping').innerHTML = `
    <div class="info-line"><span>Nom</span><span>${s.prenom} ${s.nom}</span></div>
    <div class="info-line"><span>Téléphone</span><span>${s.tel}</span></div>
    <div class="info-line"><span>Adresse</span><span>${s.adresse}, ${s.ville}</span></div>
    <div class="info-line"><span>Gouvernorat</span><span>${s.wilaya}</span></div>
    <div class="info-line"><span>Paiement</span><span>${payLabel}</span></div>
    ${s.note ? `<div class="info-line"><span>Note</span><span>${s.note}</span></div>` : ''}`;
} catch { window.location.href = '/pages/home.html'; }
