/*
 * Service worker for the installable app.
 *
 * Kept deliberately small and safe:
 * - Only same-origin GET requests are handled; everything else goes straight
 *   to the network untouched (Supabase, Google Fonts, uploads).
 * - /api/ and /r/ (scan redirects) are never intercepted, so data and scan
 *   counts always come from the server and redirects are never cached.
 * - Page loads are network-first. Only when the network fails do we show
 *   /offline.html; app pages and public pages (/m/, /f/, ...) are never
 *   served from cache, so nobody sees a stale menu or form.
 * - Hashed build files under /assets/ never change, so they are cache-first;
 *   icons and the offline page are precached.
 * - The manifest is network-first, so a change to it (like dropping the
 *   orientation override) reaches installed apps on their next launch
 *   instead of waiting behind an old cached copy.
 */
const VERSION = 'v4'; // v4: offline page follows dark mode; v3: manifest no longer forces rotation; v2: Toono logo and colours
const STATIC_CACHE = `qr-static-${VERSION}`;
const ASSET_CACHE = `qr-assets-${VERSION}`;
const ASSET_LIMIT = 80;
const PRECACHE = ['/offline.html', '/icons/icon-192.png', '/icons/favicon-32.png', '/icons/favicon.svg', '/manifest.webmanifest'];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((cache) => cache.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC_CACHE, ASSET_CACHE]);
      const names = await caches.keys();
      await Promise.all(names.filter((n) => n.startsWith('qr-') && !keep.has(n)).map((n) => caches.delete(n)));
      await self.clients.claim();
    })(),
  );
});

async function trim(cacheName, limit) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - limit; i++) await cache.delete(keys[i]);
}

async function assetFirst(request) {
  const cache = await caches.open(ASSET_CACHE);
  const hit = await cache.match(request);
  if (hit) return hit;
  const res = await fetch(request);
  if (res.ok && res.type === 'basic') {
    await cache.put(request, res.clone());
    trim(ASSET_CACHE, ASSET_LIMIT);
  }
  return res;
}

async function networkFirst(request) {
  try {
    const res = await fetch(request);
    if (res.ok) {
      const cache = await caches.open(STATIC_CACHE);
      await cache.put(request, res.clone());
    }
    return res;
  } catch {
    const hit = await caches.match(request);
    return hit || Response.error();
  }
}

// No navigation preload: it would send a second request for /r/ scans that
// this worker leaves alone, and each /r/ request counts as a scan.
async function page(request) {
  try {
    return await fetch(request);
  } catch {
    const offline = await caches.match('/offline.html');
    return offline || new Response('Интернэт холболтгүй байна.', { status: 503, headers: { 'Content-Type': 'text/plain; charset=utf-8' } });
  }
}

self.addEventListener('fetch', (event) => {
  const { request } = event;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/r/')) return;

  if (request.mode === 'navigate') {
    event.respondWith(page(request));
    return;
  }
  if (url.pathname.startsWith('/assets/')) {
    event.respondWith(assetFirst(request));
    return;
  }
  if (url.pathname === '/manifest.webmanifest') {
    event.respondWith(networkFirst(request));
    return;
  }
  if (PRECACHE.includes(url.pathname) || url.pathname.startsWith('/icons/')) {
    event.respondWith(caches.match(request).then((hit) => hit || fetch(request)));
  }
});
