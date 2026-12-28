'use strict';
// Service worker: serves the app from its cache so it works offline, and caches card images as they're viewed.
// NetrunnerDB API calls pass through untouched; the app keeps that data in IndexedDB itself.

// Change VERSION with every deploy. The new worker then caches the new files and waits; the app shows
// "New version available" and switches only when the user taps Reload.
const VERSION = '2026-12-28.7';
const SHELL = 'shell-' + VERSION;
// Card images, the oldest removed first. The 750 px ones (xlarge) are about four times the size, so they have their
// own limit; a grid draft has about 280 different cards. Roughly 30 MB and 60 MB when full.
const IMAGES = { name: 'images', max: 600 }, LARGE = { name: 'images-large', max: 300 };
const FILES = ['./', 'app.js', 'app.css', 'manifest.webmanifest', 'changelog.json', 'draft/view.js', 'draft/pick.js', 'draft/pack.js',
  'draft/rules.js', 'draft/save.js', 'draft/saved.js', 'draft/pools.js', 'draft/form.js', 'draft/starter.js', 'draft/limits.js', 'draft/slots.js', 'draft/choices.js', 'draft/print.js', 'draft/page.js', 'draft/draft.css', 'draft/config.js', 'draft/settings.js', 'draft/count.js',
  'draft/cards.json', 'draft/generate.js', 'draft/lists.js', 'draft/names.js', 'draft/connection.js', 'draft/online.js', 'draft/online-screens.js', 'draft/random.js', 'draft/worker.js', 'icons/icons.css', 'icons/netrunner.woff',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
  // The PDF library for proxy sheets (about 400 kB). The app loads it only to make a PDF, but it is precached so
  // that works offline too, with card images already kept.
  'vendor/jspdf.umd.min.js'];

self.addEventListener('install', e => {
  e.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    await Promise.all(FILES.map(async f => {
      // cache: 'reload' skips the browser's HTTP cache, and the ?v= skips caches in front of the site (Cloudflare
      // kept serving the old app.js for hours after a deploy), so a new version never precaches old files.
      // It is stored under the plain name, which is what the app asks for.
      const res = await fetch(new Request(`${f}${f.includes('?') ? '&' : '?'}v=${VERSION}`, { cache: 'reload' }));
      if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`);
      // A redirected response can't answer a page load, so keep a plain copy (some servers redirect, e.g. to add a /).
      await cache.put(f, res.redirected ? new Response(await res.blob(), { headers: res.headers }) : res);
    }));
  })());
});

self.addEventListener('message', e => { if (e.data === 'skip-waiting') self.skipWaiting(); });

self.addEventListener('activate', e => {
  e.waitUntil((async () => {
    for (const k of await caches.keys()) if (k.startsWith('shell-') && k !== SHELL) await caches.delete(k);
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', e => {
  const req = e.request, url = new URL(req.url);
  if (req.method !== 'GET') return;
  if (url.origin === location.origin) e.respondWith(fromShell(req));
  else if (url.hostname === 'card-images.netrunnerdb.com') e.respondWith(image(e));
});

async function fromShell(req) {
  const cache = await caches.open(SHELL);
  // Any page in scope is the app (routes live in the hash), whatever its query string.
  const hit = req.mode === 'navigate' ? await cache.match('./') : await cache.match(req);
  return hit || fetch(req);
}

// Cache-first. Offline, an image never seen fails, and the app shows the card title in its place.
async function image(e) {
  const { name, max } = e.request.url.includes('/xlarge/') ? LARGE : IMAGES;
  // In any cache: earlier versions kept the large images with the others.
  const hit = await caches.match(e.request, { ignoreVary: true });
  if (hit) return hit;
  let res;
  try { res = await fetch(e.request); } catch { return Response.error(); }
  // Only real (CORS) responses: an opaque one counts as several MB against the storage quota.
  if (res.ok && res.type === 'cors') {
    const copy = res.clone();
    e.waitUntil(caches.open(name).then(async cache => { await cache.put(e.request, copy); await trim(cache, max); }));
  }
  return res;
}

// cache.keys() lists entries in the order they were added, so the first ones are the oldest.
async function trim(cache, max) {
  const keys = await cache.keys();
  for (const k of keys.slice(0, Math.max(0, keys.length - max))) await cache.delete(k);
}
