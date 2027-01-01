// Propriétaire : Eya — volet PWA : enregistrement du Service Worker et badge « Hors ligne ».

/**
 * Enregistre src/sw.mjs (servi à la racine : /sw.mjs).
 * Uniquement en production (npm run build + npm run preview) : en développement, le cache
 * empêcherait de voir les modifications du code (Vite recharge les fichiers à chaque sauvegarde).
 */
export function registerServiceWorker() {
  if (!('serviceWorker' in navigator)) {
    console.warn('[PWA] Service Worker non pris en charge par ce navigateur.');
    return;
  }
  if (!import.meta.env.PROD) {
    console.info('[PWA] Service Worker désactivé en développement.');
    // Un Service Worker installé AVANT (npm run preview, ancienne version) contrôle encore cette adresse et
    // sert d'anciens fichiers depuis son cache : mélange de vieux et de nouveaux modules, l'application ne
    // démarre plus. En développement, on le désinstalle et on vide ses caches.
    navigator.serviceWorker.getRegistrations().then(async (regs) => {
      if (!regs.length) return;
      await Promise.all(regs.map((r) => r.unregister()));
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith('smartmirror-')).map((n) => caches.delete(n)));
      console.warn('[PWA] Ancien Service Worker supprimé : rechargez la page pour utiliser les fichiers à jour.');
    }).catch(() => {});
    return;
  }
  // Après le chargement de la page, pour ne pas ralentir le démarrage.
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.mjs');
      console.info('[PWA] Service Worker enregistré, portée :', reg.scope);
    } catch (e) {
      console.error('[PWA] Échec de l\'enregistrement du Service Worker :', e);
    }
  });
}

/** Affiche le badge « Hors ligne » quand la connexion est perdue, le cache quand elle revient. */
export function setupOfflineBadge(badge = document.getElementById('offline-badge')) {
  const update = () => { badge.hidden = navigator.onLine; };
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  update(); // état au lancement (l'application peut démarrer déjà hors ligne)
}
