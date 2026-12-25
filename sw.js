const CACHE_NAME = 'da-pwa-v1';
const STATIC_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './ui.js',
  './compression.js',
  './app.js',
  './manifest.webmanifest',
  './192.png',
  './512.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(STATIC_ASSETS))
  );
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    )
  );
  self.clients.claim();
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // Never cache Supabase API, Auth, or Storage calls
  if (url.hostname.endsWith('supabase.co') || e.request.method !== 'GET') return;

  e.respondWith(
    caches.match(e.request).then((cached) => cached || fetch(e.request))
  );
});
