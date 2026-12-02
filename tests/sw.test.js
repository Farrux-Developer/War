// Service worker behaviour, run in a sandbox with a fake Cache Storage and fake network.
// node --test tests/*.test.js
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const SW_SOURCE = fs.readFileSync(process.env.SW_FILE || path.join(__dirname, '..', 'sw.js'), 'utf8');   // SW_FILE: mutation testing
const ORIGIN = 'https://war.example';
const FONTS_CSS = 'https://fonts.googleapis.com/css2?family=Bebas+Neue&family=Oswald:wght@400..700&family=Source+Serif+4:ital,opsz,wght@0,8..60,400..700;1,8..60,400..700&family=Stardos+Stencil:wght@700&display=swap';

const GOOGLE_CSS = `
/* cyrillic */
@font-face { font-family: 'Oswald'; src: url(https://fonts.gstatic.com/s/oswald/v1/cyr.woff2) format('woff2'); }
/* latin-ext */
@font-face { font-family: 'Oswald'; src: url(https://fonts.gstatic.com/s/oswald/v1/latext.woff2) format('woff2'); }
/* latin */
@font-face {
  font-family: 'Oswald';
  font-style: normal;
  src: url(https://fonts.gstatic.com/s/oswald/v1/latin.woff2) format('woff2');
  unicode-range: U+0000-00FF;
}
/* latin */
@font-face { font-family: 'Bebas Neue'; src: url("https://fonts.gstatic.com/s/bebas/v1/latin.woff2") format('woff2'); }
`;

/** A tiny Cache Storage: keys are absolute URLs, like the real one for GET requests without Vary. */
function makeCaches() {
  const stores = new Map();
  const keyOf = (r, opts) => {
    const u = new URL(typeof r === 'string' ? r : r.url, ORIGIN + '/sw.js');
    if (opts && opts.ignoreSearch) u.search = '';
    return u.href;
  };
  function open(name) {
    if (!stores.has(name)) stores.set(name, new Map());
    const store = stores.get(name);
    return Promise.resolve({
      async add(r) {
        const req = typeof r === 'string' ? new Request(new URL(r, ORIGIN + '/sw.js')) : r;
        const res = await sandbox.fetch(req);
        if (!res.ok) throw new TypeError('bad response ' + res.status);
        store.set(keyOf(req), res);
      },
      async put(r, res) { store.set(keyOf(r), res); },
      async match(r, opts) {
        const want = keyOf(r, opts);
        for (const [k, v] of store) {
          const kk = opts && opts.ignoreSearch ? k.split('?')[0] : k;
          if (kk === want) return v.clone();
        }
        return undefined;
      },
      keys: async () => [...store.keys()],
    });
  }
  return {
    stores,
    open,
    keys: async () => [...stores.keys()],
    delete: async (n) => stores.delete(n),
  };
}

/** Load sw.js into a sandbox and return handles to its listeners. */
function loadWorker({ network }) {
  const listeners = {};
  const caches = makeCaches();
  const self = {
    location: { origin: ORIGIN },
    addEventListener: (type, fn) => { listeners[type] = fn; },
    skipWaiting: async () => { self.skipped = true; },
    clients: { claim: async () => { self.claimed = true; } },
  };
  sandbox = {
    self, caches, URL, Request: WorkerRequest, Response, Promise, Map, console,
    fetch: (req) => network(typeof req === 'string' ? new Request(req) : req),
    // the 4 s network limit runs 1000x faster here
    setTimeout: (fn, ms) => setTimeout(fn, ms / 1000),
    clearTimeout,
  };
  vm.createContext(sandbox);
  vm.runInContext(SW_SOURCE, sandbox);
  return { listeners, caches, self };
}
let sandbox;

/** In a real worker, relative URLs resolve against the worker's own address. Node's Request has no such base. */
class WorkerRequest extends Request {
  constructor(input, init) {
    super(typeof input === 'string' ? new URL(input, ORIGIN + '/sw.js').href : input, init);
  }
}

const okNetwork = (log = []) => async (req) => {
  log.push(req.url);
  const url = req.url;
  if (url === ORIGIN + '/' || url === ORIGIN + '/index.html') return new Response('<html>deck</html>', { status: 200 });
  if (url === FONTS_CSS) return new Response(GOOGLE_CSS, { status: 200 });
  if (url.startsWith('https://fonts.gstatic.com/')) return new Response('woff2:' + url, { status: 200 });
  if (url.startsWith('https://cdn.jsdelivr.net/')) return new Response('lib:' + url, { status: 200 });
  return new Response('missing', { status: 404 });
};

function waitUntil(handler, event) {
  const pending = [];
  handler({ ...event, waitUntil: (p) => pending.push(p) });
  return Promise.all(pending);
}

test('install caches the page, the six pinned libraries, the fonts CSS and only the Latin font files', async () => {
  const log = [];
  const { listeners, caches, self } = loadWorker({ network: okNetwork(log) });
  await waitUntil(listeners.install, {});
  const keys = [...caches.stores.get('pacific-war-v1').keys()];
  assert.ok(keys.includes(ORIGIN + '/index.html') && keys.includes(ORIGIN + '/'));
  for (const lib of ['reveal.js@6.0.2/dist/reveal.js', 'reveal.js@6.0.2/dist/reveal.css', 'reveal.js@6.0.2/dist/reset.css',
    'gsap@3.15.1/dist/gsap.min.js', 'gsap@3.15.1/dist/ScrollTrigger.min.js', 'lenis@1.3.30/dist/lenis.min.js']) {
    assert.ok(keys.includes('https://cdn.jsdelivr.net/npm/' + lib), lib);
  }
  assert.ok(keys.includes(FONTS_CSS));
  const fonts = keys.filter((k) => k.startsWith('https://fonts.gstatic.com/'));
  assert.deepStrictEqual(fonts.sort(), [
    'https://fonts.gstatic.com/s/bebas/v1/latin.woff2',
    'https://fonts.gstatic.com/s/oswald/v1/latin.woff2',
  ]);
  assert.ok(self.skipped, 'a new worker takes over without waiting');
});

