'use strict';
/* Service worker simples: cache dos arquivos do app para abrir offline.
 * O áudio do usuário nunca passa por aqui — tudo é processado na página. */
const CACHE = 'tom-certo-v1';
const ARQUIVOS = [
  '.',
  'index.html',
  'css/styles.css',
  'js/app.js',
  'manifest.webmanifest',
  'icons/icon.svg',
];

self.addEventListener('install', (evento) => {
  evento.waitUntil(
    caches.open(CACHE).then((cache) => cache.addAll(ARQUIVOS))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (evento) => {
  evento.waitUntil(
    caches.keys()
      .then((chaves) => Promise.all(
        chaves.filter((c) => c !== CACHE).map((c) => caches.delete(c))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (evento) => {
  if (evento.request.method !== 'GET') return;
  evento.respondWith(
    caches.match(evento.request).then((emCache) => {
      const rede = fetch(evento.request).then((resposta) => {
        if (resposta.ok && new URL(evento.request.url).origin === location.origin) {
          const copia = resposta.clone();
          caches.open(CACHE).then((cache) => cache.put(evento.request, copia));
        }
        return resposta;
      }).catch(() => emCache);
      return emCache || rede;
    })
  );
});
