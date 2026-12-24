// Hors ligne et mise à jour. Une nouvelle version se télécharge en entier en arrière-plan, puis attend ;
// elle prend la place (et la page se recharge) seulement hors d'une série, pour ne rien interrompre. Exception : à
// l'ouverture de la page, tant que rien n'a été touché, une version déjà en attente s'applique aussi dans une série
// (enregistrée, elle reprend au même endroit).
(function () {
  'use strict';
  if (!('serviceWorker' in navigator)) return;
  let reg = null, demande = false, touche = false, forcee = false;
  const occupe = () => location.hash === '#s';
  for (const type of ['pointerdown', 'keydown']) addEventListener(type, () => { touche = true; }, { once: true, capture: true });
  function appliquer(ouverture) {
    if (!reg?.waiting || !navigator.serviceWorker.controller || ouverture !== true && occupe()) return;
    demande = true; forcee = ouverture === true && occupe(); reg.waiting.postMessage('SKIP_WAITING');
  }
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (!demande) return;
    demande = false;
    // La prise de relais peut tarder : si l'on s'est mis à répondre entre-temps, la page se recharge en quittant la série.
    if (forcee && touche && occupe()) addEventListener('hashchange', () => location.reload(), { once: true });
    else location.reload();
  });
  window.addEventListener('load', async () => {
    try { reg = await navigator.serviceWorker.register('./sw.js', { scope: './', updateViaCache: 'none' }); } catch (_) { return; }
    const suivre = worker => worker?.addEventListener('statechange', () => { if (worker.state === 'installed') appliquer(); });
    reg.addEventListener('updatefound', () => suivre(reg.installing));
    suivre(reg.installing);
    appliquer(!touche);
    window.addEventListener('hashchange', appliquer);
    document.addEventListener('visibilitychange', () => { if (!document.hidden) reg.update().then(appliquer).catch(() => {}); });
  });
}());
