// Starts the real app in a frame, with made-up card data and a collection made for the test.
import { raw } from './cards.js';

const TEST = 'test-deck';
export const collection = () => ({ version: 2, onboarded: true, owned: { 30075: { n: 3, custom: 1 }, 26001: { n: 2, custom: 0 }, 30001: { n: 1, custom: 0 } }, packStatus: {},
  decks: [{ id: TEST, name: 'Test <deck>', built: false, cards: { 30075: 3, 26001: 2 }, source: '', notes: '' },
    { id: 'other', name: 'Other', built: true, cards: { 30001: 1, 30030: 2 }, source: '', notes: '' }],
  printQueue: [{ id: 'job', created: '2026-12-01T10:00:00.000Z', title: 'Job', cards: { 30003: 1 }, decks: [] }], meta: { updated: '2026-12-01T10:00:00.000Z' } });

const done = request => new Promise((resolve, reject) => { request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); });
async function storage(use) {
  const open = indexedDB.open('netrunner-collection', 1);
  open.onupgradeneeded = () => { for (const s of ['state', 'nrdb', 'settings']) open.result.createObjectStore(s); };
  const conn = await done(open);
  try { return await use((store, mode = 'readonly') => conn.transaction(store, mode).objectStore(store)); } finally { conn.close(); }
}
export const stored = () => storage(store => done(store('state').get('collection')));

/** Waits until fn gives something. */
export async function until(fn, what) {
  for (const from = Date.now(); Date.now() - from < 10e3;) {
    const x = await fn();
    if (x) return x;
    await new Promise(r => setTimeout(r, 20));
  }
  throw new Error(`Waited too long for ${what}`);
}

/** An installed copy of the app would answer instead of the files as they are now. */
const isShell = name => name.startsWith('shell-');
async function uninstall(folder) {
  for (const r of await navigator.serviceWorker.getRegistrations()) if (r.scope === folder) await r.unregister();
  for (const name of await caches.keys()) if (isShell(name)) await caches.delete(name);
}

/** -> { win, $, go, act, errors, close }. answers: what other sites answer, as [the beginning of an address, a function that gives a Response].
    start: the stored collection, or null for someone new. */
export async function openApp(answers = [], start = collection()) {
  const folder = new URL('../../static/', import.meta.url).href;
  // This address could have a collection of its own, if someone used the app here. The tests replace what's stored, so then they don't run.
  const there = await stored();
  if (there && !there.decks?.some(d => d.id === TEST)) throw new Error('This address has a collection already. Serve the project at another port to run this test.');
  await uninstall(folder);
  await storage(async store => {
    await done(store('nrdb', 'readwrite').put({ ...raw, fetched: new Date().toISOString() }, 'data'));
    if (start) await done(store('state', 'readwrite').put(start, 'collection'));
  });
  localStorage.clear();
  const frame = document.createElement('iframe'), errors = [];
  frame.style.cssText = 'width: 1000px; height: 700px; position: absolute; left: -2000px';
  document.body.append(frame);
  frame.src = `${folder}#collection`;
  await until(() => frame.contentDocument?.URL.startsWith(folder) && frame.contentDocument.querySelector('#app'), 'the page');
  const win = frame.contentWindow, $ = s => win.document.querySelector(s);
  win.addEventListener('error', e => { if (e.message) errors.push(e.message); });
  win.addEventListener('unhandledrejection', e => errors.push(String(e.reason?.message || e.reason)));
  // Nothing here uses the internet. The Draft page asks for newer card data, for one, as the made-up cards aren't in its card file.
  const { fetch } = win;
  win.fetch = async (address, ...more) => {
    const { href, origin } = new URL(address.url ?? address, win.location);
    if (origin === location.origin) return fetch.call(win, address, ...more);
    const answer = answers.find(([start]) => href.startsWith(start))?.[1];
    if (!answer) throw new TypeError('No internet in this test');
    return answer(href);
  };
  await until(() => $('#app').firstElementChild && !$('#app > .loading'), 'the app to start');
  const started = win.performance.timeOrigin;
  return { win, $, errors,
    /** Opens a page and waits until it's drawn. */
    async go(hash, selector) { win.location.hash = hash; return until(() => win.location.hash === hash && $(selector), `${selector} on ${hash}`); },
    act: name => until(() => $(`[data-act="${name}"]`), `the button ${name}`).then(el => el.click()),
    /** Waits until the app is installed, marks its own copies of the page and of app.js, and starts it again. -> which of the two it started from */
    async restartInstalled() {
      const worker = async () => { const r = await win.navigator.serviceWorker.getRegistration(); return r?.active || r?.waiting || r?.installing; };
      await until(async () => (await worker())?.state === 'activated', 'the service worker').catch(async e => { throw new Error(`${e.message}, which is ${(await worker())?.state ?? 'not registered'}`); });
      const cache = await caches.open((await caches.keys()).find(isShell));
      for (const [file, mark] of [[folder, '<meta name="from-cache">'], [`${folder}app.js`, '\nglobalThis.fromCache = true;']]) {
        const kept = await cache.match(file);
        await cache.put(file, new Response(await kept.text() + mark, { headers: kept.headers }));
      }
      win.location.reload();
      await until(() => frame.contentWindow.performance.timeOrigin > started, 'the reload');
      await until(() => $('#items tr'), 'the app to start again');
      return { page: !!$('meta[name="from-cache"]'), app: win.fromCache === true };
    },
    /** Leaves nothing behind: the made-up collection would open as a real one for whoever uses the app at this address. */
    async close() {
      frame.remove();
      await uninstall(folder);
      await storage(async store => {
        await done(store('state', 'readwrite').delete('collection'));
        for (const key of ['data', 'decklists']) await done(store('nrdb', 'readwrite').delete(key));
      });
      localStorage.clear();
    } };
}
