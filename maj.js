// Hors ligne et mise à jour. Une nouvelle version se télécharge en entier en arrière-plan, puis attend ;
// elle prend la place (et la page se recharge) seulement hors d'une série, pour ne rien interrompre.
(function () {
  'use strict';
  if (!('serviceWorker' in navigator)) return;
  let reg = null, demande = false;
  const occupe = () => location.hash === '#s';
  function appliquer() {
    if (!reg?.waiting || !navigator.serviceWorker.controller || occupe()) return;
    demande = true; reg.waiting.postMessage('SKIP_WAITING');
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (demande) { demande = false; location.reload(); } });
  window.addEventListener('load', async () => {
    try { reg = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }); } catch (_) { return; }
    const suivre = worker => worker?.addEventListener('statechange', () => { if (worker.state === 'installed') appliquer(); });
    reg.addEventListener('updatefound', () => suivre(reg.installing));
    suivre(reg.installing);
    appliquer();
    window.addEventListener('hashchange', appliquer);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().then(appliquer).catch(() => {}); });
  });
}());
