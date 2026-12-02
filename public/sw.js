// Service worker: la app abre sin conexión; los datos los maneja la API.
const VERSION = 'p3d-v1.3.0';
const SHELL = [
  '/', '/index.html', '/manifest.webmanifest', '/css/app.css',
  '/js/app.js', '/js/api.js', '/js/ui.js', '/js/calc.js', '/js/format.js', '/js/pdf.js', '/js/share.js', '/js/store.js',
  '/js/views/common.js', '/js/views/login.js', '/js/views/home.js', '/js/views/quotes.js', '/js/views/detail.js',
  '/js/views/editor.js', '/js/views/materials.js', '/js/views/settings.js',
  '/js/views/orders.js', '/js/views/order-detail.js', '/js/views/finance.js',
  '/vendor/jspdf.umd.min.js', '/icons/icon-192.png', '/icons/apple-touch-icon.png', '/icons/favicon-32.png', '/brand/logo.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(VERSION).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/')) return;

  // Red primero (para recibir actualizaciones), caché si no hay conexión.
  e.respondWith(
    fetch(e.request)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(VERSION).then((c) => c.put(e.request, copy));
        }
        return res;
      })
      .catch(async () => {
        const hit = await caches.match(e.request);
        if (hit) return hit;
        if (e.request.mode === 'navigate') return caches.match('/index.html');
        return Response.error();
      })
  );
});
