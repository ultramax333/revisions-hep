'use strict';
// Les trois lignes CACHE, CONTENU et CORE sont écrites par preparer_publication.py : ne pas les modifier à la main.
const CACHE = 'hep-revisions-v100';
const CONTENU = 'd94713cfb9b3';
const CORE = ["./", "aide.html", "app-version.js", "app.css", "app.js", "archives.html", "archives.js", "avis.js", "cartes.css", "cartes.html", "cartes.js", "config.js", "data/cartes/cla.json", "data/cartes/dev-uf1.json", "data/cartes/dev-uf2.json", "data/cartes/fra-ecriture.json", "data/cartes/fra-lecture.json", "data/cartes/fra-oral.json", "data/cartes/index.json", "data/cartes/shs-ecr.json", "data/cartes/shs-geographie.json", "data/cartes/shs-histoire.json", "data/exercices-fra01.json", "data/exercices-oral.json", "data/qcm-cla.json", "data/qcm-dev-uf2.json", "data/qcm-dev.json", "data/qcm-ecriture.json", "data/qcm-lecture.json", "data/qcm-oral.json", "data/qcm-pilote.json", "data/qcm-shs.json", "data/quiz/shs-quiz-ecr.json", "data/quiz/shs-quiz-geographie.json", "data/quiz/shs-quiz-histoire.json", "data/revision-index.json", "drive.js", "examens.js", "exercices-config.js", "exercices.html", "exercices.js", "feedback-send.js", "feedback-tools.js", "icon.svg", "index.html", "listes.js", "maj.js", "manifest.webmanifest", "memoire.js", "oral-config.js", "oral-navigation.js", "oral.html", "qcm-cla-config.js", "qcm-cla.html", "qcm-config.js", "qcm-dev-config.js", "qcm-dev-uf2-config.js", "qcm-dev-uf2.html", "qcm-dev.html", "qcm-ecriture-config.js", "qcm-ecriture.html", "qcm-lecture-config.js", "qcm-lecture.html", "qcm-oral-config.js", "qcm-oral.html", "qcm-shs-config.js", "qcm-shs.html", "qcm.html", "qcm.js", "quick-feedback-send.js", "quick-feedback-store.js", "quick-feedback-ui.js", "quick-feedback.css", "sans-choix-store.js", "sauvegarde.js", "store.js", "style.css", "theme.js"];
// La copie de l'appareil s'affiche tout de suite (utile dans les transports). Une nouvelle version s'installe en
// entier dans un autre cache, puis attend que la page le lui demande (maj.js) : jamais les écrans d'une version
// avec les questions d'une autre.
const NOM = CACHE + '-' + CONTENU;
const ROOT = new URL('./', self.location.href);
self.addEventListener('install', event => { event.waitUntil(caches.open(NOM).then(cache => cache.addAll(CORE.map(path => new Request(new URL(path, ROOT).href, { cache: 'reload' }))))); });
self.addEventListener('message', event => { if (event.data === 'SKIP_WAITING') self.skipWaiting(); });
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('hep-revisions-') && key !== NOM).map(key => caches.delete(key)))).then(() => self.clients.claim())); });
self.addEventListener('fetch', event => {
  const request = event.request, url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== ROOT.origin || !url.pathname.startsWith(ROOT.pathname) || url.pathname.startsWith(ROOT.pathname + 'essai/')) return;
  event.respondWith(caches.open(NOM).then(async cache => {
    const copie = await cache.match(request, { ignoreSearch: true });
    if (copie) return copie;
    try { return await fetch(request); }
    catch (_) { return (request.mode === 'navigate' && await cache.match(new URL('index.html', ROOT).href)) || Response.error(); }
  }));
});
