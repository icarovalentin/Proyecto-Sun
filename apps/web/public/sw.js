/* global self, caches, URL, fetch */
/* The build injects a versioned list of all JavaScript, CSS and local fonts. */
const PREVIOUS_GENERATIONS = 2;
const CACHE_PREFIX = 'sun-shell-';
const CACHE = CACHE_PREFIX + '__SUN_CACHE_VERSION__';
const SHELL = /*__SUN_SHELL__*/ [];
// The Android app (Capacitor) serves its own files from this origin and needs no worker. Versions up
// to 9 registered one there, and this file replaces it: it stores nothing and removes itself.
const IN_ANDROID_APP = self.location.origin === 'https://localhost';

function previousGenerations(keys) {
  const current = keys.indexOf(CACHE);
  return current < 0 ? [] : keys.slice(0, current).filter((key) => key.startsWith(CACHE_PREFIX));
}

self.addEventListener('install', (event) => {
  if (IN_ANDROID_APP) {
    event.waitUntil(self.skipWaiting());
    return;
  }
  event.waitUntil(
    caches
      .open(CACHE)
      .then((cache) => cache.addAll(SHELL))
      // Legacy bundles have no update UI or controllerchange listener. Activate without reloading
      // them; v2+ clients guard dirty/offline forms before reloading on controllerchange.
      .then(() => self.skipWaiting()),
  );
});

// Explicit activation message only: avoids swapping chunks mid-form until the client triggers update.
self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SUN_ACTIVATE_UPDATE') {
    self.skipWaiting();
  }
});

// Keep two prior generations for deferred tabs; remove older Sun caches only.
self.addEventListener('activate', (event) => {
  if (IN_ANDROID_APP) {
    // The new screens delete the old caches (src/pwa/nativeShell.ts): a page still open needs them.
    event.waitUntil(self.registration.unregister());
    return;
  }
  event.waitUntil(
    caches
      .keys()
      .then(async (keys) => {
        const previous = previousGenerations(keys);
        const retained = previous[previous.length - 1];
        if (retained) {
          // A legacy controller can serve one last navigation before the reload switches workers.
          // Give it the new HTML, but never rewrite old assets: those stay read-only for lazy imports.
          const [currentCache, oldCache] = await Promise.all([
            caches.open(CACHE),
            caches.open(retained),
          ]);
          const currentIndex = await currentCache.match('/index.html');
          if (currentIndex) await oldCache.put('/index.html', currentIndex.clone());
        }
        await Promise.all(
          previous.slice(0, -PREVIOUS_GENERATIONS).map((key) => caches.delete(key)),
        );
      })
      .then(() => self.clients.claim()),
  );
});

function isHtmlResponse(response) {
  const contentType = response && response.headers ? response.headers.get('Content-Type') : '';
  return Boolean(contentType && contentType.toLowerCase().includes('text/html'));
}

async function serveAsset(request, pathname) {
  const current = await caches.open(CACHE);
  const cached = await current.match(pathname);
  if (cached && !isHtmlResponse(cached)) return cached;

  // Search newest-first without opening caches another activation may have removed.
  const keys = await caches.keys();
  const previous = previousGenerations(keys).slice(-PREVIOUS_GENERATIONS).reverse();
  for (const cacheName of previous) {
    const oldAsset = await caches.match(pathname, { cacheName });
    if (oldAsset && !isHtmlResponse(oldAsset)) return oldAsset;
  }

  const response = await fetch(request);
  // Vercel's SPA rewrite can return index.html with HTTP 200 for a deleted old chunk.
  // Never expose or cache that HTML as JavaScript/CSS; let import() fail and show the update hint.
  if (isHtmlResponse(response)) throw new TypeError(`HTML returned for asset: ${pathname}`);
  return response;
}

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  if (IN_ANDROID_APP) {
    if (url.pathname.startsWith('/assets/')) {
      event.respondWith(caches.match(request).then((cached) => cached || fetch(request)));
    }
    return;
  }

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

  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(serveAsset(request, url.pathname));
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
