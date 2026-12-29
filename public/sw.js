/* The build sets the content version and exact public file lists.
 * The local page uses the network first, then the cache when offline or slow.
 * The install keeps the local game shell. Secondary art, sounds and feature code
 * enter the cache on first successful use.
 */
const VERSION = 'dev';
const ALLOWLIST = [];
const PRECACHE = [];
const PAINTED_CODE = [];
const OLD_PAGE = [];
const POLICY = 'public-build-v1';
const INSTALL_POLICY = 'public-install-v1';
const CACHE = `kingdown-${VERSION}`;
const PAGE_TIMEOUT_MS = 4000;
const PRECACHE_CONCURRENCY = 3;
const START = new URL('./', self.registration.scope).href;
const NEXT = new URL('next.html', START).href;
const INDEX = new URL('index.html', START).href;
const PUBLIC = new Set(ALLOWLIST.map(file => new URL(file, START).href));
const isPainted = href => href.startsWith(START) && /^moments\/(?:painted\.json|painted\/(?:collapse|bow)-[a-z]+-(?:white|black)\.webp)$/.test(href.slice(START.length));
// The runtime files that load at startup change with a deploy: the package index, its parts and its effect modules.
const FRESH = new Set(ALLOWLIST.filter(file => file.startsWith('character-runtime/')).map(file => new URL(file, START).href));
const PRIVATE = /^\/(?:api|mcp|authorize|auth|oauth|consent|login|logout|signin|signout|callback|internal|play|g|j|\.well-known)(?:\/|$)|^\/(?:play\.html|consent\.mjs)$/;
// Every field of CALLBACK_FIELDS (src/account/session.ts) and the other token names; a test keeps them in step.
const AUTH_QUERY = /^(?:code|state|error|error_code|error_description|sb_flow_id|access_token|refresh_token|provider_token|provider_refresh_token|expires_in|expires_at|token_type|type|id_token|token|token_hash)$/i;
const noStore = headers => /(?:^|,)\s*no-store\s*(?:=|,|$)/i.test(headers.get('Cache-Control') ?? '');

/** Return only a public cache key. Local links share the plain root key. */
function publicKey(request) {
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin || PRIVATE.test(url.pathname)
    || request.headers.has('Range') || /\.(?:mp4|webm)$/i.test(url.pathname)
    || request.headers.has('Authorization') || request.cache === 'no-store' || noStore(request.headers)) return null;
  url.hash = '';
  const plain = new URL(url); plain.search = '';
  if (!PUBLIC.has(plain.href) && !isPainted(plain.href)) return null;
  if (plain.href === START) return START;
  return url.search ? null : plain.href;
}

/** Use this check for every cache write, including installation. */
function cacheable(request, response) {
  const url = new URL(request.url); url.hash = '';
  return publicKey(request) !== null && ![...url.searchParams.keys()].some(key => AUTH_QUERY.test(key))
    && response.ok && response.type === 'basic' && !response.redirected
    && response.url === url.href && !noStore(response.headers)
    && (!isPainted(url.href) || response.headers.get('Content-Type')?.split(';')[0].trim()
      === (url.pathname.endsWith('.json') ? 'application/json' : 'image/webp'));
}

async function checkOwnCache(complete = true) {
  const cache = await caches.open(CACHE);
  const keys = new Set();
  for (const request of await cache.keys()) {
    if (publicKey(request) !== request.url) throw new Error('Forbidden application cache key');
    keys.add(request.url);
  }
  for (const file of complete ? PRECACHE : []) {
    if (!keys.has(publicKey(new Request(new URL(file, START))))) throw new Error('Incomplete offline cache');
  }
}

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    let next = 0;
    // Limit parallel downloads so install never starves initial page or API calls.
    // Optional audio files are cached on demand by the asset handler.
    await Promise.all(Array.from({ length: Math.min(PRECACHE_CONCURRENCY, PRECACHE.length) }, async () => {
      while (next < PRECACHE.length) {
        const file = PRECACHE[next++];
        const request = new Request(new URL(file, START), { cache: file.startsWith('assets/') ? 'default' : 'reload' });
        const response = await fetch(request);
        if (!cacheable(request, response)) throw new Error('Unsafe offline response');
        await cache.put(publicKey(request), response);
      }
    }));
    try {
      await carryStyleArt(cache);
      // A pending delete can remove the name while this cache object stays open.
      await checkOwnCache();
    } catch (error) {
      // In WebKit a cache that a broken install left can take a file, report no error and not have it: then no later install
      // could end. The next one starts with an empty cache.
      await caches.delete(CACHE); throw error;
    }
    await self.skipWaiting();
  })());
});

