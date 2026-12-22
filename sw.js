'use strict';
const CACHE = 'hep-revisions-v76';
const ROOT = new URL('./', self.location.href);
const CORE = ["./", "index.html", "style.css", "icon.svg", "manifest.webmanifest", "config.js", "app-version.js", "store.js", "feedback-tools.js", "feedback-send.js", "archives.html", "archives.js", "drive.js", "exercices.html", "exercices-config.js", "exercices.js", "data/exercices-fra01.json", "oral.html", "oral-config.js", "oral-navigation.js", "data/exercices-oral.json", "qcm.html", "qcm-config.js", "qcm.js", "data/qcm-pilote.json", "qcm-oral.html", "qcm-oral-config.js", "data/qcm-oral.json", "quick-feedback-store.js", "quick-feedback-send.js", "quick-feedback-ui.js", "quick-feedback.css", "qcm-cla.html", "qcm-cla-config.js", "data/qcm-cla.json", "qcm-dev.html", "qcm-dev-config.js", "data/qcm-dev.json", "qcm-lecture.html", "qcm-lecture-config.js", "data/qcm-lecture.json", "sans-choix-store.js", "collections-visibles.js", "quick-level.js", "qcm-shs.html", "qcm-shs-config.js", "data/qcm-shs.json", "aide.html", "aide/schema-1.png", "aide/schema-2.png", "cartes.html", "cartes.css", "cartes.js", "examens.js", "accueil.js", "data/cartes/index.json", "data/cartes/dev-uf2.json", "data/cartes/shs-histoire.json", "data/cartes/shs-geographie.json", "data/cartes/shs-ecr.json", "data/cartes/cla.json", "data/cartes/fra-oral.json", "data/cartes/fra-lecture.json", "data/cartes/fra-ecriture.json"];
self.addEventListener('install', event => { event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(CORE.map(path => new Request(new URL(path, ROOT).href, { cache: 'reload' })))).then(() => self.skipWaiting())); });
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('hep-revisions-') && key !== CACHE).map(key => caches.delete(key)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname)) return;
  event.respondWith(fetch(event.request).then(response => {
    if (response.ok) { const clone = response.clone(); event.waitUntil(caches.open(CACHE).then(cache => cache.put(event.request, clone))); }
    return response;
  }).catch(async () => (await caches.match(event.request)) || (event.request.mode === 'navigate' ? caches.match(new URL('index.html', ROOT).href) : Response.error())));
});
