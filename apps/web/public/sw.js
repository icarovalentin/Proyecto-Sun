/* global self, caches, URL, fetch */
/* The build injects a versioned list of all JavaScript, CSS and local fonts. */
const CACHE_PREFIX = 'sun-shell-';
const CACHE = CACHE_PREFIX + '__SUN_CACHE_VERSION__';
const SHELL = /*__SUN_SHELL__*/ [];

self.addEventListener('install', (event) => {
  event.waitUntil(caches.open(CACHE).then((cache) => cache.addAll(SHELL)));
});

// A waiting update activates after the previous clients close. Keep unrelated caches intact.
self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith(CACHE_PREFIX) && key !== CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (request.mode === 'navigate' && (url.pathname === '/' || url.pathname === '/index.html')) {
    // Auth callbacks contain one-time credentials and must reach the app unchanged.
    event.respondWith(
      caches
        .open(CACHE)
        .then((cache) => cache.match('/index.html'))
        .then((cached) => cached || fetch(request)),
    );
    return;
  }

  if (!SHELL.includes(url.pathname) || url.search) return;
  event.respondWith(
    caches.open(CACHE).then(async (cache) => {
      const cached = await cache.match(url.pathname);
      return cached || fetch(request);
    }),
  );
});