test('install still finishes when one library cannot be fetched', async () => {
  const net = async (req) => req.url.includes('lenis') ? new Response('nope', { status: 503 }) : okNetwork()(req);
  const { listeners, caches, self } = loadWorker({ network: net });
  await waitUntil(listeners.install, {});
  const keys = [...caches.stores.get('pacific-war-v1').keys()];
  assert.ok(!keys.some((k) => k.includes('lenis')));
  assert.ok(keys.some((k) => k.includes('reveal.js@6.0.2/dist/reveal.js')));
  assert.ok(self.skipped);
});

test('activate removes older versions of its own cache only, then claims the page', async () => {
  const { listeners, caches, self } = loadWorker({ network: okNetwork() });
  await caches.open('pacific-war-v0');
  await caches.open('pacific-war-v1');
  await caches.open('someone-elses-cache');
  await waitUntil(listeners.activate, {});
  assert.deepStrictEqual([...caches.stores.keys()].sort(), ['pacific-war-v1', 'someone-elses-cache']);
  assert.ok(self.claimed);
});

async function respond(listeners, request) {
  let promise = null;
  listeners.fetch({ request, respondWith: (p) => { promise = p; } });
  return promise;
}

test('navigation: network first, and the cached copy is refreshed', async () => {
  let version = 1;
  const net = async (req) => req.url.startsWith(ORIGIN) ? new Response('<html>deck v' + version + '</html>') : okNetwork()(req);
  const { listeners, caches } = loadWorker({ network: net });
  await waitUntil(listeners.install, {});
  version = 2;
  const res = await respond(listeners, Object.defineProperty(new Request(ORIGIN + '/?mode=manual'), 'mode', { value: 'navigate' }));
  assert.strictEqual(await res.text(), '<html>deck v2</html>');
  const cached = await caches.stores.get('pacific-war-v1').get(ORIGIN + '/index.html').clone().text();
  assert.strictEqual(cached, '<html>deck v2</html>');
});

test('navigation: offline falls back to the cached page, whatever the query string', async () => {
  let online = true;
  const net = async (req) => { if (!online) throw new TypeError('offline'); return okNetwork()(req); };
  const { listeners } = loadWorker({ network: net });
  await waitUntil(listeners.install, {});
  online = false;
  const res = await respond(listeners, Object.defineProperty(new Request(ORIGIN + '/?mode=manual&start=5'), 'mode', { value: 'navigate' }));
  assert.strictEqual(await res.text(), '<html>deck</html>');
});

test('navigation: a network that hangs is cut off after the limit and the cached page is shown', async () => {
  let hang = false;
  const net = async (req) => hang ? new Promise(() => {}) : okNetwork()(req);
  const { listeners } = loadWorker({ network: net });
  await waitUntil(listeners.install, {});
  hang = true;
  const res = await respond(listeners, Object.defineProperty(new Request(ORIGIN + '/'), 'mode', { value: 'navigate' }));
  assert.strictEqual(await res.text(), '<html>deck</html>');
});

test('navigation: with nothing cached and no network the failure is not hidden', async () => {
  const { listeners } = loadWorker({ network: async () => { throw new TypeError('offline'); } });
  await assert.rejects(respond(listeners, Object.defineProperty(new Request(ORIGIN + '/'), 'mode', { value: 'navigate' })));
});

test('CDN files come from the cache first, without touching the network', async () => {
  const log = [];
  const { listeners } = loadWorker({ network: okNetwork(log) });
  await waitUntil(listeners.install, {});
  log.length = 0;
  const res = await respond(listeners, new Request('https://cdn.jsdelivr.net/npm/gsap@3.15.1/dist/gsap.min.js', { mode: 'cors' }));
  assert.strictEqual(await res.text(), 'lib:https://cdn.jsdelivr.net/npm/gsap@3.15.1/dist/gsap.min.js');
  assert.deepStrictEqual(log, []);
});

test('a CDN file that was not precached is fetched once, then served from the cache', async () => {
  const log = [];
  const { listeners } = loadWorker({ network: okNetwork(log) });
  const url = 'https://fonts.gstatic.com/s/oswald/v1/extra.woff2';
  await respond(listeners, new Request(url, { mode: 'cors' }));
  await respond(listeners, new Request(url, { mode: 'cors' }));
  assert.strictEqual(log.filter((u) => u === url).length, 1);
});

test('other requests and non-GET requests are left alone', async () => {
  const { listeners } = loadWorker({ network: okNetwork() });
  assert.strictEqual(await respond(listeners, new Request('https://example.org/x.js')), null);
  assert.strictEqual(await respond(listeners, new Request(ORIGIN + '/api', { method: 'POST', body: 'x' })), null);
  // a POST to a CDN host must not be answered from the cache either
  assert.strictEqual(await respond(listeners, new Request('https://cdn.jsdelivr.net/npm/x', { method: 'POST', body: 'x' })), null);
});
