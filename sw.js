const CACHE_NAME = 'tuner-v4';
const ASSETS = [
  './',
  './index.html',
  './style.css',
  './tuner.js',
  './manifest.json',
  './lang/en.json',
  './lang/fr.json',
  './instruments/instruments.json',
  './instruments/trumpet.json',
  './instruments/bugle.json',
  './instruments/guitar.json',
  './instruments/violin.json',
  './instruments/chromatic.json',
];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys().then(keys =>
      Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', event => {
  event.respondWith(
    caches.match(event.request).then(cached => cached || fetch(event.request))
  );
});
