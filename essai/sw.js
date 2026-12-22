'use strict';
// La version d'essai est devenue le site. Ce fichier retire son service worker et ses copies hors ligne.
// Le stockage « hep-essai: » n'est pas touché : le site propose de le reprendre.
self.addEventListener('install', event => { event.waitUntil(self.skipWaiting()); });
self.addEventListener('activate', event => { event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key.startsWith('hep-essai-')).map(key => caches.delete(key)))).then(() => self.registration.unregister())); });
