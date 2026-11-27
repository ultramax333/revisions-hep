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