let activeWorker = self.registration.active;
let purgeInProgress;
function checkActiveWorker() {
  const { installing, waiting, active } = self.registration;
  if (installing || waiting || !active || active !== activeWorker
    || active.scriptURL !== self.location.href || !['activating', 'activated'].includes(active.state)) {
    throw new Error('Worker update in progress');
  }
}

function purgeOldCaches() {
  if (!purgeInProgress) purgeInProgress = (async () => {
    const obsolete = key => key.startsWith('kingdown-') && key !== CACHE;
    // List first. A replacement enters the registration before it opens its cache.
    const names = await caches.keys();
    checkActiveWorker();
    await checkOwnCache();
    for (const key of names) if (obsolete(key)) {
      checkActiveWorker();
      await caches.delete(key);
    }
    // A false delete can mean that another client removes the cache first.
    await checkOwnCache();
    const remaining = await caches.keys();
    checkActiveWorker();
    if (remaining.some(obsolete)) throw new Error('Old application cache remains');
  })().finally(() => { purgeInProgress = undefined; });
  return purgeInProgress;
}

self.addEventListener('activate', event => {
  activeWorker = self.registration.active;
  event.waitUntil((async () => {
    await purgeOldCaches();
    checkActiveWorker();
    await self.clients.claim();
  })());
});

/** The files of each board style in this build. The install keeps Pixel, the first look; a page asks again after an
 *  update from a worker that left it out. The painted art of Paper and Painted (stills, card faces, the dusk
 *  painting, the oak of the interface, and the Painted board skin) enters the cache when a page shows that style, and so
 *  does the code of the Painted board. Paper keeps that code too: its board is the one that a Paper page shows when the
 *  browser loses WebGL2. */
const PAINTED_SKIN = 'interface/stone-refined-light.webp';
const PAINTED_ART = ALLOWLIST.filter(file => /^(?:ui\/(?:pieces|card-faces)\/[\w-]+|ui\/stone-board|interface\/(?:dusk|dusk-phone|pass-small)|assets\/(?:wood|bar|frame|plate|tab|card|disc|ring)-[\w-]{8})\.webp$/.test(file));
/** The lists of a style come one after another: with everything at once, the code of the Painted board took 3 s on a slow line. */
const STYLE_FILES = {
  'kingdown-keep-pixel': [ALLOWLIST.filter(file => /^(?:assets\/(?:PixelBoard|PixelFigures|atlas)[\w-]*\.(?:js|webp|wasm)|ui\/pixel(?:-art)?\/[\w-]+\.webp)$/.test(file))],
  'kingdown-keep-paper': [PAINTED_ART, PAINTED_CODE],
  'kingdown-keep-classic': [[...PAINTED_CODE, PAINTED_SKIN], PAINTED_ART],
  // The code of the Daily and of Learn, for a player who has opened the Daily: each release gives it a new name.
  'kingdown-keep-daily': [ALLOWLIST.filter(file => /^assets\/(?:controller|chronicle)-[\w-]+\.(?:js|css)$/.test(file))],
};
/** The painted art of Paper and Painted from an older cache of this site. An open tab of an older page does not ask for
 *  it, so a Paper player who goes offline right after an update keeps the stills. First every old copy is copied with no
 *  network. The names have no content hash, so then each copy is checked against the server, six at a time: a 304 keeps
 *  it, new bytes replace it. A lost answer or a broken download keeps the old copy, and the other files go on. It only
 *  adds public files. */
async function carryStyleArt(cache) {
  const copied = [];
  try {
    const files = [...PAINTED_ART, PAINTED_SKIN].filter(file => ALLOWLIST.includes(file));
    if (!files.length) return;
    for (const name of await caches.keys()) {
      if (!name.startsWith('kingdown-') || name === CACHE) continue;
      const old = await caches.open(name);
      for (const file of files) {
        try {
          const request = new Request(new URL(file, START)), key = publicKey(request);
          if (!key || await cache.match(key, { ignoreVary: true })) continue;
          const hit = await old.match(key, { ignoreVary: true });
          if (!hit || !cacheable(request, hit)) continue;
          const tag = hit.headers.get('ETag');
          await cache.put(key, hit);
          copied.push({ request, key, tag });
        } catch { /* This file can enter the cache on use. */ }
      }
    }
  } catch { /* A page asks for the art again (kingdown-keep-paper). */ }
  const check = async ({ request, key, tag }) => {
    try {
      const answer = await fetch(tag ? new Request(request, { headers: { 'If-None-Match': tag }, cache: 'no-store' }) : new Request(request, { cache: 'reload' }));
      // A put whose body breaks fails as a whole, so the old copy stays.
      if (answer.status !== 304 && cacheable(request, answer)) await cache.put(key, answer);
    } catch { /* The old copy is better than none. */ }
  };
  await Promise.all(Array.from({ length: Math.min(6, copied.length) }, async () => { while (copied.length) await check(copied.shift()); }));
  // Code has a new name in each build, so there is no old copy of it. An older cache with the skin of the Painted board is
  // from a page that showed it, or from a build that installed it for everybody: get the code of that board now.
  // Without all of it this install fails, as with a lost file of the list: the version before it still plays that board offline.
  if (!PAINTED_CODE.length || !await has(cache, [PAINTED_SKIN])) return;
  await keep([PAINTED_CODE]);
  if (!await has(cache, PAINTED_CODE)) throw new Error('The code of the Painted board did not come');
}
async function has(cache, files) {
  for (const file of files) if (!await cache.match(new URL(file, START).href, { ignoreVary: true })) return false;
  return true;
}
async function keep(lists) {
  // The request can come before the activate event ends. It only adds files, as a fetch does, so it needs no active-worker check.
  // One failed file does not stop the others: it can enter the cache on use.
  for (const files of lists) await Promise.all(files.map(file => ALLOWLIST.includes(file) && asset(new Request(new URL(file, START))).catch(() => {})));
}

