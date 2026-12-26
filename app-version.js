// v25 : version du site bien visible en haut de chaque page, tirée de CONFIG.APP_VERSION (AGENTS §2).
(function () {
  'use strict';
  function show() {
    const version = String(window.CONFIG?.APP_VERSION || '').trim();
    if (!version || document.querySelector('.app-version-bar')) return;
    const bar = document.createElement('div');
    bar.className = 'app-version-bar';
    const label = document.createElement('span');
    label.className = 'app-version';
    label.textContent = 'Version ' + version;
    bar.append(label);
    const main = document.querySelector('body > main') || document.body.firstElementChild;
    document.body.insertBefore(bar, main);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show); else show();
}());

// v49 : numéro d'appareil anonyme joint aux avis, pour compter les appareils (AGENTS §3).
// UUID v4 tiré une fois par appareil, sans lien avec le prénom ; seuls 8 caractères partent,
// dans client.appVersion (« 49~1a2b3c4d », 32 caractères au plus selon le service).
(function () {
  'use strict';
  const KEY = 'hep-revisions-device-id';
  const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
  function deviceId() {
    try {
      let id = localStorage.getItem(KEY);
      if (!UUID.test(id || '')) { id = crypto.randomUUID(); localStorage.setItem(KEY, id); }
      return id;
    } catch (_) { return ''; }
  }
  window.HEPClient = {
    version(fallback = '') {
      const base = String(window.CONFIG?.APP_VERSION || fallback);
      const id = deviceId();
      return id ? (base + '~' + id.replace(/-/g, '').slice(0, 8)).slice(0, 32) : base;
    }
  };
}());

// v92 : compteur anonyme (visites et nombre de réponses, par jour local). Numéro tiré au hasard, propre au compteur :
// jamais celui des avis, pour qu'aucun rapprochement ne soit possible. Ni prénom, ni contenu, ni matière.
// L'instantané cumulé du jour part quand la page se cache ou se ferme, seulement s'il a changé ; un échec reste muet
// et repart plus tard. Rien ne part hors du site publié (ni localhost, ni fichier).
(function () {
  'use strict';
  const ETAT = 'hep-revisions-usage', NUMERO = 'hep-revisions-usage-id', PAUSE = 30 * 60000;
  const SITE = 'https://ultramax333.github.io';
  const enCours = new Set();
  function lire() {
    try { const e = JSON.parse(localStorage.getItem(ETAT)); if (e && e.jours && typeof e.jours === 'object') return e; } catch (_) { /* repart de zéro */ }
    return { vu: 0, jours: {} };
  }
  const ecrire = e => { try { localStorage.setItem(ETAT, JSON.stringify(e)); } catch (_) { /* pas de compte sur cet appareil */ } };
  const jourLocal = d => [d.getFullYear(), d.getMonth() + 1, d.getDate()].map(n => String(n).padStart(2, '0')).join('-');
  // Une visite : une ouverture, ou un retour, après plus de 30 minutes d'absence (un rechargement n'en ajoute pas).
  function noter(reponses) {
    const maintenant = Date.now(), etat = lire(), cle = jourLocal(new Date(maintenant));
    let jour = etat.jours[cle];
    if (!jour) jour = etat.jours[cle] = { v: 1, r: 0 };
    else if (maintenant - etat.vu > PAUSE) jour.v = Math.min(500, jour.v + 1);
    jour.r = Math.min(5000, jour.r + reponses);
    etat.vu = maintenant;
    for (const ancien of Object.keys(etat.jours).sort().slice(0, -14)) delete etat.jours[ancien];
    ecrire(etat);
  }
  function numero() {
    try {
      let id = localStorage.getItem(NUMERO);
      if (!/^[0-9a-f]{8}-/.test(id || '')) { id = crypto.randomUUID(); localStorage.setItem(NUMERO, id); }
      return id.slice(0, 8);
    } catch (_) { return ''; }
  }
  function envoyer() {
    const adresse = String(window.CONFIG?.FEEDBACK_ENDPOINT || '');
    if (location.origin !== SITE || !adresse.endsWith('/api/feedback')) return;
    const appareil = numero(), etat = lire();
    if (!appareil) return;
    for (const [jour, { v, r, envoye }] of Object.entries(etat.jours)) {
      const marque = v + ':' + r, cle = jour + ' ' + marque;
      if (envoye === marque || enCours.has(cle)) continue;
      enCours.add(cle);
      fetch(adresse.replace(/feedback$/, 'usage'), {
        method: 'POST', mode: 'cors', credentials: 'omit', redirect: 'error', keepalive: true, headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ schema: 'hep-usage/1', appareil, jour, visites: v, reponses: r, version: String(window.CONFIG?.APP_VERSION || '') })
      }).then(reponse => {
        if (!reponse.ok) return;
        const apres = lire();
        if (apres.jours[jour]) { apres.jours[jour].envoye = marque; ecrire(apres); }
      }).catch(() => { /* service injoignable : on réessaiera */ }).finally(() => enCours.delete(cle));
    }
  }
  function partir() {
    try { const etat = lire(); etat.vu = Date.now(); ecrire(etat); envoyer(); } catch (_) { /* le compteur ne gêne jamais la page */ }
  }
  const compter = n => { try { noter(n); } catch (_) { /* idem */ } };
  window.HEPUsage = { reponse: () => compter(1) };
  compter(0);
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') partir(); else compter(0); });
  window.addEventListener('pagehide', partir);
}());
