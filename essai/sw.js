'use strict';
// VERSION D'ESSAI. Portée …/essai/ seulement : plus précise que celle du vrai site, elle la remplace pour ces pages.
// Cache à part (« hep-essai- », que le vrai site n'efface pas) ; il ne contient que des fichiers de essai/.
const CACHE = 'hep-essai-4db54de3b315';
const ROOT = new URL('./', self.location.href);
const SITE = new URL('../', ROOT);
const CORE = ["./", "aide.html", "app.css", "app.js", "archives.html", "cartes.html", "config.js", "data/revision-index.json", "examens.js", "exercices.html", "exercices.js", "icon.svg", "index.html", "memoire.js", "oral.html", "qcm-cla-config.js", "qcm-cla.html", "qcm-dev-config.js", "qcm-dev.html", "qcm-lecture-config.js", "qcm-lecture.html", "qcm-oral-config.js", "qcm-oral.html", "qcm-shs-config.js", "qcm-shs.html", "qcm.html", "qcm.js", "quick-feedback-ui.js"];
// À la toute première ouverture, c'est le service worker du vrai site qui sert la page et la garde dans son cache :
// on retire de ses caches les seules adresses de essai/ (jamais un fichier du vrai site).
async function nettoyer() {
  for (const nom of await caches.keys()) {
    if (!nom.startsWith('hep-revisions-')) continue;
    const cache = await caches.open(nom);
    for (const requete of await cache.keys()) if (requete.url.startsWith(ROOT.href)) await cache.delete(requete);
  }
}
self.addEventListener('install', event => { event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE.map(path => new Request(new URL(path, ROOT).href, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('hep-essai-') && key !== CACHE).map(key => caches.delete(key)))).then(nettoyer).then(() => self.clients.claim())); });
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== SITE.origin || !url.pathname.startsWith(SITE.pathname)) return;
  const navigation = request.mode === 'navigate';
  if (url.pathname.startsWith(ROOT.pathname)) {
    // Fichiers de l'essai : réseau d'abord, toujours revalidé ; hors ligne, la copie de l'essai.
    if (navigation) event.waitUntil(nettoyer());
    event.respondWith(fetch(request.url, { cache: 'no-cache', credentials: 'same-origin' }).then(response => {
      if (response.ok) { const clone = response.clone(); event.waitUntil(caches.open(CACHE).then(cache => cache.put(request.url, clone))); }
      return response;
    }).catch(async () => {
      const cache = await caches.open(CACHE);
      return (await cache.match(request.url, { ignoreSearch: true })) || (navigation && await cache.match(new URL('index.html', ROOT).href)) || Response.error();
    }));
    return;
  }
  // Fichiers du vrai site (styles, scripts communs, banques) : réseau, et hors ligne son cache, lu sans rien y écrire.
  if (!navigation) event.respondWith(fetch(request).catch(async () => (await caches.match(request, { ignoreSearch: true })) || Response.error()));
});