/** A bad address throws here. The static check for one is newer than the oldest supported browsers (Safari 16.4). */
function ownPage(source) {
  try { return source?.type === 'window' && new URL(source.url).origin === self.location.origin; } catch { return false; }
}

self.addEventListener('message', event => {
  const { data, source, ports } = event;
  if (Object.hasOwn(STYLE_FILES, data?.type ?? '') && ownPage(source)) {
    event.waitUntil(keep(STYLE_FILES[data.type])); return;
  }
  // The pictures and the code that a page showed before this worker stood. keep() takes only the files of the list.
  if (data?.type === 'kingdown-keep-shown' && Array.isArray(data.files) && ownPage(source)) {
    const files = data.files.slice(0, 1500).filter(file => typeof file === 'string' && file.startsWith(START)).map(file => file.slice(START.length));
    event.waitUntil(keep(Array.from({ length: Math.ceil(files.length / 12) }, (_, i) => files.slice(i * 12, i * 12 + 12)))); return;
  }
  if (data?.type !== 'kingdown-cache-policy' || typeof data.requestId !== 'string' || !data.requestId
    || !ownPage(source) || ports.length !== 1 || typeof ports[0]?.postMessage !== 'function') return;
  event.waitUntil((async () => {
    if (data.installing === true) {
      // All writes use cacheable(); missing public files do not make private traffic unsafe.
      await checkOwnCache(false);
      ports[0].postMessage({ type: 'kingdown-cache-policy', requestId: data.requestId, policy: INSTALL_POLICY, version: VERSION });
      return;
    }
    await purgeOldCaches();
    checkActiveWorker();
    ports[0].postMessage({ type: 'kingdown-cache-policy', requestId: data.requestId, policy: POLICY, version: VERSION });
  })());
});

/** The old page (index.html) is not in the install. A visit keeps it for offline play when each file that it names is of
 *  this build, and only after all its code is here: half of it would stand still on "Loading the board". */
async function keepOldPage(cache, request, response) {
  const named = [...(await response.clone().text()).matchAll(/"\/(assets\/[^"?]+)"/g)].map(([, file]) => file), files = [...new Set([...named, ...OLD_PAGE])];
  if (!cacheable(request, response) || !files.every(file => ALLOWLIST.includes(file))) return;
  await keep([files]);
  if (await has(cache, files)) await cache.put(INDEX, response);
}

async function withinPageTimeout(work) {
  let timer;
  const timeout = new Promise(resolve => { timer = setTimeout(resolve, PAGE_TIMEOUT_MS, null); });
  try { return await Promise.race([work, timeout]); }
  finally { clearTimeout(timer); }
}

/** Network first. Keep the install shell for offline use and for a host that fails. */
async function page(request, event) {
  const key = publicKey(request);
  const cache = await caches.open(CACHE).catch(() => null);
  const network = fetch(request);
  event.waitUntil(network.then(() => {}, () => {}));
  try {
    const first = await withinPageTimeout(network);
    if (first && cache && key === INDEX) event.waitUntil(keepOldPage(cache, request, first.clone()).catch(() => {}));
    if (first && first.status < 500) return first;
  } catch { /* Use the cache when offline. */ }
  // next.html is the page of the root link: the install keeps one copy.
  const kept = await cache?.match(key === NEXT ? START : key, { ignoreVary: true }).catch(() => undefined);
  // Offline, the address of an old page that was never open here goes to the game, which has the same saved games.
  return kept ?? (key === INDEX ? network.catch(() => Response.redirect(START, 302)) : network);
}

