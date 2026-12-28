const CACHE_NAME = 'family-budget-shell-v15';
const SHELL_ASSETS = [
  './',
  './index.html',
  './styles.css',
  './config.js',
  './pace.js',
  './budget-view.js',
  './app.js',
  './manifest.webmanifest',
  './icons/icon.svg',
  './icons/icon-192.png',
  './icons/icon-512.png'
];

function precache() {
  return caches.open(CACHE_NAME).then((cache) =>
    Promise.all(SHELL_ASSETS.map((asset) =>
      fetch(new Request(asset, { cache: 'reload' })).then((resp) => {
        if (!resp || !resp.ok) throw new Error('Could not cache ' + asset);
        return cache.put(asset, resp);
      })
    ))
  );
}

self.addEventListener('install', (event) => {
  event.waitUntil(precache().then(() => self.skipWaiting()));
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      const hadOldCache = keys.some((key) => key !== CACHE_NAME);
      return Promise.all(keys.filter((key) => key !== CACHE_NAME).map((key) => caches.delete(key)))
        .then(() => self.clients.claim())
        .then(() => {
          if (!hadOldCache) return;
          return self.clients.matchAll({ type: 'window' }).then((clients) =>
            Promise.all(clients.map((client) => client.navigate(client.url)))
          );
        });
    })
  );
});

self.addEventListener('fetch', (event) => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  event.respondWith(
    caches.open(CACHE_NAME).then((cache) =>
      cache.match(req, { ignoreVary: true }).then((cached) => {
        if (cached) return cached;
        return fetch(req, { cache: 'reload' }).catch(() => {
          if (req.mode === 'navigate') {
            return cache.match('./', { ignoreVary: true }).then((home) => home || cache.match('./index.html', { ignoreVary: true }));
          }
        });
      })
    )
  );
});
