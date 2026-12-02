/* ===========================================================================
   THE PACIFIC WAR · service worker
   Makes the deck play offline after the first visit.

   · install    caches the page, the pinned CDN libraries, the Google Fonts CSS and
                the Latin font files the CSS points to
   · navigation network first (4 s limit), then the cached page
   · CDN files  cache first; anything new is stored when it is first fetched

   A service worker needs https:// or http://localhost. From file:// the deck
   still plays, but it needs the network for its libraries and fonts.
   Bump VERSION when any pinned URL changes.
   =========================================================================== */
const VERSION = 'pacific-war-v1';

const PAGE = ['./', './index.html'];
const LIBS = [
  'https://cdn.jsdelivr.net/npm/reveal.js@6.0.2/dist/reset.css',
  'https://cdn.jsdelivr.net/npm/reveal.js@6.0.2/dist/reveal.css',
  'https://cdn.jsdelivr.net/npm/reveal.js@6.0.2/dist/reveal.js',
  'https://cdn.jsdelivr.net/npm/gsap@3.15.1/dist/gsap.min.js',
  'https://cdn.jsdelivr.net/npm/gsap@3.15.1/dist/ScrollTrigger.min.js',
  'https://cdn.jsdelivr.net/npm/lenis@1.3.30/dist/lenis.min.js',
];
const FONTS_CSS = 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Oswald:wght@400..700&family=Source+Serif+4:ital,opsz,wght@0,8..60,400..700;1,8..60,400..700&family=Stardos+Stencil:wght@700&display=swap';
const CDN_HOSTS = ['cdn.jsdelivr.net', 'fonts.googleapis.com', 'fonts.gstatic.com'];
const NETWORK_LIMIT_MS = 4000;

/** The page asks for these in CORS mode, so they are cached in CORS mode too. */
function cdnRequest(url) {
  return new Request(url, { mode: 'cors', credentials: 'omit' });
}

/** Font files of the Latin subset, read from the Google Fonts CSS (it labels each block with a comment). */
function latinFontUrls(css) {
  const urls = [];
  const block = /\/\*\s*([a-z-]+)\s*\*\/\s*@font-face\s*\{[^}]*?url\(\s*['"]?(https:[^)'"\s]+)['"]?\s*\)/g;
  let m;
  while ((m = block.exec(css)) !== null) if (m[1] === 'latin') urls.push(m[2]);
  return urls;
}

self.addEventListener('install', function (event) {
  event.waitUntil((async function () {
    const cache = await caches.open(VERSION);
    await Promise.allSettled(PAGE.map(function (u) { return cache.add(new Request(u, { cache: 'reload' })); }));
    await Promise.allSettled(LIBS.concat(FONTS_CSS).map(function (u) { return cache.add(cdnRequest(u)); }));
    try {
      const hit = await cache.match(FONTS_CSS, { ignoreVary: true });
      if (hit) {
        const files = latinFontUrls(await hit.clone().text());
        await Promise.allSettled(files.map(function (u) { return cache.add(cdnRequest(u)); }));
      }
    } catch (err) { /* the fonts are cached on first use instead */ }
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', function (event) {
  event.waitUntil((async function () {
    const names = await caches.keys();
    await Promise.all(names.filter(function (n) { return n.indexOf('pacific-war-') === 0 && n !== VERSION; })
      .map(function (n) { return caches.delete(n); }));
    await self.clients.claim();
  })());
});

function withTimeout(promise, ms) {
  return new Promise(function (resolve, reject) {
    const t = setTimeout(function () { reject(new Error('timeout')); }, ms);
    promise.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
  });
}

async function pageRequest(request) {
  const cache = await caches.open(VERSION);
  const cached = await cache.match('./index.html');   // one saved copy serves every query string
  try {
    const res = await (cached ? withTimeout(fetch(request), NETWORK_LIMIT_MS) : fetch(request));
    if (res && res.ok) cache.put('./index.html', res.clone());   // a redirect or an error never replaces the saved page
    return res;
  } catch (err) {
    if (cached) return cached;
    throw err;
  }
}

async function cdnRequestHandler(request) {
  const cache = await caches.open(VERSION);
  const hit = await cache.match(request, { ignoreVary: true });
  if (hit) return hit;
  const res = await fetch(request);
  if (res && (res.ok || res.type === 'opaque')) cache.put(request, res.clone());
  return res;
}

self.addEventListener('fetch', function (event) {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (request.mode === 'navigate' && url.origin === self.location.origin) {
    event.respondWith(pageRequest(request));
  } else if (CDN_HOSTS.indexOf(url.hostname) !== -1) {
    event.respondWith(cdnRequestHandler(request));
  }
});