/** Runtime startup files change with each deploy. Use the network first, keep the fresh copy, and use the
 *  install copy only when offline. Frames stay cache first: their names are content hashes. */
async function fresh(request, event) {
  const cache = await caches.open(CACHE).catch(() => null);
  const network = fetch(request);
  event.waitUntil(network.then(() => {}, () => {}));
  try {
    const response = await network;
    if (cache && cacheable(request, response)) {
      try { await cache.put(publicKey(request), response.clone()); } catch { /* Keep the network response. */ }
    }
    return response;
  } catch (error) {
    const hit = await cache?.match(request, { ignoreVary: true }).catch(() => undefined);
    if (hit) return hit;
    throw error;
  }
}

/** Public assets use only their exact URL. The page and keep() can ask for one file at the same time. One download is
 *  enough; WebKit does not join them itself. A line can hold a download for ever, so the next request waits for it only
 *  as long as for a page, and then asks the line itself: a reload gets the file. */
const loading = new Map();
function startDownload(key) {
  let wake;
  const ready = new Promise(resolve => { wake = resolve; });
  const group = {
    ready, attempts: 0,
    finish() {
      if (loading.get(key) !== group) return;
      loading.delete(key);
      wake();
    },
  };
  loading.set(key, group);
  return group;
}
async function asset(request) {
  const key = publicKey(request), first = loading.get(key);
  if (first) await withinPageTimeout(first.ready);
  // A cached copy, even from an earlier group, releases every waiter. Only the newest failure can end the wait.
  const group = loading.get(key) ?? startDownload(key);
  const attempt = ++group.attempts;
  try { return await load(request, () => loading.get(key)?.finish()); }
  finally { if (attempt === group.attempts) group.finish(); }
}
async function load(request, cached) {
  const cache = await caches.open(CACHE).catch(() => null);
  // Module requests carry Origin; install requests do not. Ignore only Vary.
  const hit = await cache?.match(request, { ignoreVary: true }).catch(() => undefined);
  if (hit) { cached(); return hit; }
  let response;
  try { response = await fetch(request); }
  catch (error) {
    // Offline, a hand card that was never drawn shows the small picture that Paper and Painted keep (STYLE_FILES).
    const small = new URL(request.url).pathname.includes('/ui/hand/')
      && await cache?.match(request.url.replace('/ui/hand/', '/ui/card-faces/'), { ignoreVary: true }).catch(() => undefined);
    if (small) return small;
    throw error;
  }
  if (cache && cacheable(request, response)) {
    try { await cache.put(publicKey(request), response.clone()); cached(); } catch { /* Keep the network response. */ }
  }
  return response;
}

self.addEventListener('fetch', event => {
  const key = publicKey(event.request);
  if (key === null) {
    const url = new URL(event.request.url);
    if (event.request.mode === 'navigate' && url.origin === self.location.origin && /^\/(?:play(?:\/.*)?|g\/[^/]+\/?|j\/?)$/.test(url.pathname)) {
      event.respondWith(fetch(event.request).catch(() => new Response('<!doctype html><html lang="en"><meta name="viewport" content="width=device-width,initial-scale=1"><title>King Down</title><main style="max-width:30rem;margin:15vh auto;padding:24px;color:#262e2c;background:#f7f5ed;font:18px/1.5 sans-serif"><h1>You are offline</h1><p>Connect to open your online games. You can play on this device.</p><a style="display:inline-block;padding:12px" href="/next.html">Play on this device</a></main></html>', { headers: { 'Content-Type': 'text/html', 'Cache-Control': 'no-store' } })));
      return;
    }
    // A shared piece or Daily link is not in the offline list. Offline, send it to the root link, which the cache answers.
    const link = event.request.mode === 'navigate' && event.request.method === 'GET' && url.origin === self.location.origin
      && ![...url.searchParams.keys()].some(key => AUTH_QUERY.test(key))
      && /^\/(?:(archer|beast|guard|knight|maester|ogre|paladin)(?:\.html)?|(daily)\.html)$/.exec(url.pathname);
    if (link) {
      const offline = new URL(link[2] ? '?daily=1' : `?try=${link[1]}`, START).href;
      event.respondWith(fetch(event.request).catch(() => Response.redirect(offline, 302)));
    }
    return;
  }
  // A figure that a page asks for stands on it now. The browser puts a picture behind the movement data of the board
  // (500 KB), but not a request of the worker itself.
  const request = key.includes('/ui/pieces/') ? new Request(key) : event.request;
  event.respondWith(key === START || key === INDEX || key === NEXT ? page(request, event)
    : FRESH.has(key) ? fresh(request, event) : asset(request));
});
