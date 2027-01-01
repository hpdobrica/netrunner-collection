'use strict';

/* ---------- utilities ---------- */

const $ = (sel, el = document) => el.querySelector(sel);
// Focus a text field only where that doesn't pop up an on-screen keyboard (a mouse or trackpad, not a phone).
const focusIfNoKeyboard = el => { if (el && matchMedia('(pointer: fine)').matches) el.focus(); };
const $$ = (sel, el = document) => [...el.querySelectorAll(sel)];
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const norm = s => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/[’‘`]/g, "'").replace(/[“”]/g, '"').toLowerCase().replace(/\s+/g, ' ').trim();
// A looser key, only for matching names typed or pasted: no ™ or punctuation, ₂ read as 2. Card keys stay norm().
const loose = s => norm(String(s ?? '').replace(/[™®©]/g, '').normalize('NFKD')).replace(/[^a-z0-9 ]+/g, '').replace(/\s+/g, ' ').trim();
const plural = (n, w, ws = w + 's') => `${n} ${n === 1 ? w : ws}`;
const uid = () => Math.random().toString(36).slice(2, 10);
const sel = key => `[data-key="${CSS.escape(key)}"]`;
const store = {
  get(k, d) { try { const v = localStorage.getItem('nrc:' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('nrc:' + k, JSON.stringify(v)); } catch { /* storage unavailable */ } },
  remove(k) { try { localStorage.removeItem('nrc:' + k); } catch { /* storage unavailable */ } },
};

const FACTIONS = {
  'anarch': ['Anarch', '#e8692c'], 'criminal': ['Criminal', '#3f7fd9'], 'shaper': ['Shaper', '#4caf50'],
  'adam': ['Adam', '#b39b5a'], 'apex': ['Apex', '#b04040'], 'sunny-lebeau': ['Sunny Lebeau', '#8a8aa0'],
  'neutral-runner': ['Neutral', '#8a8f98'],
  'haas-bioroid': ['Haas-Bioroid', '#8b5bd6'], 'jinteki': ['Jinteki', '#d1414b'], 'nbn': ['NBN', '#e0b021'],
  'weyland-consortium': ['Weyland', '#3b9a6e'], 'neutral-corp': ['Neutral', '#8a8f98'],
};
const RUNNER_FACTIONS = ['anarch', 'criminal', 'shaper', 'adam', 'apex', 'sunny-lebeau', 'neutral-runner'];
const CORP_FACTIONS = ['haas-bioroid', 'jinteki', 'nbn', 'weyland-consortium', 'neutral-corp'];
const TYPES = ['identity', 'agenda', 'asset', 'upgrade', 'operation', 'ice', 'event', 'hardware', 'resource', 'program'];
const TYPE_NAMES = { identity: 'Identity', agenda: 'Agenda', asset: 'Asset', upgrade: 'Upgrade', operation: 'Operation', ice: 'Ice', event: 'Event', hardware: 'Hardware', resource: 'Resource', program: 'Program' };
// Fantasy Flight Games published up to 2018. Any other cycle is Null Signal's, but for the sets in FFG_DESIGN_SETS.
const FFG_CYCLES = new Set(['core', 'genesis', 'creation-and-control', 'spin', 'draft', 'honor-and-profit', 'lunar', 'order-and-chaos',
  'sansan', 'data-and-destiny', 'mumbad', 'flashpoint', 'red-sand', 'terminal-directive', 'core2', 'kitara', 'reign-and-reverie',
  'magnum-opus', 'napd']);
// System Core 2019 and Salvaged Memories: released by NISEI, but with FFG's own cards, "© FFG" included. They count as FFG's.
const FFG_DESIGN_SETS = ['sc19', 'sm'];
const PUBLISHERS = { nsg: 'Null Signal', ffg: 'FFG' };
// Set symbols come from NetrunnerDB's icon font, one per cycle (Downfall and Uprising share the Ashes symbol).
const setIcon = cycle => `<i class="set-icon ic-${esc(cycle || '')}" aria-hidden="true"></i>`;
const fcolor = f => (FACTIONS[f] || ['', '#888'])[1];
const fname = f => (FACTIONS[f] || [f])[0];

/* ---------- NetrunnerDB data ---------- */

const DB = { titles: new Map(), loose: new Map(), titleList: [], byCode: new Map(), packs: [], packByCode: new Map(), cycles: new Map(), tpl: '' };

// NetrunnerDB data goes into the page, so it is checked as it's loaded: codes are letters, digits and dashes
// (they go into attributes, links and class names as they are), numbers are numbers, and the image template
// points at NetrunnerDB's image server. Anything else is left out. Names and text are escaped where shown.
const CODE = /^[\w-]{1,64}$/;
const okCode = v => typeof v === 'string' && CODE.test(v);
const okNum = v => v == null ? undefined : Number.isFinite(+v) && typeof v !== 'object' ? +v : undefined;
const DEFAULT_TPL = 'https://card-images.netrunnerdb.com/v2/large/{code}.jpg';
const okTpl = v => typeof v === 'string' && /^https:\/\/card-images\.netrunnerdb\.com\/[\w/.{}-]*\{code\}[\w/.{}-]*$/.test(v);

function loadDB(raw) {
  DB.tpl = okTpl(raw.imageUrlTemplate) ? raw.imageUrlTemplate : DEFAULT_TPL;
  DB.fetched = raw.fetched;
  const nums = (o, keys) => { for (const k of keys) o[k] = okNum(o[k]); return o; };
  const cycles = raw.cycles.filter(c => okCode(c?.code)).map(c => nums({ ...c }, ['position']));
  DB.cycles = new Map(cycles.map(c => [c.code, { ...c, order: c.code === 'draft' ? 9999 : c.position }]));
  const packs = raw.packs.filter(p => okCode(p?.code) && okCode(p.cycle_code)).map(p => nums({ ...p }, ['position']))
    .map(p => ({ ...p, cycle: DB.cycles.get(p.cycle_code), cards: [] }))
    .sort((a, b) => (a.cycle?.order ?? 9998) - (b.cycle?.order ?? 9998) || a.position - b.position);
  packs.forEach((p, i) => { p.order = i; p.publisher = FFG_CYCLES.has(p.cycle_code) || FFG_DESIGN_SETS.includes(p.code) ? 'ffg' : 'nsg'; });
  DB.packByCode = new Map(packs.map(p => [p.code, p]));
  DB.byCode = new Map();
  DB.titles = new Map();
  for (const c of raw.cards) {
    const pack = DB.packByCode.get(c?.pack_code);
    if (!pack || !okCode(c.code) || typeof c.title !== 'string') continue;
    // Side, faction and type are short lowercase codes; they show as names, or as they are if unknown.
    if (![c.side_code, c.faction_code, c.type_code].every(v => typeof v === 'string' && /^[a-z-]{1,40}$/.test(v))) continue;
    const card = nums({ ...c, pack, key: norm(c.stripped_title || c.title) }, ['position', 'quantity', 'deck_limit', 'faction_cost',
      'agenda_points', 'advancement_cost']);
    DB.byCode.set(c.code, card);
    pack.cards.push(card);
    let t = DB.titles.get(card.key);
    if (!t) DB.titles.set(card.key, t = { key: card.key, printings: [] });
    t.printings.push(card);
  }
  for (const p of packs) p.cards.sort((a, b) => a.position - b.position);
  DB.packs = packs.filter(p => p.cards.length);
  for (const t of DB.titles.values()) {
    t.printings.sort((a, b) => a.pack.order - b.pack.order);
    const c = t.newest = t.printings[t.printings.length - 1];
    Object.assign(t, { title: c.title, side: c.side_code, faction: c.faction_code, type: c.type_code, deckLimit: c.deck_limit ?? 3 });
    t.rotated = t.printings.every(p => p.pack.cycle?.rotated);
    t.publishers = new Set(t.printings.map(p => p.pack.publisher));
    t.nameKey = norm(c.title);
    t.search = t.nameKey + ' ' + norm([c.stripped_text, c.keywords].join(' '));
  }
  DB.titleList = [...DB.titles.values()].sort((a, b) => a.title.localeCompare(b.title));
  // Names by loose key, for lists that spell a name differently ("Blueberry! Diesel", "Paule's Café", "O2 Shortage").
  // A loose key two titles share matches neither.
  DB.loose = new Map();
  const alias = (k, t) => { if (k) { const x = DB.loose.get(k); DB.loose.set(k, x && x !== t ? null : t); } };
  for (const t of DB.titles.values()) for (const p of t.printings) { alias(loose(p.title), t); alias(loose(p.stripped_title), t); }
  const note = $('#db-note');
  if (note) note.textContent = `${DB.byCode.size} printings · ${DB.packs.length} products · fetched ${(DB.fetched || '').slice(0, 10)}`;
}

const imgUrl = (code, size = 'medium') => DB.tpl.replace('{code}', code).replace('/large/', `/${size}/`);

// NetrunnerDB's 750 × 1050 px image. Most older cards have none.
const imgLarge = code => imgUrl(code, 'xlarge').replace(/\.jpg$/, '.webp');

const NRDB_API = 'https://netrunnerdb.com/api/2.0/public/';
const NRDB_MAX_AGE = 7 * 24 * 3600e3;

// Fetches cards, cycles and packs straight from NetrunnerDB (it allows cross-origin requests) and caches them.
async function fetchNrdb() {
  const get = async name => {
    let r;
    try { r = await fetch(NRDB_API + name); } catch { throw new Error(offlineMsg('Could not reach NetrunnerDB.')); }
    if (!r.ok) throw new Error(`NetrunnerDB ${name}: HTTP ${r.status}`);
    return r.json();
  };
  const [cards, cycles, packs] = await Promise.all(['cards', 'cycles', 'packs'].map(get));
  const raw = {
    fetched: new Date().toISOString(), lastUpdated: cards.last_updated, imageUrlTemplate: cards.imageUrlTemplate,
    cycles: cycles.data, packs: packs.data, cards: cards.data,
  };
  await idb.put('nrdb', 'data', raw);
  channel?.postMessage({ type: 'nrdb' });
  return raw;
}

async function refreshCards() {
  loadDB(await fetchNrdb());
  render();
}

const offlineMsg = msg => navigator.onLine === false ? 'You are offline. ' + msg : msg;

/* ---------- storage (IndexedDB) ---------- */

// One database: the collection in `state`, cached NetrunnerDB data in `nrdb`, and `settings` for later use.
const idb = {
  conn: null,
  open() {
    return this.conn ||= new Promise((resolve, reject) => {
      const r = indexedDB.open('netrunner-collection', 1);
      r.onupgradeneeded = () => { for (const s of ['state', 'nrdb', 'settings']) r.result.createObjectStore(s); };
      r.onsuccess = () => {
        // Let a newer version of the app upgrade the database instead of blocking it.
        r.result.onversionchange = () => { r.result.close(); this.conn = null; };
        r.result.onclose = () => { this.conn = null; }; // the browser closed it; the next use opens it again
        resolve(r.result);
      };
      r.onerror = () => reject(r.error);
      r.onblocked = () => reject(new Error('Close the app\'s other tabs and reload.'));
    }).catch(e => { this.conn = null; throw e; }); // so that Try again can work
  },
  async tx(store, mode, fn) {
    const db = await this.open();
    return new Promise((resolve, reject) => {
      const t = db.transaction(store, mode);
      let out;
      fn(t.objectStore(store), v => { out = v; });
      t.oncomplete = () => resolve(out);
      t.onerror = t.onabort = e => reject(e.target.error || new Error('Storage aborted'));
    });
  },
  get(store, key) { return this.tx(store, 'readonly', (os, done) => { os.get(key).onsuccess = e => done(e.target.result); }); },
  put(store, key, v) { return this.tx(store, 'readwrite', os => os.put(v, key)); },
  // Stores v only if ok(what is stored now), in one step, so two tabs can't overwrite each other. Returns whether it did.
  swap(store, key, ok, v) {
    return this.tx(store, 'readwrite', (os, done) => {
      os.get(key).onsuccess = e => {
        const same = ok(e.target.result);
        if (same) os.put(v, key);
        done(same);
      };
    });
  },
};

// Other open tabs reload the collection after this one saves, instead of later overwriting it with older data.
const channel = 'BroadcastChannel' in window ? new BroadcastChannel('netrunner-collection') : null;

/* ---------- collection state ---------- */

let S = null;
// base: meta.updated of the version this tab last loaded or saved. A stored version with a different one was
// written by another tab, so this tab reloads rather than overwrite it.
let saveTimer = null, dirty = false, counted = false, base = null, flushing = Promise.resolve();

// Brings a stored or restored collection (version 1 or 2) up to the current format.
// A backup can come from anyone, so it is rebuilt field by field: every field the format has is kept, values of
// the wrong kind are dropped or replaced by their default, and nothing else is copied. Counts become whole
// numbers and deck ids safe characters, so they can go into the page as they are.
function migrate(s) {
  s = isObj(s) ? s : {};
  const out = { version: 2, owned: {}, decks: [], packStatus: {}, onboarded: s.onboarded === true, meta: {} };
  for (const [code, o] of ownEntries(s.owned)) {
    // An entry is { n, custom }; a bare number is read as n.
    const n = count(isObj(o) ? o.n : o);
    if (n) out.owned[code] = { n, custom: Math.min(n, count(o?.custom)) };
  }
  const ids = new Set();
  for (const d of Array.isArray(s.decks) ? s.decks : []) {
    if (!isObj(d)) continue;
    let id = typeof d.id === 'string' && /^[\w-]{1,64}$/.test(d.id) && !ids.has(d.id) ? d.id : uid();
    while (ids.has(id)) id = uid();
    ids.add(id);
    const deck = { id, name: str(d.name), built: d.built === true, cards: {}, source: '', notes: str(d.notes) };
    for (const [code, q] of ownEntries(d.cards)) if (count(q)) deck.cards[code] = count(q);
    // Only the app sets source, always to a NetrunnerDB deck page.
    if (typeof d.source === 'string' && /^https:\/\/netrunnerdb\.com\/[\w/-]*$/i.test(d.source)) deck.source = d.source;
    if (isoDate(d.created)) deck.created = d.created;
    out.decks.push(deck);
  }
  // Print jobs: PDFs made but not yet marked printed. { id, created, title, cards: { printing code: copies }, decks: [deck id] }.
  // Added after version 2 came out; an older version of the app leaves it out of a restore.
  const jobIds = new Set();
  for (const j of Array.isArray(s.printQueue) ? s.printQueue.slice(0, 200) : []) {
    if (!isObj(j)) continue;
    const job = { id: typeof j.id === 'string' && /^[\w-]{1,64}$/.test(j.id) && !jobIds.has(j.id) ? j.id : uid(),
      created: isoDate(j.created) ? j.created : new Date().toISOString(), title: str(j.title).slice(0, 200), cards: {}, decks: [] };
    for (const [code, q] of ownEntries(j.cards)) if (count(q)) job.cards[code] = count(q);
    for (const id of Array.isArray(j.decks) ? j.decks : []) if (typeof id === 'string' && /^[\w-]{1,64}$/.test(id)) job.decks.push(id);
    if (!Object.keys(job.cards).length) continue;
    jobIds.add(job.id);
    (out.printQueue ||= []).push(job);
  }
  for (const [code, v] of ownEntries(s.packStatus)) if (v === 'partial' || v === 'done') out.packStatus[code] = v;
  if (s.locked === true) out.locked = true;
  if (['all', 'nsg', 'ffg'].includes(s.publisher)) out.publisher = s.publisher;
  // The changed draft settings. Kept as they are, whatever is in them, so that a newer version's settings survive. The Draft page
  // checks them when it uses them (configFrom() in draft/config.js).
  if (isObj(s.draftConfig) && isShallow(s.draftConfig, 12) && JSON.stringify(s.draftConfig).length <= 100000) out.draftConfig = s.draftConfig;
  // The choices on the Draft page's form. That page checks them too (remembered() in draft/choices.js).
  if (isObj(s.draftChoices) && isShallow(s.draftChoices, 12) && JSON.stringify(s.draftChoices).length <= 1000) out.draftChoices = s.draftChoices;
  // Finished drafts the user saved. That page checks these too, field by field (readSaved() in draft/saved.js). Only what's far too
  // large or deep for one is dropped here. An empty list is kept, see reloadState().
  if (Array.isArray(s.savedDrafts)) out.savedDrafts = s.savedDrafts.filter(d => isObj(d) && isShallow(d, 8) && JSON.stringify(d).length <= 50000).slice(0, 100);
  const m = isObj(s.meta) ? s.meta : {};
  for (const k of ['updated', 'changed', 'lastBackup', 'firstUnbackedChange']) if (isoDate(m[k])) out.meta[k] = m[k];
  if (count(m.changesSinceBackup)) out.meta.changesSinceBackup = count(m.changesSinceBackup);
  if (!out.onboarded && Object.keys(out.owned).length) out.onboarded = true;
  return out;
}

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
// A plain object's own entries, without __proto__ (assigning it would change an object's prototype).
const ownEntries = o => isObj(o) ? Object.entries(o).filter(([k]) => k !== '__proto__') : [];
// A count: a whole number from 0 up to 99 999 (numbers written as text are read too), else 0.
const count = v => { const x = typeof v === 'string' ? Number(v) : v; return typeof x === 'number' && x >= 1 ? Math.min(99999, Math.floor(x)) : 0; };
// No deeper than this many levels, so it can be stored.
const isShallow = (v, levels) => v === null || typeof v !== 'object' || (levels > 0 && Object.values(v).every(x => isShallow(x, levels - 1)));
const str = v => typeof v === 'string' ? v : '';
const isoDate = v => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));

// counts: the save changes the collection or decks, so it is a change a backup should cover.
// Lock, publisher and similar settings pass false.
function save(counts = true) {
  dirty = true;
  if (counts) counted = true;
  saveStatus('collection', 'Saving…');
  clearTimeout(saveTimer);
  saveTimer = setTimeout(flush, 400);
}

// Saves run one after another, so a tab never mistakes its own previous save for another tab's.
function flush() {
  clearTimeout(saveTimer);
  return flushing = flushing.then(writeState);
}

async function writeState() {
  if (!dirty) return;
  const now = new Date().toISOString(), m = S.meta;
  m.updated = now;
  // meta.changed is the time of the last collection or deck change; restore compares it with the backup's date.
  if (counted) { m.changesSinceBackup = (m.changesSinceBackup || 0) + 1; m.changed = now; m.firstUnbackedChange ||= now; }
  dirty = counted = false;
  try {
    const ok = await idb.tx('state', 'readwrite', (os, done) => {
      os.get('collection').onsuccess = e => {
        const stored = e.target.result;
        if (stored && stored.meta?.updated !== base) return done(false);
        os.put(S, 'collection');
        done(true);
      };
    });
    if (!ok) {
      await reloadState();
      saveStatus('collection', '');
      toast('The collection was changed in another tab, so this tab has reloaded it. Your last change here was not saved.');
      return;
    }
    base = now;
    channel?.postMessage({ type: 'state' });
    saveStatus('collection', 'Saved');
    backupNote();
  } catch (e) {
    dirty = true;
    saveStatus('collection', 'Not saved', 'Your last changes aren\'t saved.', e);
  }
}

async function loadState() {
  S = migrate(await idb.get('state', 'collection'));
  base = S.meta.updated ?? null;
  // Before setup, only Null Signal's products are shown, until another choice is made. Collections from before this default keep all.
  if (!S.onboarded) S.publisher ||= 'nsg';
}

async function reloadState() {
  clearTimeout(saveTimer);
  dirty = counted = false;
  const { savedDrafts } = S;
  await loadState();
  // A tab with a version of the app from before saved drafts leaves them out when it saves. This version never does.
  if (savedDrafts?.length && !S.savedDrafts) { S.savedDrafts = savedDrafts; save(false); }
  route();
}

// What couldn't be saved: the popup's text for the draft and the collection, until a save of it works.
const unsaved = { draft: '', collection: '' };

// part: 'collection' or 'draft'. state: 'Saving…', 'Saved', 'Not saved' (with a text for the popup and the error) or ''.
// The state in the top bar is easy to miss, so a failed save also opens a popup. There is only one, the
// draft's text first. It stays until the saves work or it's closed.
function saveStatus(part, state, text, error) {
  const el = $('#save-status'), box = $('#save-error');
  if (state !== 'Saving…') unsaved[part] = error ? `${text} Keep the app open. (${error.message || error.name})` : '';
  const left = unsaved.draft || unsaved.collection;
  el.textContent = left && state !== 'Saving…' ? 'Not saved' : state;
  el.classList.toggle('error', el.textContent === 'Not saved');
  if (left) $('#save-error-text').textContent = left;
  if (!left || error) box.hidden = !left;
}

const retryDraft = async () => { if (unsaved.draft) await (await import('./draft/view.js')).retrySave(); };

// Phones kill hidden tabs without warning, so save as soon as the page is hidden. When it comes back,
// pick up anything another tab saved meanwhile (a frozen tab can miss the broadcast).
document.addEventListener('visibilitychange', async () => {
  if (!S) return;
  if (document.visibilityState === 'hidden') { if (dirty) flush(); return; }
  await flushing;
  const stored = await idb.get('state', 'collection');
  if (!dirty && stored && stored.meta?.updated !== base) reloadState();
});
window.addEventListener('beforeunload', e => {
  if (dirty) flush();
  if (dirty || unsaved.draft) e.preventDefault();
});
channel?.addEventListener('message', async e => {
  if (!S) return;
  // With a change still waiting to be saved, save it now: the save sees the other tab's version, reloads it and
  // says that the change here was not saved, instead of dropping it silently.
  if (e.data.type === 'state') { if (dirty) flush(); else reloadState(); }
  if (e.data.type === 'nrdb') { loadDB(await idb.get('nrdb', 'data')); render(); }
});

const own = code => S.owned[code] || { n: 0, custom: 0 };

// A whole number from 0 to 99 999, the range migrate() keeps. (n | 0 would wrap a huge count round to a negative.)
const clampCount = v => Math.min(99999, Math.max(0, Math.floor(v) || 0));

function setOwn(code, n, custom) {
  n = clampCount(n);
  const c = Math.min(clampCount(custom ?? own(code).custom), n);
  if (!n) delete S.owned[code];
  else S.owned[code] = { n, custom: c };
  save();
}

// The publisher setting hides the other publisher's products, and cards only they printed.
const pubOk = p => !S.publisher || S.publisher === 'all' || p.publisher === S.publisher;
const titleVisible = t => !S.publisher || S.publisher === 'all' || t.publishers.has(S.publisher);
// Draft sets and PDFs can have cards from every set Null Signal or NISEI released, whoever designed them.
const releasedByNsg = p => p.publisher === 'nsg' || FFG_DESIGN_SETS.includes(p.code);
const visiblePacks = () => DB.packs.filter(pubOk);

const titleOwned = key => DB.titles.get(key).printings.reduce((a, p) => a + own(p.code).n, 0);
const titleCustom = key => DB.titles.get(key).printings.reduce((a, p) => a + own(p.code).custom, 0);
const packOwned = p => p.cards.reduce((a, c) => a + (own(c.code).n ? 1 : 0), 0);
// Copies of this product's printings against one complete box, as Stats counts set completion
// (extra copies don't count, other printings don't either).
// What the side list's dot, the filter and the header show: none owned, some, or a complete box.
const packState = p => { const { have, need } = packCopies(p); return have >= need ? 'complete' : have ? 'some' : 'none'; };
const PACK_STATES = { none: ['Not owned', 'todo', ''], some: ['Incomplete', 'partial', '◐ '], complete: ['Complete', 'done', '✓ '] };
// Complete boxes of a product you own: every card at least k times its quantity in the box.
const boxesOwned = p => p.cards.length ? Math.min(...p.cards.map(c => Math.floor(own(c.code).n / (c.quantity || 1)))) : 0;
const packCopies = p => p.cards.reduce((a, c) => { const q = c.quantity || 1; a.need += q; a.have += Math.min(q, own(c.code).n); return a; }, { have: 0, need: 0 });

// The printing shown on a title tile and adjusted by its +/− buttons: newest one you own, else newest.
function mainPrinting(t) {
  const ps = t.printings.filter(p => pubOk(p.pack));
  const list = ps.length ? ps : t.printings;
  for (let i = list.length - 1; i >= 0; i--) if (own(list[i].code).n) return list[i];
  return list[list.length - 1];
}

/* ---------- decks and availability ---------- */

function deckEntries(deck) {
  const m = new Map();
  for (const [code, q] of Object.entries(deck.cards)) {
    const card = DB.byCode.get(code);
    if (!card || q <= 0) continue;
    const e = m.get(card.key) || { key: card.key, code, qty: 0 };
    e.qty += q;
    m.set(card.key, e);
  }
  return [...m.values()];
}

// Cards physically sitting in built decks, per title.
function computeLocks() {
  const locks = new Map();
  for (const d of S.decks) {
    if (!d.built) continue;
    for (const e of deckEntries(d)) {
      if (!locks.has(e.key)) locks.set(e.key, []);
      locks.get(e.key).push({ deck: d, qty: e.qty });
    }
  }
  return locks;
}

const lockedQty = (locks, key, exclude) => (locks.get(key) || []).reduce((a, l) => a + (l.deck === exclude ? 0 : l.qty), 0);

// For each card in the deck: how many come from free cards, how many are in the print queue, how many from other
// built decks, and how many must still be printed. Queued copies aren't owned yet, so a deck waiting for them can't be
// built, but they aren't asked for again; like owned ones, every deck can count on them.
function planDeck(deck, locks = computeLocks(), queued = queuedByTitle()) {
  const rows = [];
  const sum = { size: 0, have: 0, borrow: 0, print: 0, printing: 0, decks: new Map(), printList: [] };
  for (const e of deckEntries(deck)) {
    const t = DB.titles.get(e.key);
    const owned = titleOwned(e.key), inQueue = queued.get(e.key) || 0;
    const need = e.qty;
    const others = (locks.get(e.key) || []).filter(l => l.deck !== deck);
    const elsewhere = others.reduce((a, l) => a + l.qty, 0);
    const have = Math.min(need, Math.max(0, owned - elsewhere));
    const printing = Math.min(need - have, inQueue);
    const print = Math.min(need - have - printing, Math.max(0, need - owned - inQueue));
    let left = need - have - printing - print;
    const borrow = [];
    for (const l of others) {
      if (left <= 0) break;
      const n = Math.min(left, l.qty);
      borrow.push({ deck: l.deck, n, has: l.qty });
      sum.decks.set(l.deck, (sum.decks.get(l.deck) || 0) + n);
      left -= n;
    }
    const borrowN = need - have - printing - print;
    rows.push({ ...e, t, owned, need, have, borrow, borrowN, print, printing });
    if (t.type !== 'identity') sum.size += e.qty;
    sum.have += have; sum.borrow += borrowN; sum.print += print; sum.printing += printing;
    if (print) sum.printList.push({ t, n: print });
  }
  sum.status = sum.print ? 'print' : sum.printing ? 'printing' : sum.borrow ? 'borrow' : 'ok';
  return { rows, sum };
}

// A deck's name for display: a deck can have none (cleared, or saved from an unnamed NetrunnerDB list).
const deckName = d => String(d.name ?? '').trim() || 'Untitled deck';
const deckIdentity = deck => deckEntries(deck).map(e => DB.titles.get(e.key)).find(t => t.type === 'identity');
function deckSide(deck) {
  const id = deckIdentity(deck);
  if (id) return id.side;
  const e = deckEntries(deck)[0];
  return e ? DB.titles.get(e.key).side : '';
}

function deckAdjust(deck, key, d) {
  const code = Object.keys(deck.cards).find(c => DB.byCode.get(c)?.key === key) || DB.titles.get(key).newest.code;
  const q = (deck.cards[code] || 0) + d;
  if (q <= 0) delete deck.cards[code]; else deck.cards[code] = q;
  const total = deckEntries(deck).find(e => e.key === key)?.qty || 0;
}

function deckText(deck) {
  const rows = deckEntries(deck).map(e => ({ ...e, t: DB.titles.get(e.key) }));
  return TYPES.flatMap(type => {
    const rs = rows.filter(r => r.t.type === type);
    if (!rs.length) return [];
    return [`${TYPE_NAMES[type]} (${rs.reduce((a, r) => a + r.qty, 0)})`, ...rs.map(r => `${r.qty}x ${r.t.title}`), ''];
  }).join('\n').trim();
}

/* ---------- decklist parsing ---------- */

const NRDB_URL = /netrunnerdb\.com\/(?:[a-z]{2}\/)?(decklist|deck\/view)\/([A-Za-z0-9-]+)/i;

function matchTitle(s) {
  const find = k => DB.titles.get(k) || DB.loose.get(loose(k)) || undefined;
  let k = norm(s), t = find(k);
  const tail = /\s*[([][^)\]]*[)\]]\s*$/;
  while (!t && tail.test(k)) { k = k.replace(tail, ''); t = find(k); }
  return t;
}

// Section headings ("Event (16)") and the summary lines deck builders add at the end: influence, agenda points,
// card totals, the sets used ("Cards up to Elevation", "Sets: …"), where it was built. Never cards, so never reported.
// Anchored to how those lines start, so a misspelled card ("1x Totally Not A Card") is still reported.
const isHeader = line => /^[\w &-]+\s*\(\d+\)$/.test(line) ||
  /^(\d+ )?(influence|agenda points?|cards)\b|influence spent|^(cards up to|deck built|total)\b|^((included|legal) )?(sets?|packs?|cycles?|products?)( used)?\s*:|netrunnerdb\.com|jinteki\.net/i.test(line);

function parseDeckText(text) {
  const cards = {}, unknown = [];
  let name = '';
  for (const raw of text.split(/\r?\n/)) {
    let line = raw.replace(/[●•○◦★☆]/g, '').trim();
    if (!line) continue;
    // No card line is this long. Matching very long lines takes seconds (the patterns below backtrack).
    if (line.length > 300) { unknown.push(line.slice(0, 60) + '…'); continue; }
    // Checked on the whole line: summary lines start with a number too ("15 influence spent", "45 cards (min 45)").
    const header = isHeader(line);
    // The whole line is tried as a title first: some start with a number ("15 Minutes"). Then a count before or
    // after it ("3x Hedge Fund", "Hedge Fund x3"), preferring the reading that names a card ("15 Minutes x2").
    let t = matchTitle(line), qty = 1, counted = false;
    if (!t) {
      const reads = [[/^(\d+)\s*[x×]?\s+(.+)$/i, 1, 2], [/^(.+?)\s+[x×]\s*(\d+)$/i, 2, 1]]
        .map(([re, q, n]) => { const m = line.match(re); return m && { qty: +m[q], line: m[n] }; }).filter(Boolean);
      const r = reads.find(x => matchTitle(x.line)) || reads[0];
      if (r) { qty = r.qty; line = r.line; counted = true; t = matchTitle(line); }
    }
    if (t) {
      cards[t.newest.code] = clampCount((cards[t.newest.code] || 0) + qty);
    } else if (header) {
      continue;
    } else if (!counted && !name && !Object.keys(cards).length && !isHeader(line)) {
      name = line;
    } else if (counted || !isHeader(line)) {
      unknown.push(raw.trim());
    }
  }
  return { name, cards, unknown };
}

async function parseDeckInput(text) {
  const m = text.match(NRDB_URL);
  if (!m) return parseDeckText(text);
  const kind = m[1].toLowerCase() === 'decklist' ? 'decklist' : 'deck';
  let r;
  try { r = await fetch(`${NRDB_API}${kind}/${m[2]}`); }
  catch { throw new Error(offlineMsg('Could not reach NetrunnerDB to read the deck link. Paste the list as text instead.')); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.data?.length) throw new Error('Deck not found on NetrunnerDB. Private decks must be shared to be readable.');
  const d = j.data[0];
  const cards = {}, unknown = [];
  for (const [code, q] of ownEntries(d.cards)) {
    if (!DB.byCode.has(code)) unknown.push(code);
    else if (count(q)) cards[code] = count(q);
  }
  return { name: str(d.name), cards, unknown, source: 'https://' + m[0] };
}

/* ---------- view state and routing ---------- */

// The deck being imported: the pasted text, and the checked deck or what's wrong with it.
const noCheck = () => ({ text: '', result: null, error: '' });

const UI = {
  view: '', arg: '',
  filters: Object.assign({ q: '', side: '', faction: '', type: '', set: '', show: 'all', hideRotated: false, sort: 'name', dir: 'asc' }, store.get('filters', {})),
  setsFilter: store.get('setsFilter', 'all'), // all, none, some, complete (older values show all)
  setsHideRotated: store.get('setsHideRotated', false),
  lfocus: null, // the Collection row picked for typing counts
  welcome: { complete: {}, partial: {}, decks: '' },
  check: noCheck(),
  modal: null,
  // Stats screen options, remembered like the Collection filters.
  stats: Object.assign({ side: '', hideRotated: false, sort: 'release', hideUnowned: true }, store.get('stats', {})),
  statsAll: {}, // shopping lists opened with Show all (this visit only)
  only: null, // { label, keys }: a Stats tap limiting the Collection list to some titles; cleared on leaving it
  // Print cards for several decks: the decks picked (none at first, this visit only), which cards, and whether
  // each deck starts a new page (both remembered).
  print: Object.assign({ ids: new Set(), mode: 'missing', split: false }, store.get('printDecks', {}), { ids: new Set() }),
  newDeck: null, // a deck made from scratch, until it has something to save
  deckEdit: null, // the deck whose cards are being edited (Edit cards on its page)
  deckGroup: store.get('deckGroup', 'type') === 'set' ? 'set' : 'type', // a deck's cards by type or by set (remembered)
};

function route() {
  const [view, ...rest] = location.hash.slice(1).split('/');
  UI.view = view || (S.onboarded ? 'collection' : 'welcome');
  // A link with a broken %-escape (e.g. #deck/%E0) would otherwise stop the app; its argument just isn't found.
  try { UI.arg = decodeURIComponent(rest.join('/')); } catch { UI.arg = ''; }
  // Leaving the Collection list drops its "showing only" list and the row picked for typing counts.
  if (UI.view !== 'collection') { UI.only = null; UI.lfocus = null; }
  // Editing a deck's cards ends when you leave its page.
  if (UI.view !== 'deck' || UI.arg !== UI.deckEdit) UI.deckEdit = null;
  // The welcome screen and setup are for the first run only; afterwards products are added on Add by set. Until setup is
  // finished or skipped, every page leads to the welcome screen, so a first visit through a link to another page still starts there.
  const firstRun = ['welcome', 'setup'].includes(UI.view);
  if (firstRun && S.onboarded) { location.replace('#sets'); return; }
  // Draft works without setup: a draft can be made with an empty collection, by printing everything.
  if (!firstRun && UI.view !== 'draft' && !S.onboarded) { location.replace('#welcome'); return; }
  render();
}

// Actions that change what you own. A locked collection refuses them; decks aren't affected.
const LOCKED_ACTS = new Set(['print-n', 'alt', 'pack-box', 'pack-clear', 'add-list-open', 'add-list', 'w-finish', 'restore',
  'pq-done']);
const lockNote = '<p class="lock-note">Collection is locked, so counts can\'t be changed. Use the lock at the top to unlock it.</p>';
const LOCK_SVG = {
  true: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" fill="currentColor"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
  false: '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 7.5-2" fill="none" stroke="currentColor" stroke-width="2"/></svg>',
};

function render() {
  const locked = !!S.locked, btn = $('#lock-btn');
  document.body.classList.toggle('locked', locked);
  btn.innerHTML = LOCK_SVG[locked];
  btn.title = locked ? 'Collection locked: tap to allow changes' : 'Lock collection against accidental changes';
  btn.setAttribute('aria-label', btn.title);
  btn.setAttribute('aria-pressed', locked);
  $('#menu-publisher').innerHTML = publisherSeg();
  renderPrintMenu();
  backupNote();
  // Pages opened from another one light up its tab: a deck and Import deck under Decks, Add by set and setup under Cards.
  const parent = { deck: 'decks', import: 'decks', find: 'decks', proxies: 'decks', print: 'decks', sets: 'collection', welcome: 'collection', setup: 'collection' }[UI.view] || UI.view;
  for (const a of $$('.tabs a')) {
    const on = a.dataset.tab === parent;
    a.classList.toggle('on', on);
    if (on) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const app = $('#app');
  FIND.scored = null; // the collection or decks may have changed
  const views = { welcome: viewWelcome, setup: viewSetup, collection: viewCollection, sets: viewSets, decks: viewDecks, deck: viewDeck, stats: viewStats, import: viewImport, find: viewFind, proxies: viewProxies, print: viewPrintDecks, draft: viewDraft };
  (views[UI.view] || viewCollection)(app);
  renderModal();
}

// Where to fetch some printings from, in binder order: [{ icon, name, cards: [{ code, number, also }] }]. Like By set
// on a deck's page, a card is under the printing you own (also: your other ones), or as given if you own none.
function bySet(codes) {
  const where = p => ({ icon: setIcon(p.pack.cycle_code), name: p.pack.name, number: p.position ?? '' });
  const found = codes.filter(c => DB.byCode.has(c)).map(code => {
    const c = DB.byCode.get(code), [p, ...more] = deckPrintings({ t: { printings: DB.titles.get(c.key).printings, newest: c } });
    return { code, p, also: more.map(where) };
  }).sort((a, b) => setCmp(setKey(a.p), setKey(b.p)));
  const groups = [];
  for (const { code, p, also } of found) {
    if (groups.at(-1)?.pack !== p.pack) groups.push({ ...where(p), pack: p.pack, cards: [] });
    groups.at(-1).cards.push({ code, number: where(p).number, also });
  }
  const unknown = codes.filter(c => !DB.byCode.has(c));
  if (unknown.length) groups.push({ icon: setIcon(''), name: 'Set not known', cards: unknown.map(code => ({ code, number: '', also: [] })) });
  return groups;
}

// Your copies of some cards, whatever the printing: code -> { free, queued, decks: [{ name, n }] }.
function copiesOf(codes) {
  const locks = computeLocks(), queued = queuedByTitle();
  return new Map(codes.filter(c => DB.byCode.has(c)).map(code => {
    const { key } = DB.byCode.get(code), decks = [];
    let free = titleOwned(key);
    for (const l of locks.get(key) || []) {
      const n = Math.min(free, l.qty); // a built deck can list more copies than you own
      if (n) decks.push({ name: deckName(l.deck), n });
      free -= n;
    }
    return [code, { free, queued: queued.get(key) || 0, decks }];
  }));
}

// The Draft page (static/draft/) is loaded when first opened. It is kept in IndexedDB on its own, apart from the
// collection and its backups.
async function viewDraft(app) {
  // Already open when the app redraws because its data changed: openDraft then decides what needs redrawing.
  // Its id can't be "draft": the browser would scroll to it for links to #draft, with its title under the top bar.
  if (!$('#draft-page')) app.innerHTML = '<div id="draft-page"><p class="loading">Loading…</p></div>';
  const el = $('#draft-page');
  try {
    const { openDraft } = await import('./draft/view.js');
    if (!el.isConnected) return;
    await openDraft(el, { esc, imgUrl, imgLarge, bySet, copiesOf, toast, showText, store, printTools: draftPrintTools,
      printings: () => [...DB.byCode.values()].filter(p => releasedByNsg(p.pack)), ffgSets: FFG_DESIGN_SETS, refreshCards, isEmpty: () => !Object.keys(S.owned).length,
      page: UI.arg, factionName: fname, factionColor: fcolor, searchKey: loose, draftConfig: () => S.draftConfig, saveDraftConfig: v => { if (v) S.draftConfig = v; else delete S.draftConfig; save(); },
      draftChoices: () => S.draftChoices, saveDraftChoices: v => { S.draftChoices = v; save(false); },
      savedDrafts: () => S.savedDrafts || [], saveSavedDrafts: v => { S.savedDrafts = v; save(); flush(); },
      isCollectionStored: () => !dirty && (S.meta.updated ?? null) === base, load: k => idb.get('settings', k),
      swap: (k, ok, v) => idb.swap('settings', k, ok, v), saveStatus: (...a) => saveStatus('draft', ...a) });
  } catch (e) {
    el.innerHTML = `<p class="error">Could not open the draft: ${esc(e.message)}</p><p><button class="primary" data-act="retry">Try again</button></p>`;
  }
}

/* ---------- shared fragments ---------- */

// crossorigin: NetrunnerDB's image server allows it, and the service worker can then cache real responses
// (an opaque no-cors response counts as several MB against the storage quota).
function cardImg(code, title, size) {
  return `<img loading="lazy" crossorigin="anonymous" src="${imgUrl(code, size)}" alt=""><span class="ph">${esc(title)}</span>`;
}

function stepper(act, attrs, n, extra = '') {
  return `<span class="stepper ${extra}"><button data-act="${act}" ${attrs} data-d="-1" aria-label="Fewer">−</button><span class="n">${n}</span><button data-act="${act}" ${attrs} data-d="1" aria-label="More">+</button></span>`;
}

// Alt art counts which of the owned copies are alt art, so it reads "1/3" and can't go above Owned.
// Same size as the Owned stepper; − is off at 0, + stays tappable when full to say why it can't go up.
function altStepper(code) {
  const o = own(code), full = o.custom >= o.n;
  return `<span class="stepper alt"><button data-act="alt" data-code="${code}" data-d="-1" aria-label="Fewer alt art" ${o.custom ? '' : 'disabled'}>−</button><span class="n">${o.custom}${o.n ? `<small>/${o.n}</small>` : ''}</span><button data-act="alt" data-code="${code}" data-d="1" aria-label="More alt art" class="${full ? 'full' : ''}" title="${full ? 'All owned copies are alt art. Add a copy under Owned first.' : 'Mark one more owned copy as alt art'}">+</button></span>`;
}

// What Alt art + says when every owned copy is already alt art.
const altFull = o => o.n ? `All ${plural(o.n, 'owned copy', 'owned copies')} ${o.n === 1 ? 'is' : 'are'} already alt art. Add the card under Owned first, then mark it as alt art.`
  : 'Add the card under Owned first. Alt art marks which of your copies are alt art.';

function toast(msg) {
  const el = $('#toast');
  el.textContent = msg;
  el.hidden = false;
  clearTimeout(toast.t);
  toast.t = setTimeout(() => { el.hidden = true; }, 3000);
}

/* ---------- welcome / onboarding ---------- */

const installHint = () => isIOS && !isStandalone() ? `<p class="install-hint">On iPhone, tap Share → <b>Add to Home Screen</b> and use the app from there:
      Safari deletes the data of sites you haven't opened for 7 days, but not of home-screen apps.</p>` : '';

const tileIcon = path => `<svg viewBox="0 0 24 24" width="28" height="28" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" stroke-linecap="round" aria-hidden="true"><path d="${path}"/></svg>`;

function viewWelcome(app) {
  app.innerHTML = `
  <div class="first-run">
    <img src="icons/icon-192.png" width="64" height="64" alt="">
    <h1>Netrunner Collection</h1>
    <p class="muted">Catalogue your cards, and see which decks you can build with them.</p>
    <ul class="first-list">
      <li>Keep track of the cards you own</li>
      <li>Track your built decks, and see which other decks you can build</li>
      <li>See statistics on your collection</li>
      <li>Print the NSG cards you're missing</li>
      <li>Create draft sets from NSG cards and draft with friends</li>
    </ul>
    <p class="muted first-free">Free, works offline, no account needed.</p>
    ${installHint()}
    <div class="first-pub"><span class="muted">Products to show</span>${publisherSeg()}${PUBLISHER_HINT}</div>
    <div class="tiles">
      <button class="tile main" data-act="w-setup">${tileIcon('M8 7V4h12v13h-3M4 7h13v13H4zM10.5 10.5v6M7.5 13.5h6')}<b>Add your collection</b><span>Tick the products you own</span></button>
      <button class="tile" data-act="w-skip">${tileIcon('M5 12h14M13 6l6 6-6 6')}<b>Skip setup</b><span>Look around, add cards later</span></button>
    </div>
    <p class="muted">Used the app before? <a href="javascript:" data-act="restore">Restore a backup</a></p>
  </div>`;
}

function viewSetup(app) {
  const W = UI.welcome;
  const cycles = groupByCycle(visiblePacks());
  app.innerHTML = `
  <div class="welcome">
    <h1>Let's catalogue your cards</h1>
    <p class="lead">Three quick steps. Nothing here is final: every count can be changed later.</p>
    ${installHint()}
    <p>Which products should this cover? ${publisherSeg()}</p>
    ${PUBLISHER_HINT}

    <section class="step">
      <h2><span class="num">1</span> Products you own</h2>
      <p>For each product, set how many <b>complete</b> copies you have. If you only have part of one, tick <b>Some</b>
        and you'll set its cards one by one after setup.</p>
      <div class="w-cycles">
        ${cycles.map(([cy, packs]) => `
          <div class="w-cycle">
            <h3>${setIcon(cy?.code)}${esc(cy?.name || 'Other')}${cy?.rotated ? ' <span class="tag">rotated</span>' : ''}</h3>
            ${packs.map(p => `
              <div class="w-pack ${W.complete[p.code] ? 'has' : ''} ${W.partial[p.code] ? 'some' : ''}">
                <span class="w-name">${esc(p.name)} <small>${p.cards.length} cards · ${releaseYear(p)}</small></span>
                ${stepper('w-complete', `data-pack="${p.code}"`, W.complete[p.code] || 0)}
                <label class="w-some"><input type="checkbox" data-act="w-partial" data-pack="${p.code}" ${W.partial[p.code] ? 'checked' : ''}> Some</label>
              </div>`).join('')}
          </div>`).join('')}
      </div>
    </section>

    <section class="step">
      <h2><span class="num">2</span> Cards from starter or printed decks <small>(optional)</small></h2>
      <p>Paste deck lists (plain text, e.g. "3x Hedge Fund") or NetrunnerDB deck links, one link per line.
        Their cards are added on top of step 1.</p>
      <textarea id="w-decks" rows="6" placeholder="https://netrunnerdb.com/en/decklist/…&#10;or&#10;3x Hedge Fund&#10;2x Ice Wall">${esc(W.decks)}</textarea>
    </section>

    <section class="step">
      <h2><span class="num">3</span> Fill in the partial products</h2>
      <p id="w-summary">${welcomeSummary()}</p>
      <div class="row">
        <button class="primary" data-act="w-finish">Finish setup</button>
        <button data-act="w-skip">Skip. I'll add cards by hand.</button>
      </div>
    </section>
  </div>`;
}

function welcomeSummary() {
  const W = UI.welcome;
  // Only what finishing adds: each card up to k boxes' worth, so boxes you already own add nothing.
  const adds = ([code, k]) => DB.packByCode.get(code).cards.reduce((s, c) => s + Math.max(0, (c.quantity || 1) * k - own(c.code).n), 0);
  const complete = Object.entries(W.complete).filter(e => e[1] > 0 && adds(e));
  const partial = Object.keys(W.partial).filter(k => W.partial[k]);
  const cards = complete.reduce((a, e) => a + adds(e), 0);
  const lists = W.decks.trim() ? ' Cards from the pasted lists are added too.' : '';
  if (!complete.length && !partial.length) return lists ? lists.trim() : 'Pick at least one product above, or skip.';
  return (`${complete.length ? `${plural(cards, 'card')} from ${plural(complete.length, 'complete product')} will be added.` : ''}${lists}` +
    (partial.length ? ` ${complete.length || lists ? 'After that, the' : 'The'} cards of ${plural(partial.length, 'partial product')} open in the Cards list to set one by one.` : '')).trim();
}

async function finishWelcome() {
  const W = UI.welcome;
  W.decks = $('#w-decks').value;
  for (const [code, k] of Object.entries(W.complete)) {
    if (!k) continue;
    // At least k boxes' worth of each card; copies already added (say from a restored backup) are kept.
    for (const c of DB.packByCode.get(code).cards) setOwn(c.code, Math.max(own(c.code).n, (c.quantity || 1) * k));
    S.packStatus[code] = 'done';
  }
  for (const [code, on] of Object.entries(W.partial)) if (on && S.packStatus[code] !== 'done') S.packStatus[code] = 'partial';
  let added = 0;
  const failed = [];
  for (const chunk of splitDeckInputs(W.decks)) {
    try {
      const d = await parseDeckInput(chunk);
      for (const [code, q] of Object.entries(d.cards)) { setOwn(code, own(code).n + q); added += q; }
    } catch (e) { failed.push(e.message); }
  }
  S.onboarded = true;
  save();
  if (added) toast(`Added ${added} cards from deck lists.`);
  if (failed.length) alert('Some deck links could not be read:\n' + failed.join('\n'));
  // Products ticked as partial: their cards in the Collection list, to set card by card.
  const partial = visiblePacks().filter(p => W.partial[p.code] && S.packStatus[p.code] === 'partial');
  if (partial.length) collectionCards(partial.length === 1 ? `${partial[0].name}: set the cards you have`
    : `${plural(partial.length, 'partial product')} from setup: set the cards you have`, partial.flatMap(p => p.cards.map(c => c.code)));
  else location.hash = '#collection';
}

// Deck links each count as one input. Pasted text is split where another list starts: after a blank line, a line
// that is no card, no count and no heading is that list's name. (Blank lines alone also sit between the sections
// of one list.) Each list's name is then read as a name, not reported as an unrecognised card.
function splitDeckInputs(text) {
  const out = [];
  let buf = [], blank = false;
  const end = () => { if (buf.join('').trim()) out.push(buf.join('\n')); buf = []; };
  for (const line of text.split(/\r?\n/)) {
    if (NRDB_URL.test(line)) { out.push(line.trim()); continue; }
    const s = line.replace(/[●•○◦★☆]/g, '').trim();
    if (blank && s && buf.join('').trim() && !/^\d+\s*[x×]?\s+|\s[x×]\s*\d+$/i.test(s) && !isHeader(s) && !matchTitle(s)) end();
    blank = !s;
    buf.push(line);
  }
  end();
  return out;
}

const PUBLISHER_HINT = '<p class="pub-hint">NSG: Null Signal Games, who make the game now. FFG: Fantasy Flight Games, who made it until 2018.</p>';

function publisherSeg() {
  const cur = S.publisher || 'all';
  return `<span class="seg">${[['all', 'All'], ['nsg', 'NSG only'], ['ffg', 'FFG only']]
    .map(([v, l]) => `<button class="${cur === v ? 'on' : ''}" data-act="publisher" data-v="${v}">${l}</button>`).join('')}</span>`;
}

// A product's release year, escaped: NetrunnerDB's date_release is not checked when the data loads.
const releaseYear = p => esc(String(p.date_release ?? '').slice(0, 4));

function groupByCycle(packs) {
  const m = new Map();
  for (const p of packs) {
    if (!m.has(p.cycle_code)) m.set(p.cycle_code, [p.cycle, []]);
    m.get(p.cycle_code)[1].push(p);
  }
  return [...m.values()];
}

/* ---------- collection ---------- */

// The list has a row per printing: copies are kept per printing (that's where a card is filed). In decks and
// Free stay per card name, since decks count cards by name and don't record which printing went in.
// A card's printings shown in the list: the publisher setting hides the other publisher's, unless you own some.
const listPrintings = t => t.printings.filter(p => pubOk(p.pack) || own(p.code).n);

// Set order follows how cards sit in a binder: product release order, then card number.
// Booster packs number their own cards from 1, so they go after the set's main run.
const setKey = p => [p.pack.cycle?.order ?? 9998, +/booster/i.test(p.pack.name), p.pack.order, p.position];
const setCmp = (x, y) => x[0] - y[0] || x[1] - y[1] || x[2] - y[2] || x[3] - y[3];

function filteredRows(locks) {
  const f = UI.filters, q = norm(f.q);
  const rows = [];
  for (const t of DB.titleList) {
    if (!titleVisible(t)) continue;
    if (f.side && t.side !== f.side) continue;
    if (f.faction && t.faction !== f.faction) continue;
    if (f.type && t.type !== f.type) continue;
    if (f.hideRotated && t.rotated) continue;
    if (UI.only?.keys && !UI.only.keys.has(t.key)) continue;
    if (q && !t.search.includes(q)) continue;
    // Filters about the card as a whole (playsets, decks) keep or drop all its printings.
    const n = titleOwned(t.key), used = lockedQty(locks, t.key);
    if (f.show === 'incomplete' && !(n > 0 && n < t.deckLimit)) continue;
    if (f.show === 'free' && !(n - used > 0)) continue;
    if (f.show === 'used' && !used) continue;
    for (const p of listPrintings(t)) {
      if (f.set && p.pack.cycle_code !== f.set) continue;
      if (UI.only?.codes && !UI.only.codes.has(p.code)) continue;
      const o = own(p.code);
      if (f.show === 'owned' && !o.n) continue;
      if (f.show === 'missing' && o.n) continue;
      if (f.show === 'alt' && !o.custom) continue;
      rows.push({ t, p });
    }
  }
  const ls = listSort(), dir = ls.dir === 'desc' ? -1 : 1;
  // Within a card, newest printing first.
  const byName = (a, b) => a.t.title.localeCompare(b.t.title) || b.p.pack.order - a.p.pack.order;
  if (ls.sort === 'set') {
    const keys = new Map(rows.map(r => [r, setKey(r.p)]));
    rows.sort((a, b) => dir * setCmp(keys.get(a), keys.get(b)));
  } else if (SORT_VALUE[ls.sort]) {
    // Ties (and blank cells) keep A–Z order whichever way the column is sorted.
    const vals = new Map(rows.map(r => [r, SORT_VALUE[ls.sort](r, locks)]));
    const cmp = (x, y) => typeof x === 'string' ? x.localeCompare(y) : x - y;
    rows.sort((a, b) => dir * cmp(vals.get(a), vals.get(b)) || byName(a, b));
  } else {
    // By name (printings of a card stay together); with a search, title matches before card-text matches.
    const hit = r => q ? +r.t.nameKey.includes(q) : 0;
    rows.sort((a, b) => (dir > 0 ? hit(b) - hit(a) : 0) || dir * a.t.title.localeCompare(b.t.title) || b.p.pack.order - a.p.pack.order);
  }
  return rows;
}

// The list's order: a product's cards (UI.only.sort) in their own order, else your saved sort.
const listSort = () => UI.only?.sort ? { sort: UI.only.sort, dir: 'asc' } : UI.filters;
// Sorted by name, a card's printings sit together and share one In decks / Free cell.
const groupedSort = () => !SORT_VALUE[listSort().sort] && listSort().sort !== 'set';

// Collection list columns: [sort key, header].
const SORT_COLS = [['set', 'Set'], ['name', 'Card'], ['type', 'Type'], ['faction', 'Faction'], ['owned', 'Owned'], ['alt', 'Alt art'], ['used', 'In decks'], ['free', 'Free']];
const SORT_NUMERIC = new Set(['owned', 'alt', 'used', 'free']);
const SORT_VALUE = {
  type: r => TYPE_NAMES[r.t.type] || r.t.type,
  faction: r => fname(r.t.faction),
  owned: r => own(r.p.code).n,
  alt: r => own(r.p.code).custom,
  used: (r, locks) => lockedQty(locks, r.t.key),
  free: (r, locks) => Math.max(0, titleOwned(r.t.key) - lockedQty(locks, r.t.key)),
};

function listHead() {
  const f = listSort();
  return `<thead><tr>${SORT_COLS.map(([k, l]) => {
    const on = f.sort === k || (k === 'name' && groupedSort());
    const aria = on ? ` aria-sort="${f.dir === 'desc' ? 'descending' : 'ascending'}"` : '';
    const arrow = on ? (f.dir === 'desc' ? ' ↓' : ' ↑') : '';
    const tip = k === 'set' ? 'Sort by set, in card number order'
      : k === 'alt' ? 'How many of the owned copies are alt art. Sort by alt art' : `Sort by ${l.toLowerCase()}`;
    return `<th${aria}><button class="th-sort ${on ? 'on' : ''}" data-act="sort" data-v="${k}" title="${tip}">${l}${arrow}</button></th>`;
  }).join('')}</tr></thead>`;
}

// One entry per set symbol: a cycle, with all its products (Downfall + Uprising are both Ashes, numbered 1–130).
function setPicker() {
  const f = UI.filters, cur = DB.cycles.get(f.set);
  const sets = groupByCycle(visiblePacks()).filter(([cy]) => cy && !(f.hideRotated && cy.rotated));
  return `<details class="dd" id="set-dd">
    <summary>${cur ? setIcon(cur.code) + esc(cur.name) : 'Any set'}</summary>
    <div class="dd-body">
      <button class="${f.set ? '' : 'on'}" data-act="f-set" data-v="">${setIcon('')}<span class="dd-name">Any set</span></button>
      ${sets.map(([cy, ps]) => `<button class="${f.set === cy.code ? 'on' : ''}" data-act="f-set" data-v="${cy.code}">${setIcon(cy.code)}<span class="dd-name">${esc(cy.name)}${
        ps.length > 1 || ps[0].name !== cy.name ? `<small>${ps.map(p => esc(p.name)).join(' · ')}</small>` : ''}</span></button>`).join('')}
    </div>
  </details>`;
}

function collectionStats(locks) {
  let cards = 0, titles = 0, alt = 0, used = 0;
  for (const o of Object.values(S.owned)) { cards += o.n; alt += o.custom; }
  let total = 0;
  for (const t of DB.titleList) if (titleVisible(t)) { total++; if (titleOwned(t.key)) titles++; }
  for (const ls of locks.values()) for (const l of ls) used += l.qty;
  return `<b>${cards}</b> cards · <b>${titles}</b> of ${total} titles · <b>${alt}</b> alt art · <b>${used}</b> in built decks`;
}

function viewCollection(app) {
  const f = UI.filters;
  const factions = f.side === 'corp' ? CORP_FACTIONS : f.side === 'runner' ? RUNNER_FACTIONS : [...RUNNER_FACTIONS, ...CORP_FACTIONS.filter(x => x !== 'neutral-corp')];
  const types = TYPES.filter(t => !f.side || (f.side === 'corp' ? !['event', 'hardware', 'resource', 'program'].includes(t) : !['agenda', 'asset', 'upgrade', 'operation', 'ice'].includes(t)));
  app.innerHTML = `
  <div class="toolbar">
    <input type="search" id="q" placeholder="Search titles and card text…" value="${esc(f.q)}">
    <span class="seg">
      ${[['', 'All'], ['runner', 'Runner'], ['corp', 'Corp']].map(([v, l]) => `<button class="${f.side === v ? 'on' : ''}" data-act="f-side" data-v="${v}">${l}</button>`).join('')}
    </span>
    <select data-filter="faction"><option value="">Any faction</option>${factions.map(x => `<option value="${x}" ${f.faction === x ? 'selected' : ''}>${fname(x)}</option>`).join('')}</select>
    <select data-filter="type"><option value="">Any type</option>${types.map(x => `<option value="${x}" ${f.type === x ? 'selected' : ''}>${TYPE_NAMES[x]}</option>`).join('')}</select>
    ${setPicker()}
    <select data-filter="show">
      ${[['all', 'All cards'], ['owned', 'Owned'], ['missing', 'Not owned'], ['incomplete', 'Fewer than a playset'], ['alt', 'Has alt art'], ['free', 'Free (not in decks)'], ['used', 'In built decks']]
        .map(([v, l]) => `<option value="${v}" ${f.show === v ? 'selected' : ''}>${l}</option>`).join('')}
    </select>
    <label class="check"><input type="checkbox" data-filter="hideRotated" ${f.hideRotated ? 'checked' : ''}> Hide rotated</label>
  </div>
  ${lockNote}
  ${UI.only ? `<p class="only-note">Showing only: ${esc(UI.only.label)} <button data-act="only-clear">Show all cards</button></p>` : ''}
  <div class="stats-row"><div class="stats" id="stats"></div>
    <span class="add-cards"><span class="muted">Add cards:</span>
      <button data-act="sets-open" title="Add or remove whole boxes of a product">By set</button>
      <button data-act="add-list-open" title="Paste a list or NetrunnerDB deck links">From a list</button></span></div>
  ${UI.only?.codes || f.set ? `<p class="hint">Click a row, then type: <kbd>↑</kbd><kbd>↓</kbd> move · <kbd>0</kbd>–<kbd>9</kbd> count ·
    <kbd>+</kbd>/<kbd>−</kbd> adjust · <kbd>A</kbd>/<kbd>Shift+A</kbd> mark more / fewer copies as alt art</p>` : ''}
  <div id="results"></div>`;
  // Search is focused when the app opens, on desktop only (as autofocus did, once per page load).
  if (!viewCollection.focused) { viewCollection.focused = true; focusIfNoKeyboard($('#q')); }
  renderResults();
}

let resultsObserver = null;

function renderResults() {
  const locks = computeLocks();
  const rows = UI.listRows = filteredRows(locks);
  UI.resultsCount = rows.length;
  $('#stats').innerHTML = `${collectionStats(locks)} <span class="muted">· showing ${rows.length}</span>`;
  // A list, not card images: browsing the collection downloads no images (images show in a card's details).
  const box = $('#results');
  box.innerHTML = `<table class="list">${listHead()}<tbody id="items"></tbody></table>`;
  if (!rows.length) box.innerHTML = '<p class="empty">No cards match these filters.</p>';
  const items = $('#items');
  // span: rows of the same card in a row, when grouped (the first of them carries the shared cells).
  const grouped = groupedSort();
  rows.forEach((r, i) => {
    if (!grouped) r.span = null;
    else if (rows[i - 1]?.t !== r.t) { let k = i; while (rows[k + 1]?.t === r.t) k++; r.span = k - i + 1; }
    else r.span = 0;
  });
  let shown = 0;
  const more = () => {
    // A chunk ends between cards, so a shared cell never spans rows that aren't shown yet.
    let end = Math.min(rows.length, shown + 150);
    while (end < rows.length && rows[end].span === 0) end++;
    const chunk = rows.slice(shown, end);
    shown = end;
    items.insertAdjacentHTML('beforeend', chunk.map(r => printingRow(r.t, r.p, locks, r.span)).join(''));
    if (shown >= rows.length) resultsObserver?.disconnect();
  };
  resultsObserver?.disconnect();
  if (!items) return;
  more();
  const sentinel = document.createElement('div');
  box.append(sentinel);
  resultsObserver = new IntersectionObserver(es => { if (es[0].isIntersecting) more(); }, { rootMargin: '800px' });
  resultsObserver.observe(sentinel);
}

// span: null = not grouped (the card's totals show muted on every row), 0 = a later row of a group (no cells),
// n = first row of a group of n (the cells span them).
function printingRow(t, p, locks, span) {
  const o = own(p.code), n = titleOwned(t.key), used = lockedQty(locks, t.key), free = n ? Math.max(0, n - used) : '';
  const ps = listPrintings(t);
  const others = ps.filter(x => x !== p).map(x => `${x.pack.name} #${x.position}`).join(', ');
  const count = ps.length > 1 ? ` <span class="nprint" title="Also in ${esc(others)}">${ps.length} printings</span>` : '';
  const all = `All ${plural(n, 'copy', 'copies')} of ${esc(t.title)}, every printing`;
  const totals = span === 0 ? ''
    : span > 1 ? `<td class="tot" rowspan="${span}">${used || ''}</td><td class="tot" rowspan="${span}">${free}</td>`
    : span ? `<td>${used || ''}</td><td>${free}</td>`
    : `<td class="muted" title="${all}">${used ? `${used} <small>of ${n}</small>` : ''}</td><td class="muted" title="${all}">${free}</td>`;
  return `<tr data-key="${esc(t.key)}" data-code="${p.code}" data-span="${span ?? ''}" class="${o.n ? '' : 'unowned'} ${UI.lfocus === p.code ? 'focus' : ''}">
    <td class="setno" title="${esc(p.pack.name)} #${p.position}">${setIcon(p.pack.cycle_code)}${p.position}</td>
    <td class="card"><span class="dot" style="--fc:${fcolor(t.faction)}"></span><a href="javascript:" data-act="card" data-key="${esc(t.key)}" data-code="${p.code}">${esc(t.title)}</a><span class="psub"><span class="setno-sm">${setIcon(p.pack.cycle_code)}${p.position}</span>${count}</span></td>
    <td>${TYPE_NAMES[t.type] || t.type}</td><td>${fname(t.faction)}</td>
    <td>${stepper('print-n', `data-code="${p.code}"`, o.n)}</td>
    <td>${altStepper(p.code)}</td>${totals}
  </tr>`;
}

/* ---------- add by set: whole products ---------- */

// This page only adds or removes whole boxes (a box's worth of every card), or clears a product.
// Single cards are changed in the Collection list: a product's name and its "missing" link open it there.
const qty = c => c.quantity || 1;

// Copies toward the next box after the complete ones (have is 0 when there are only complete boxes).
function nextBox(p, boxes = boxesOwned(p)) {
  return p.cards.reduce((a, c) => { a.need += qty(c); a.have += Math.min(qty(c), Math.max(0, own(c.code).n - boxes * qty(c))); return a; }, { have: 0, need: 0 });
}

function viewSets(app) {
  const f = UI.setsFilter;
  const packs = visiblePacks().filter(p => !(UI.setsHideRotated && p.cycle?.rotated) && (!PACK_STATES[f] || packState(p) === f));
  app.innerHTML = `
  <div class="products">
    <a href="#collection" class="back">← Cards</a>
    <h1>Add by set</h1>
    <p class="muted">Add or remove whole boxes of a product. To change single cards, tap a product's name: its cards open in the
      Cards list.</p>
    ${lockNote}
    <div class="toolbar">
      <span class="seg small">${[['all', 'All'], ['none', 'Not owned'], ['some', 'Incomplete'], ['complete', 'Complete']]
        .map(([v, l]) => `<button class="${f === v ? 'on' : ''}" data-act="sets-filter" data-v="${v}">${l}</button>`).join('')}</span>
      <label class="check"><input type="checkbox" data-act="sets-rotated" ${UI.setsHideRotated ? 'checked' : ''}> Hide rotated</label>
    </div>
    ${groupByCycle(packs).map(([cy, ps]) => `<section class="prod-cyc">
      <h3>${setIcon(cy?.code)}${esc(cy?.name || 'Other')} <span class="pub">${PUBLISHERS[ps[0].publisher]}</span></h3>
      ${ps.map(productRow).join('')}</section>`).join('') || '<p class="empty">No products match.</p>'}
  </div>`;
  // #sets/<product>: that product, highlighted.
  const row = UI.arg && $(`.prod-row[data-pack="${CSS.escape(UI.arg)}"]`);
  if (row) { row.classList.add('cur'); row.scrollIntoView({ block: 'center' }); } else window.scrollTo(0, 0);
}

function productRow(p) {
  const boxes = boxesOwned(p), { have, need } = nextBox(p, boxes);
  const state = [boxes && plural(boxes, 'box', 'boxes'), have && `${have}/${need} of ${boxes ? 'another' : 'a box'}`].filter(Boolean).join(' + ') || 'Not owned';
  const missing = have ? ` · <a href="javascript:" data-act="pack-missing" data-v="${p.code}">${need - have} missing</a>` : '';
  return `<div class="prod-row ${PACK_STATES[packState(p)][1]}" data-pack="${p.code}">
    <span class="sdot"></span>
    <span class="prod-name"><a href="javascript:" data-act="pack-cards" data-v="${p.code}" title="Show its cards in the Cards list">${esc(p.name)}</a>
      <small>${plural(p.cards.length, 'card')} · ${releaseYear(p)}</small></span>
    <span class="prod-state">${state}${missing}</span>
    <span class="stepper"><button data-act="pack-box" data-v="${p.code}" data-d="-1" aria-label="Remove a box" title="Remove one box's worth of every card">−</button><span class="n">${boxes}</span><button data-act="pack-box" data-v="${p.code}" data-d="1" aria-label="Add a box" title="Add one box's worth of every card">+</button></span>
    <button class="prod-clear ${boxes || have ? '' : 'idle'}" data-act="pack-clear" data-v="${p.code}" title="Set every card of this product to 0">Clear</button>
  </div>`;
}

// What lowering counts to `next` (code → copies) does beyond the counts: built decks left short, alt art dropped.
function removalWarnings(next) {
  const locks = computeLocks(), drop = new Map(), decks = new Set();
  let alt = 0;
  for (const [code, n] of next) {
    const c = DB.byCode.get(code), o = own(code);
    if (o.n > n) drop.set(c.key, (drop.get(c.key) || 0) + o.n - n);
    if (o.custom > n) alt += o.custom - n;
  }
  for (const [key, d] of drop) if (titleOwned(key) - d < lockedQty(locks, key)) for (const l of locks.get(key)) decks.add(deckName(l.deck));
  return [decks.size && `Built decks will be short of cards: ${[...decks].join(', ')}.`, alt && `${plural(alt, 'alt-art copy', 'alt-art copies')} will be removed too.`].filter(Boolean);
}

// Opens the Collection list on some printings, in card number order.
// The list's own order (sort) leaves your saved sort as it was, for "Show all cards" and later visits.
function collectionCards(label, codes) {
  collectionFrom({ hideRotated: false }, { label, codes: new Set(codes), sort: 'set' });
}

// Typing counts in the Collection list: click a row, then ↑/↓ move, 0–9 set the count, +/− adjust, A / Shift+A mark more / fewer copies as alt art.
function focusRow(tr, scroll = true) {
  for (const x of $$('#items tr.focus')) x.classList.remove('focus');
  UI.lfocus = tr?.dataset.code || null;
  if (!tr) return;
  tr.classList.add('focus');
  if (scroll) tr.scrollIntoView({ block: 'nearest' });
}

function onListKey(e) {
  if (UI.view !== 'collection' || UI.modal || !UI.lfocus || e.target.closest?.('input, textarea, select') || e.ctrlKey || e.metaKey || e.altKey) return;
  const tr = $(`#items tr[data-code="${CSS.escape(UI.lfocus)}"]`);
  if (!tr) return;
  const k = e.key, code = UI.lfocus, o = own(code);
  if (k === 'ArrowDown' || k === 'ArrowUp') {
    const next = k === 'ArrowDown' ? tr.nextElementSibling : tr.previousElementSibling;
    if (next) { e.preventDefault(); focusRow(next); }
    return;
  }
  if (k === 'Escape') return focusRow(null);
  if (!/^([0-9]|[-+=_aA])$/.test(k)) return;
  e.preventDefault();
  if (S.locked) return toast('Collection is locked. Use the lock at the top to change counts.');
  if (/^[0-9]$/.test(k)) setOwn(code, +k);
  else if (k === '+' || k === '=') setOwn(code, o.n + 1);
  else if (k === '-' || k === '_') setOwn(code, o.n - 1);
  else if (k === 'a') { if (o.custom >= o.n) return toast(altFull(o)); setOwn(code, o.n, o.custom + 1); }
  else setOwn(code, o.n, o.custom - 1);
  refresh(DB.byCode.get(code).key);
}

/* ---------- decks ---------- */

function statusText(sum, built) {
  if (built && sum.status !== 'ok') {
    const n = sum.borrow + sum.print + sum.printing;
    return `Built, but ${n} ${n === 1 ? 'card is' : 'cards are'} short: ` +
      [sum.print && `${sum.print} not owned`, sum.printing && `${sum.printing} being printed`,
        sum.borrow && `${sum.borrow} also in ${[...sum.decks.keys()].map(d => esc(deckName(d))).join(', ')}`].filter(Boolean).join(', ') + '.';
  }
  if (built) return `Built: ${plural(sum.have, 'card')} borrowed from your collection.`;
  if (sum.status === 'ok') return 'Ready to build from free cards.';
  const parts = [];
  if (sum.borrow) parts.push(`take ${sum.borrow} from ${[...sum.decks.keys()].map(d => esc(deckName(d))).join(', ')}`);
  if (sum.print) parts.push(`print ${sum.print}`);
  if (sum.printing) parts.push(`wait for ${sum.printing} being printed (mark the print job done with the printer button at the top)`);
  return 'To build: ' + parts.join(' and ') + '.';
}

function deckBadge(sum, built) {
  if (built) return `<span class="pill built">Built</span>${sum.status !== 'ok' ? ' <span class="pill print">Conflict</span>' : ''}`;
  return sum.status === 'ok' ? '<span class="pill ok">Buildable</span>'
    : [sum.borrow && `<span class="pill borrow">${sum.borrow} in other decks</span>`, sum.printing && `<span class="pill printing">${sum.printing} printing</span>`,
      sum.print && `<span class="pill print">${sum.print} to print</span>`].filter(Boolean).join(' ');
}

// Import deck has two tabs, and opens the one used last.
const IMPORT_TABS = [['import', 'Paste a deck'], ['find', 'Find on NetrunnerDB']];
const importHash = () => store.get('importTab', '') === 'find' ? '#find' : '#import';

function importHead(tab) {
  store.set('importTab', tab);
  return `<a href="#decks" class="back">← Decks</a>
    <h1>Import deck</h1>
    <nav class="seg subtabs">${IMPORT_TABS.map(([v, l]) => `<a class="${tab === v ? 'on' : ''}" href="#${v}">${l}</a>`).join('')}</nav>`;
}

function viewDecks(app) {
  if (!S.decks.length) {
    app.innerHTML = `
    <div class="tiles deck-tiles">
      <button class="tile" data-act="import-open"><b>Import deck</b><span>Paste a deck, or find one on NetrunnerDB you can build</span></button>
      <button class="tile" data-act="deck-new"><b>Create from scratch</b><span>Start empty and add cards by name</span></button>
    </div>
    <p class="empty">No decks yet.</p>`;
    return;
  }
  const locks = computeLocks();
  const held = [...locks.values()].flat().reduce((a, l) => a + l.qty, 0);
  const built = S.decks.filter(d => d.built), unbuilt = S.decks.filter(d => !d.built);
  const group = (name, decks, note = '') => decks.length ? `
    <section class="deck-group">
      <h3>${name} <span class="muted">${decks.length}${note}</span></h3>
      <div class="deck-grid">${decks.map(d => deckCard(d, locks)).join('')}</div>
    </section>` : '';
  app.innerHTML = `
  <div class="decks-head">
    <h2>Your decks</h2>
    <div class="decks-add">
      <button class="primary" data-act="import-open">Import deck</button>
      <button class="primary" data-act="deck-new">Create from scratch</button>
    </div>
    <button data-act="print-open" title="Print cards for several decks">Print cards</button>
  </div>
  ${group('Built', built, ` · holding ${plural(held, 'card')}`)}
  ${group('Not built', unbuilt)}`;
}

function viewImport(app) {
  const C = UI.check;
  if (UI.arg === 'result') {
    if (C.result) app.innerHTML = checkedDeck(C.result); else location.replace('#import');
    return;
  }
  app.innerHTML = `
  <div class="import-page">
    ${importHead('import')}
    <p class="muted">Paste a deck list or a NetrunnerDB deck link. You'll see if you can build it before you save it.</p>
    <textarea id="check-in" rows="12" aria-label="Deck list or link" placeholder="https://netrunnerdb.com/en/decklist/…&#10;or&#10;Zahya Sadeghi: Versatile Smuggler&#10;3x Sure Gamble&#10;…">${esc(C.text)}</textarea>
    <div class="row"><button class="primary" data-act="check">Can I build this?</button></div>
    <div id="check-error">${C.error ? `<p class="error">${esc(C.error)}</p>` : ''}</div>
  </div>`;
}

// A deck that isn't saved: a checked one, or one found on NetrunnerDB. unknown: how many lines or cards weren't recognised.
function unsavedDeck(deck, sum, { back, about = '', buttons, cards, unknown, noun }) {
  const id = deckIdentity(deck);
  const onlyUnknown = unknown && sum.status === 'ok';
  const status = onlyUnknown ? 'The other cards are free, but' : statusText(sum, false);
  const warning = unknown ? ` ${plural(unknown, noun)} ${unknown === 1 ? "wasn't" : "weren't"} recognised.` : '';
  return `
  <div class="deck-page import-result">
    ${back}
    <h1>${esc(deckName(deck))}</h1>
    <div class="muted">${id ? `${esc(id.title)} · ` : ''}${plural(sum.size, 'card')} · not saved${about}</div>
    <div class="banner ${onlyUnknown ? 'borrow' : sum.status}">${status}${warning}</div>
    <div class="row">${buttons}</div>
    ${cards}
    ${unknown ? `<details class="unknown"><summary>${plural(unknown, noun)} not recognised</summary><pre>${esc(deck.unknown.join('\n'))}</pre></details>` : ''}
  </div>`;
}

function checkedDeck(deck) {
  const { rows, sum } = planDeck(deck);
  const problems = rows.filter(r => r.print || r.printing || r.borrowN);
  return unsavedDeck(deck, sum, {
    back: '<a href="#import" class="back">← Edit the list</a>',
    buttons: '<button class="primary" data-act="check-save">Save to my decks</button><button data-act="check-close">Close without saving</button>',
    cards: problems.length ? `<h3>Cards that aren't free</h3><table class="list compact"><tbody>${problems.map(r => planRow(r, null)).join('')}</tbody></table>` : '',
    unknown: deck.unknown.length, noun: 'line',
  });
}

function deckCard(d, locks) {
  const { sum } = planDeck(d, locks);
  const id = deckIdentity(d);
  return `<a class="deck-card ${d.built ? 'is-built' : ''}" href="#deck/${d.id}" style="--fc:${id ? fcolor(id.faction) : '#888'}">
    <div class="deck-id">${id ? cardImg(id.newest.code, id.title, 'small') : '<span class="ph">No identity</span>'}</div>
    <div class="deck-info">
      <b>${esc(deckName(d))}</b>
      <span class="muted">${id ? esc(id.title) : ''}</span>
      <span class="muted">${plural(sum.size, 'card')}</span>
      <span>${deckBadge(sum, d.built)}</span>
    </div>
  </a>`;
}

// Where to find a deck's card in your collection: the printings you own, most copies first (newest on a tie), else
// the newest. Decks record cards, not printings; By set groups a card under the first.
function deckPrintings(r) {
  const owned = r.t.printings.filter(p => own(p.code).n)
    .sort((a, b) => own(b.code).n - own(a.code).n || b.pack.order - a.pack.order);
  return owned.length ? owned : [r.t.newest];
}

function setCell(r) {
  const ps = deckPrintings(r);
  return `<td class="setno" title="${esc(ps.map(p => `${p.pack.name} #${p.position}`).join(', '))}">${
    ps.map(p => `<span>${setIcon(p.pack.cycle_code)}${p.position}</span>`).join('')}</td>`;
}

function planRow(r, deck) {
  const t = r.t;
  const status = [];
  const edit = deck && deckEditing(deck);
  if (r.print) status.push(`<span class="st print">print ${r.print}</span>`);
  if (r.printing) status.push(`<span class="st printing">${r.printing} printing</span>`);
  for (const b of r.borrow) status.push(`<span class="st borrow">take ${b.n} of the ${b.has} in <a href="#deck/${b.deck.id}">${esc(deckName(b.deck))}</a></span>`);
  if (!r.print && !r.printing && !r.borrowN) status.push('<span class="st ok">✓</span>');
  return `<tr data-key="${esc(r.key)}">
    <td class="q">${edit ? stepper('deck-q', `data-key="${esc(r.key)}"`, r.qty) : r.qty + '×'}</td>
    ${setCell(r)}
    <td><span class="dot" style="--fc:${fcolor(t.faction)}"></span><a href="javascript:" data-act="card" data-key="${esc(r.key)}">${esc(t.title)}</a></td>
    <td class="muted">owned ${r.owned}</td>
    <td>${status.join(' ')}</td>
  </tr>`;
}

// A deck's cards change only after Edit cards, so a stray tap on a deck page can't change it. Changes are saved as
// they're made, like everything else; the same button, now Stop editing, just ends it (as does leaving the page).
// The collection lock doesn't apply: it guards owned counts only.
const deckEditing = deck => UI.deckEdit === deck.id;

function deckTools(deck) {
  const on = deckEditing(deck);
  return `<div class="deck-editing">
      <button class="${on ? 'primary' : ''}" data-act="deck-edit" aria-pressed="${on}">${on ? 'Stop editing' : 'Edit cards'}</button>
      ${on ? `<div class="add-card">
        <input id="deck-add" placeholder="Add a card by name…" autocomplete="off">
        <div id="deck-add-results" class="ac"></div>
      </div>
      ${deck === UI.newDeck ? '' : '<span class="muted">Changes are saved as you go.</span>'}` : ''}
    </div>`;
}

// What it takes to build the deck, and the buttons for it. A new deck has neither until it's saved.
function deckState(deck, sum = planDeck(deck).sum) {
  if (deck === UI.newDeck) return '<p class="muted">Not saved yet: add a card or a name.</p>';
  return `
    <div class="banner ${deck.built ? (sum.status === 'ok' ? 'built' : 'print') : sum.status}">${statusText(sum, deck.built)}</div>
    <div class="row">
      ${deck.built ? '<button class="primary" data-act="deck-unbuild">Deconstruct (return cards)</button>'
        : sum.print ? `<button class="primary" data-act="proxy-open">Print cards (${sum.print})</button>`
        : sum.printing ? '<button class="primary" disabled title="Waiting for cards being printed">Build it</button>'
        : `<button class="primary" data-act="deck-build">${sum.status === 'ok' ? 'Build it (borrow cards)' : 'Take apart other decks and build…'}</button>`}
      ${!deck.built ? [...sum.decks.entries()].map(([d, n]) => `<button data-act="deck-unbuild" data-id="${d.id}">Deconstruct ${esc(deckName(d))} <span class="muted">(has ${n} you need)</span></button>`).join('') : ''}
      ${sum.print ? `<button data-act="show-print">Print list (${sum.print})</button>` : ''}
      ${!deck.built && sum.print ? '' : '<button data-act="proxy-open">Print cards</button>'}
      <button data-act="copy-deck">Deck list</button>
      <button class="danger" data-act="deck-delete">Delete</button>
    </div>`;
}

function viewDeck(app) {
  const deck = currentDeck();
  if (!deck) { app.innerHTML = '<p class="empty">Deck not found. <a href="#decks">Back to decks</a></p>'; return; }
  const { rows, sum } = planDeck(deck);
  const id = deckIdentity(deck);
  const side = deckSide(deck);
  app.innerHTML = `
  <div class="deck-page${deckEditing(deck) ? ' editing' : ''}">
    <a href="#decks" class="back">← Decks</a>
    <div class="deck-head">
      <div class="deck-id big">${id ? cardImg(id.newest.code, id.title) : '<span class="ph">No identity</span>'}</div>
      <div class="deck-meta">
        <input class="deck-name" data-deck-field="name" value="${esc(deck.name)}" placeholder="Deck name">
        <div class="muted">${side ? side[0].toUpperCase() + side.slice(1) : 'No cards yet'} · ${plural(sum.size, 'card')}
          ${deck.source ? ` · <a href="${esc(deck.source)}" target="_blank" rel="noopener">source</a>` : ''}</div>
        <div id="deck-state">${deckState(deck, sum)}</div>
        <textarea class="notes" data-deck-field="notes" rows="2" placeholder="Notes (e.g. which sleeves, which alt arts)">${esc(deck.notes || '')}</textarea>
      </div>
    </div>
    <div class="deck-tools">
      ${deckTools(deck)}
      <span class="seg small" title="By set: in binder order, to gather the cards">${[['type', 'By type'], ['set', 'By set']]
        .map(([v, l]) => `<button class="${UI.deckGroup === v ? 'on' : ''}" data-act="deck-group" data-v="${v}">${l}</button>`).join('')}</span>
    </div>
    ${cardTables(rows, deck)}
  </div>`;
}

// The cards of a deck, in groups. deck: the one on its page, or null if its cards can't be edited.
const cardTables = (rows, deck) => deckGroups(rows).map(g => `<h3>${g.head} <span class="muted">${g.rows.reduce((a, r) => a + r.qty, 0)}</span></h3>
  <table class="list compact"><tbody>${g.rows.map(r => planRow(r, deck)).join('')}</tbody></table>`).join('');

// A deck's cards by type (as deck lists are written), or by the product of the printing you own, in binder order.
function deckGroups(rows) {
  if (UI.deckGroup !== 'set') return TYPES.map(type => ({ head: TYPE_NAMES[type], rows: rows.filter(r => r.t.type === type) }))
    .filter(g => g.rows.length);
  const keyed = rows.map(r => { const p = deckPrintings(r)[0]; return { r, p, k: setKey(p) }; })
    .sort((a, b) => setCmp(a.k, b.k) || a.r.t.title.localeCompare(b.r.t.title));
  const groups = [];
  for (const x of keyed) {
    const last = groups[groups.length - 1];
    if (last?.pack === x.p.pack) last.rows.push(x.r);
    else groups.push({ pack: x.p.pack, head: setIcon(x.p.pack.cycle_code) + esc(x.p.pack.name), rows: [x.r] });
  }
  return groups;
}

/* ---------- proxy sheet (PDF) ---------- */

// A PDF laid out like NetrunnerDB's print-and-play (netrunnerdb.com/js/pnp.js): cards 63.5 × 88.9 mm, three by three
// on A4 or Letter, with NetrunnerDB's 750 × 1050 px (300 dpi) images. Only Null Signal Games cards may be printed,
// so a card only ever published by Fantasy Flight Games is shown greyed out and never goes into the PDF.
// missing: cards you don't own · notfree: also those held by other built decks · all: the whole deck.
const PROXY_MODES = [['missing', 'Not owned'], ['notfree', 'Not free'], ['all', 'Whole deck']];
const PDF_OPTS = {
  format: ['Paper', [['a4', 'A4'], ['letter', 'Letter']]],
  cuts: ['Cut marks', [['none', 'None'], ['lines', 'Lines'], ['marks', 'Marks']]],
  bleed: ['Bleed', [['0', 'None'], ['3', 'Narrow'], ['6', 'Wide']]],
};
// Letter where it's the usual paper size, A4 everywhere else.
const LETTER_REGIONS = new Set(['US', 'CA', 'MX', 'PH', 'CL', 'CO', 'VE', 'PR', 'GT', 'CR', 'PA', 'DO', 'SV']);
const XLARGE = 'https://card-images.netrunnerdb.com/v2/xlarge/';
// Faces printed after a card's front, as on NetrunnerDB (multi_side_cards in pnp.js): Hoshiko, Earth Station, Dewi
// and Nebula have a back; Méliès U prints three fronts and three backs. Keyed by printing code.
const EXTRA_FACES = { 26066: ['-0'], 26120: ['-0'], 35023: ['-0'], 35057: ['-0'], 36036: ['', '', '-0', '-1', '-2'] };
// The PDF being made or last made: { key, items, ids, opts, file, got: Map(id → image), state, … }.
// key: the deck's id for one deck's sheet, MULTI for the sheet of several decks, '*draft/' and its id for a draft set.
const PDF = { job: null, url: '' };
const MULTI = '*decks';
// The proxy sheet on screen, if any: its PDF job key.
const pdfKey = () => UI.view === 'proxies' ? UI.arg : UI.view === 'print' ? MULTI : UI.view === 'draft' ? UI.draftPrint?.key : null;

function proxyList(deck, mode) {
  const { rows } = planDeck(deck);
  return sortForPrint(rows.map(r => ({ t: r.t, n: mode === 'all' ? r.qty : mode === 'notfree' ? r.print + r.borrowN : r.print }))
    .filter(x => x.n > 0));
}
// By type and then name.
const sortForPrint = list => list.sort((a, b) => TYPES.indexOf(a.t.type) - TYPES.indexOf(b.t.type) || a.t.title.localeCompare(b.t.title));

// The printings of a card that can go into a PDF, newest first: Null Signal's own, or else those NISEI released with FFG's
// design. None if only Fantasy Flight Games published it.
function printablePrintings(t) {
  const released = t.printings.filter(p => releasedByNsg(p.pack)).reverse(), nsg = released.filter(p => p.pack.publisher === 'nsg');
  return nsg.length ? nsg : released;
}
const printable = t => printablePrintings(t).length > 0;

// The images that go into the PDF, in order: the copies of a card's front, then those of its other faces.
// id is the image's name on NetrunnerDB's image server (newest printing's code, plus -0, -1… for other faces);
// codes are the printings whose image can stand in for it, best first.
function proxyImages(list) {
  const out = [];
  for (const x of list) {
    const codes = printablePrintings(x.t).map(p => p.code);
    if (!codes.length) continue;
    // main: the image that stands for the card itself, once per copy (Méliès U prints three fronts per copy).
    ['', ...(EXTRA_FACES[codes[0]] || [])].forEach((face, f) => {
      for (let i = 0; i < x.n; i++) out.push({ t: x.t, id: codes[0] + face, codes, face, main: !f });
    });
  }
  return out;
}

function pdfOpts() {
  const o = store.get('proxyPdf', {}) || {};
  const pick = (k, d) => PDF_OPTS[k][1].some(([v]) => v === o[k]) ? o[k] : d;
  let region = '';
  try { region = new Intl.Locale(navigator.language).maximize().region; } catch { /* unknown locale: A4 */ }
  return { format: pick('format', LETTER_REGIONS.has(region) ? 'letter' : 'a4'), cuts: pick('cuts', 'lines'), bleed: pick('bleed', '0') };
}

const proxyMode = deck => PROXY_MODES.some(([v]) => v === UI.proxyMode) ? UI.proxyMode : (s => s.print || s.printing ? 'missing' : 'all')(planDeck(deck).sum);
const pdfBusy = job => job && (job.state === 'loading' || job.state === 'building');
const faceName = x => x.t.title + (x.id.includes('-') ? ' (back)' : '');

function pdfButton(key, n, pages) {
  const job = PDF.job;
  if (job?.key === key && job.state === 'loading') return `Loading images ${job.got.size}/${job.ids.length}`;
  if (job?.key === key && job.state === 'building') return 'Making the PDF…';
  return `Download PDF <span class="n">${plural(n, 'card')}${pages ? ', ' + plural(pages, 'page') : ''}</span>`;
}

function pdfStatus(key) {
  const job = PDF.job;
  if (!job || job.key !== key) return '';
  const names = ids => [...new Set(job.items.filter(x => ids.includes(x.id)).map(faceName))].map(esc).join(', ');
  if (job.state === 'missing') {
    return `<div class="banner print"><b>${plural(job.missing.length, 'card image')} could not be loaded</b>: ${names(job.missing)}.
      ${navigator.onLine === false ? 'You are offline, and these aren\'t saved on this device yet.' : 'NetrunnerDB\'s image server may be unreachable.'}
      <div class="row"><button class="primary" data-act="pdf-retry">Try again</button>
        <button data-act="pdf-without">Make the PDF without them</button><button data-act="pdf-cancel">Cancel</button></div></div>`;
  }
  if (job.state === 'error') return `<div class="banner print">Could not make the PDF: ${esc(job.error)}</div>`;
  if (job.state === 'done') {
    const left = job.skipped.length ? `<br><span class="error">Left out, no image: ${names(job.skipped)}.</span>` : '';
    const low = job.low.length ? `<br><span class="muted">Less sharp, as NetrunnerDB only has a small image of their printing
      (System Core 2019 or System Update 2021): ${names(job.low)}.</span>` : '';
    return `<p class="pdf-done">Saved <b>${esc(job.file)}</b> (${plural(job.pages, 'page')}, ${(job.size / 1048576).toFixed(1)} MB).
      <a href="${PDF.url}" target="_blank" rel="noopener">Open it in a new tab</a>
      <br>${job.queued ? 'Added to the print queue' : 'Already in the print queue'}: once printed, mark it done with the printer button at the top.${left}${low}</p>`;
  }
  return '';
}

// The buttons for paper, cut marks and bleed.
function pdfOptButtons(dis) {
  const o = pdfOpts();
  return Object.entries(PDF_OPTS).map(([k, [name, values]]) => `<span class="pdf-opt"><span class="muted">${name}</span><span class="seg small">${values.map(([v, l]) =>
    `<button class="${o[k] === v ? 'on' : ''}" data-act="pdf-opt" data-k="${k}" data-v="${v}" ${dis}>${l}</button>`).join('')}</span></span>`).join('');
}

// For a draft set's print list: the HTML of the PDF's options, button and status, the options chosen as text, whether a PDF is being
// made and how far it is, and whether it got stuck. list: [{ code, n }].
function draftPrintTools({ id, title, list }) {
  const key = '*draft/' + id, known = list.filter(x => DB.byCode.has(x.code));
  const images = proxyImages(sortForPrint(known.map(x => ({ t: DB.titles.get(DB.byCode.get(x.code).key), n: x.n }))));
  const job = PDF.job?.key === key ? PDF.job : null, busy = !!pdfBusy(job), label = pdfButton(key, images.length, Math.ceil(images.length / 9));
  const chosen = Object.entries(pdfOpts()).map(([k, v]) => {
    const [name, values] = PDF_OPTS[k], value = values.find(([x]) => x === v)[1];
    return k === 'bleed' ? `${value === 'None' ? 'No' : value} bleed` : value === 'None' ? `No ${name.toLowerCase()}` : value;
  }).join(' · ');
  UI.draftPrint = { key, title, images };
  return { busy, chosen, progress: label, stuck: ['missing', 'error'].includes(job?.state), options: pdfOptButtons(busy ? 'disabled' : ''),
    button: `<button class="primary" id="pdf-btn" data-act="draft-pdf" ${images.length && !busy ? '' : 'disabled'}>${label}</button>`,
    status: `<div id="pdf-status">${pdfStatus(key)}</div>` };
}

function viewProxies(app) {
  const deck = S.decks.find(d => d.id === UI.arg);
  if (!deck) { app.innerHTML = '<p class="empty">Deck not found. <a href="#decks">Back to decks</a></p>'; return; }
  const mode = proxyMode(deck), list = proxyList(deck, mode);
  const ffg = list.filter(x => !printable(x.t)), ffgCopies = ffg.reduce((a, x) => a + x.n, 0);
  const images = proxyImages(list), n = list.reduce((a, x) => a + (printable(x.t) ? x.n : 0), 0);
  const pages = Math.ceil(images.length / 9);
  const busy = pdfBusy(PDF.job) && PDF.job.key === deck.id, dis = busy ? 'disabled' : '';
  const faces = images.length - n;
  // The PDF's cards in its order, a heading where each page starts; then, greyed out, the ones that can't be printed.
  const preview = images.map((x, i) => (i && i % 9 === 0 ? `<div class="proxy-break">Page ${i / 9 + 1}</div>` : '') +
      `<div class="proxy">${cardImg(x.id, faceName(x), 'large')}</div>`).join('') +
    ffg.flatMap(x => Array(x.n).fill(`<div class="proxy ffg" title="Not in the PDF: only published by Fantasy Flight Games">
      ${cardImg(x.t.newest.code, x.t.title, 'large')}<span class="ffg-tag">Not printed</span></div>`)).join('');
  app.innerHTML = `
  <div class="proxy-page">
    <div class="proxy-tools">
      <a href="#deck/${deck.id}" class="back">← ${esc(deckName(deck))}</a>
      <h1>Print cards</h1>
      <p class="muted">A PDF of card images at real size (63.5 × 88.9 mm), nine to a page, like NetrunnerDB's print-and-play.
        Print it at 100% ("Actual size", not "Fit to page"), then cut along the marks. Only Null Signal Games cards are printed.</p>
      <p class="muted">${QUEUE_NOTE}</p>
      <div class="row"><span class="seg">${PROXY_MODES.map(([v, l]) => `<button class="${mode === v ? 'on' : ''}" data-act="proxy-mode" data-v="${v}" ${dis}>${l}</button>`).join('')}</span></div>
      <div class="pdf-opts">${pdfOptButtons(dis)}</div>
      <p class="muted small">Bleed leaves a gap between cards (narrow 3 mm, wide 6 mm); the cards shrink a little to make room.</p>
      <div class="row">
        <button class="primary" id="pdf-btn" data-act="proxy-pdf" ${n && !busy ? '' : 'disabled'}>${pdfButton(deck.id, n, pages)}</button>
      </div>
      ${faces > 0 ? `<p class="muted small">Includes ${plural(faces, 'extra face')} of double-faced cards: ${plural(images.length, 'image')} in all.</p>` : ''}
      <div id="pdf-status">${pdfStatus(deck.id)}</div>
    </div>
    ${ffg.length ? `<div class="banner print ffg-note"><b>${plural(ffg.length, 'card')} can't be printed</b>${ffgCopies > ffg.length ? ` (${ffgCopies} copies)` : ''}: ${ffg.length === 1 ? 'it was' : 'they were'}
      only published by Fantasy Flight Games, and only Null Signal Games cards may be printed. Not in the PDF:
      ${ffg.map(x => `${x.n}× ${esc(x.t.title)}`).join(', ')}.</div>` : ''}
    ${list.length ? `<div class="proxy-sheet">${preview}</div>`
      : `<p class="empty">${mode === 'all' ? 'This deck has no cards yet.' : planDeck(deck).sum.printing
        ? 'Nothing left to print: the rest is in the print queue.' : 'Nothing to print: you have every card for this deck.'}</p>`}
  </div>`;
}

const QUEUE_NOTE = `Each PDF you download goes into the print queue (the printer button at the top). Once it's printed, mark it
  done there to add its cards to your collection. Cards already in the queue aren't printed again, except with Whole deck.`;

const safeFileName = s => String(s ?? '').replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80);
const savePrintOpts = () => store.set('printDecks', { mode: UI.print.mode, split: UI.print.split });

// The sheet for several decks: each deck picked (in the order of Your decks) with its cards for the mode, as on its
// own proxy sheet, one deck after another. With split, each deck starts a new page.
function printSheet() {
  const P = UI.print;
  const mode = PROXY_MODES.some(([v]) => v === P.mode) ? P.mode : 'missing';
  const decks = S.decks.filter(d => P.ids.has(d.id));
  const parts = decks.map(deck => {
    const list = proxyList(deck, mode);
    const images = proxyImages(list).map((x, i) => i || !P.split ? x : { ...x, newPage: true });
    return { deck, list, images, ffg: list.filter(x => !printable(x.t)), n: list.reduce((a, x) => a + (printable(x.t) ? x.n : 0), 0) };
  });
  const images = parts.flatMap(p => p.images);
  const slots = proxySlots(images);
  return { mode, decks, parts, images, slots, n: parts.reduce((a, p) => a + p.n, 0),
    pages: slots.length ? Math.floor(slots[slots.length - 1].k / 9) + 1 : 0 };
}

function viewPrintDecks(app) {
  const P = UI.print, { mode, decks, parts, images, slots, n, pages } = printSheet();
  const busy = pdfBusy(PDF.job) && PDF.job.key === MULTI, dis = busy ? 'disabled' : '';
  const faces = images.length - n;
  const ffg = parts.flatMap(p => p.ffg.map(x => ({ ...x, deck: p.deck })));
  // Copies per deck in the current mode, for the picker.
  const count = d => proxyList(d, mode).reduce((a, x) => a + x.n, 0);
  const picker = S.decks.map(d => {
    const id = deckIdentity(d), c = count(d);
    return `<label class="print-pick ${P.ids.has(d.id) ? 'on' : ''}">
      <input type="checkbox" data-act="print-deck" data-id="${esc(d.id)}" ${P.ids.has(d.id) ? 'checked' : ''} ${dis}>
      <span class="dot" style="--fc:${id ? fcolor(id.faction) : '#888'}"></span>
      <span class="pp-name"><b>${esc(deckName(d))}</b> <span class="muted">${id ? esc(id.title) : 'No identity'}${d.built ? ' · built' : ''}</span></span>
      <span class="pp-n ${c ? '' : 'muted'}">${c ? plural(c, 'card') : 'nothing'}</span>
    </label>`;
  }).join('');
  // As on one deck's sheet, plus a heading where each deck starts.
  let s = 0;
  const preview = parts.map(p => {
    if (!p.images.length && !p.ffg.length) return '';
    let html = '';
    p.images.forEach((x, i) => {
      const { k } = slots[s++];
      if (k && k % 9 === 0) html += `<div class="proxy-break">Page ${Math.floor(k / 9) + 1}</div>`;
      if (!i) html += `<div class="proxy-deck">${esc(deckName(p.deck))} <span class="muted">${plural(p.n, 'card')}</span></div>`;
      html += `<div class="proxy">${cardImg(x.id, faceName(x), 'large')}</div>`;
    });
    if (!p.images.length) html += `<div class="proxy-deck">${esc(deckName(p.deck))}</div>`;
    return html + p.ffg.flatMap(x => Array(x.n).fill(`<div class="proxy ffg" title="Not in the PDF: only published by Fantasy Flight Games">
      ${cardImg(x.t.newest.code, x.t.title, 'large')}<span class="ffg-tag">Not printed</span></div>`)).join('');
  }).join('');
  const empty = !S.decks.length ? 'No decks yet.' : !decks.length ? 'Pick the decks to print above.'
    : mode === 'all' ? 'The decks picked have no cards yet.' : decks.some(d => planDeck(d).sum.printing)
    ? 'Nothing left to print: the rest is in the print queue.' : 'Nothing to print: you have every card for the decks picked.';
  app.innerHTML = `
  <div class="proxy-page">
    <div class="proxy-tools">
      <a href="#decks" class="back">← Decks</a>
      <h1>Print cards for several decks</h1>
      <p class="muted">One PDF with the cards of every deck you pick, deck after deck, laid out like a single deck's Print cards.
        Each deck counts its cards on its own, as on its own page: two decks short of the same card both print it.
        Print it at 100% ("Actual size", not "Fit to page"), then cut along the marks. Only Null Signal Games cards are printed.</p>
      <p class="muted">${QUEUE_NOTE}</p>
      <div class="row"><span class="seg">${PROXY_MODES.map(([v, l]) => `<button class="${mode === v ? 'on' : ''}" data-act="print-mode" data-v="${v}" ${dis}>${l}</button>`).join('')}</span></div>
      <div class="print-picker">
        <div class="pp-head"><span class="muted">${decks.length ? `${decks.length} of ${plural(S.decks.length, 'deck')} picked` : 'Decks to print'}</span>
          <button class="small" data-act="print-all" data-v="all" ${dis}>All</button><button class="small" data-act="print-all" data-v="none" ${dis}>None</button></div>
        ${picker || '<p class="empty">No decks yet.</p>'}
      </div>
      <div class="pdf-opts">${pdfOptButtons(dis)}
        <span class="pdf-opt"><span class="muted">Each deck</span><span class="seg small">${[['0', 'Runs on'], ['1', 'New page']].map(([v, l]) =>
          `<button class="${P.split === (v === '1') ? 'on' : ''}" data-act="print-split" data-v="${v}" ${dis}>${l}</button>`).join('')}</span></span></div>
      <p class="muted small">Bleed leaves a gap between cards (narrow 3 mm, wide 6 mm); the cards shrink a little to make room.
        New page starts each deck on a fresh page, so the decks are easy to keep apart, at the cost of some empty spots.</p>
      <div class="row">
        <button class="primary" id="pdf-btn" data-act="print-pdf" ${n && !busy ? '' : 'disabled'}>${pdfButton(MULTI, n, pages)}</button>
      </div>
      ${faces > 0 ? `<p class="muted small">Includes ${plural(faces, 'extra face')} of double-faced cards: ${plural(images.length, 'image')} in all.</p>` : ''}
      <div id="pdf-status">${pdfStatus(MULTI)}</div>
    </div>
    ${ffg.length ? `<div class="banner print ffg-note"><b>${plural(ffg.length, 'card')} can't be printed</b>: only published by
      Fantasy Flight Games, and only Null Signal Games cards may be printed. Not in the PDF:
      ${ffg.map(x => `${x.n}× ${esc(x.t.title)} <span class="muted">(${esc(deckName(x.deck))})</span>`).join(', ')}.</div>` : ''}
    ${preview ? `<div class="proxy-sheet">${preview}</div>` : `<p class="empty">${empty}</p>`}
  </div>`;
}

// Shows progress in the button (and a draft's button for the print list) without redrawing the page (and the preview images with it).
function pdfProgress(job) {
  if (PDF.job === job && pdfKey() === job.key) for (const el of $$('#pdf-btn, .pdf-progress')) el.textContent = pdfButton(job.key);
}

let jspdfLoad = null;
// jsPDF (MIT licence, static/vendor/) loads the first time a PDF is made. The service worker precaches it for offline use.
function loadJsPdf() {
  return jspdfLoad ||= new Promise((resolve, reject) => {
    const s = document.createElement('script');
    s.src = 'vendor/jspdf.umd.min.js';
    s.onload = () => window.jspdf?.jsPDF ? resolve(window.jspdf) : reject(new Error('the PDF library did not load.'));
    s.onerror = () => { jspdfLoad = null; s.remove(); reject(new Error(offlineMsg('the PDF library could not be loaded.'))); };
    document.head.append(s);
  });
}

// A card image as JPEG bytes: NetrunnerDB's 750 × 1050 px (300 dpi) one, of the newest printing that has it.
// System Core 2019 and System Update 2021 printings only have 300 × 420 ones (NetrunnerDB has no larger), so a card
// printed only there comes out less sharp (low: true). Throws when offline or the image server can't be reached.
async function loadProxyImage(x) {
  for (const code of x.codes) {
    const r = await fetch(XLARGE + code + x.face + '.webp');
    if (r.ok) return { data: await toJpeg(await r.blob()) };
    if (r.status !== 403 && r.status !== 404) throw new Error('HTTP ' + r.status);
  }
  const r = await fetch(imgUrl(x.codes[0] + x.face, 'large'));
  if (!r.ok) throw new Error('HTTP ' + r.status);
  return { data: await toJpeg(await r.blob()), low: true };
}

// NetrunnerDB's large images are WebP, which jsPDF embeds as uncompressed pixels, so they're re-encoded as JPEG,
// which goes into the PDF as it is: about ten times smaller.
async function toJpeg(blob) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  c.width = bmp.width; c.height = bmp.height;
  const g = c.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, c.width, c.height);
  g.drawImage(bmp, 0, 0);
  bmp.close?.();
  const jpeg = await new Promise((res, rej) => c.toBlob(b => b ? res(b) : rej(new Error('encode')), 'image/jpeg', 0.92));
  return new Uint8Array(await jpeg.arrayBuffer());
}

// key and title: see PDF. An item with newPage starts a new page, unless it already is at the top of one.
// decks: the ids of the decks the cards are for, kept with the print job.
function startPdf(key, items, title, file, decks) {
  if (!items.length) return;
  PDF.job = { key, name: title, items, ids: [...new Set(items.map(x => x.id))], opts: pdfOpts(),
    file, decks, got: new Map(), skipped: [] };
  loadJsPdf().catch(() => {}); // loads alongside the images; an error shows when the PDF is made
  return loadImages(PDF.job);
}

// Up to six at a time. They go through the service worker, which keeps them like other card images.
async function loadImages(job) {
  job.state = 'loading';
  render();
  const todo = job.ids.filter(id => !job.got.has(id));
  let i = 0;
  const worker = async () => {
    while (i < todo.length && PDF.job === job) {
      const id = todo[i++];
      try { job.got.set(id, await loadProxyImage(job.items.find(x => x.id === id))); } catch { /* listed as missing below */ }
      pdfProgress(job);
    }
  };
  await Promise.all(Array.from({ length: 6 }, worker));
  if (PDF.job !== job) return;
  job.missing = job.ids.filter(id => !job.got.has(id));
  if (job.missing.length) { job.state = 'missing'; render(); return; }
  await buildPdf(job);
}

// The items that go into the PDF: those whose image loaded. When an item that starts a new page is left out (its image
// couldn't be loaded), the next one left in starts it instead, so a deck still begins on a fresh page.
function placedItems(job) {
  const out = [];
  let newPage = false;
  for (const x of job.items) {
    newPage ||= !!x.newPage;
    if (!job.got.has(x.id)) continue;
    out.push(newPage && !x.newPage ? { ...x, newPage } : x);
    newPage = false;
  }
  return out;
}

// Each image with its place k in the PDF: page floor(k / 9), spot k % 9. An item marked newPage skips to the next page.
function proxySlots(items) {
  let k = 0;
  return items.map(x => {
    if (x.newPage && k % 9) k += 9 - k % 9;
    return { x, k: k++ };
  });
}

// Card size and place on the page, as NetrunnerDB lays them out: at least 6.35 mm from the paper's edge, bleed (a gap
// between cards) shrinks the cards evenly, and the grid is centred. Unlike NetrunnerDB, cards never grow past
// real size (its narrow bleed on A4 makes them 0.4% larger).
function proxyLayout(pw, ph, b) {
  const M = 6.35;
  let s = Math.min(1, (pw - 2 * M - 2 * b) / 3 / 63.5, (ph - 2 * M - 2 * b) / 3 / 88.9);
  if (s > 0.9999) s = 1;
  const w = 63.5 * s, h = 88.9 * s;
  return { w, h, b, left: (pw - 3 * w - 2 * b) / 2, top: (ph - 3 * h - 2 * b) / 2 };
}

// Lines: across the whole page, through the middle of the gaps. Marks: in the margins only, in line with every
// card edge, 2 mm clear of the cards.
function drawCuts(doc, L, pw, ph, kind) {
  const { w, h, b, left, top } = L;
  if (kind === 'lines') {
    for (let i = 0; i < 4; i++) {
      const y = top + i * (h + b) - b / 2, x = left + i * (w + b) - b / 2;
      doc.line(0, y, pw, y);
      doc.line(x, 0, x, ph);
    }
  } else if (kind === 'marks') {
    const pad = 2, right = left + 3 * w + 2 * b, bottom = top + 3 * h + 2 * b;
    const edges = (o, size) => [...new Set([0, 1, 2].flatMap(i => [o + i * (size + b), o + i * (size + b) + size]).map(v => +v.toFixed(4)))];
    for (const x of edges(left, w)) { doc.line(x, 0, x, top - pad); doc.line(x, bottom + pad, x, ph); }
    for (const y of edges(top, h)) { doc.line(0, y, left - pad, y); doc.line(right + pad, y, pw, y); }
  }
}

async function buildPdf(job, skip = []) {
  job.state = 'building';
  job.skipped = skip;
  render();
  try {
    const { jsPDF } = await loadJsPdf();
    if (PDF.job !== job) return;
    const { format, cuts, bleed } = job.opts;
    const doc = new jsPDF({ unit: 'mm', format, compress: true });
    doc.setProperties({ title: `${job.name || 'Deck'}: cards to print`, creator: 'Netrunner Collection' });
    const pw = doc.internal.pageSize.getWidth(), ph = doc.internal.pageSize.getHeight();
    const L = proxyLayout(pw, ph, +bleed);
    proxySlots(placedItems(job)).forEach(({ x, k }, i) => {
      if (i && k % 9 === 0) doc.addPage(format);
      const col = k % 3, row = Math.floor(k % 9 / 3);
      // The alias makes the copies of a card share one embedded image.
      doc.addImage(job.got.get(x.id).data, 'JPEG', L.left + col * (L.w + L.b), L.top + row * (L.h + L.b), L.w, L.h, 'c' + x.id, 'NONE');
    });
    job.pages = doc.getNumberOfPages();
    for (let p = 1; p <= job.pages; p++) { doc.setPage(p); drawCuts(doc, L, pw, ph, cuts); }
    const blob = doc.output('blob');
    if (PDF.job !== job) return;
    if (PDF.url) URL.revokeObjectURL(PDF.url);
    PDF.url = URL.createObjectURL(blob);
    job.size = blob.size;
    job.low = job.ids.filter(id => job.got.get(id)?.low);
    job.placed = new Set(job.got.keys());
    job.got.clear(); // in the PDF now
    job.queued = queueJob(job);
    const a = document.createElement('a');
    a.href = PDF.url;
    a.download = job.file;
    document.body.append(a);
    a.click();
    a.remove();
    job.state = 'done';
  } catch (e) {
    job.state = 'error';
    job.error = e.message || String(e);
  }
  if (PDF.job === job) render();
}

function addCardResults(q, deck) {
  const side = deckSide(deck);
  const k = norm(q);
  if (!k) return '';
  const hits = DB.titleList.filter(t => t.nameKey.includes(k) && (!side || t.side === side) && titleVisible(t))
    .sort((a, b) => b.nameKey.startsWith(k) - a.nameKey.startsWith(k)).slice(0, 10);
  return hits.map((t, i) => `<button class="${i ? '' : 'on'}" data-act="deck-add" data-key="${esc(t.key)}">
    <span class="dot" style="--fc:${fcolor(t.faction)}"></span>${esc(t.title)} <span class="muted">${TYPE_NAMES[t.type]} · owned ${titleOwned(t.key)}</span></button>`).join('');
}

// Moves the highlight in the results, around the end too. Enter adds the highlighted card.
function moveAddCard(d) {
  const all = $$('#deck-add-results button');
  if (!all.length) return;
  const at = all.findIndex(b => b.classList.contains('on')), next = all[(at + d + all.length) % all.length];
  all[at].classList.remove('on');
  next.classList.add('on');
  next.scrollIntoView({ block: 'nearest' });
}

/* ---------- statistics ---------- */

// Percent for display. Rounds down, so nothing short of complete ever reads 100%.
const pct = (a, b) => !b ? 0 : a >= b ? 100 : Math.floor(100 * a / b);
// Order of the By faction chart: Runner factions, then Corp, then the two neutrals.
const STATS_FACTIONS = ['anarch', 'criminal', 'shaper', 'adam', 'apex', 'sunny-lebeau',
  'haas-bioroid', 'jinteki', 'nbn', 'weyland-consortium', 'neutral-runner', 'neutral-corp'];
const STATS_TYPES = { runner: ['identity', 'event', 'hardware', 'resource', 'program'], corp: ['identity', 'agenda', 'asset', 'upgrade', 'operation', 'ice'] };
const STATS_TOP = 10;

// Walks the card data once and returns every number the Stats screen shows. Nothing here is stored.
// o: the screen's options (side, hideRotated).
function statsFor(o) {
  const locks = computeLocks();
  const titleOk = t => titleVisible(t) && (!o.side || t.side === o.side) && !(o.hideRotated && t.rotated);
  // Draft identities aren't legal in normal decks, so the Draft product is not a set here.
  const packOk = p => pubOk(p) && p.cycle_code !== 'draft' && !(o.hideRotated && p.cycle?.rotated);
  const s = { cards: 0, titles: 0, titlesAll: 0, playsets: 0, alt: 0, spare: 0, inDecks: 0, unknown: 0,
    factions: new Map(), types: new Map(), sets: [], short: new Map(), deckBars: [], decks: 0 };
  const group = (m, k) => m.get(k) || m.set(k, { titles: 0, owned: 0, full: 0, cards: 0 }).get(k);

  // Copies of codes the card data doesn't know (a restore with old codes) count in Cards only.
  for (const [code, x] of Object.entries(S.owned)) if (!DB.byCode.has(code)) s.unknown += x.n;
  if (!o.side) s.cards += s.unknown;

  for (const t of DB.titleList) {
    if (!titleOk(t)) continue;
    const n = titleOwned(t.key), full = n >= t.deckLimit;
    s.titlesAll++;
    s.cards += n;
    s.alt += titleCustom(t.key);
    s.spare += Math.max(0, n - t.deckLimit);
    s.inDecks += Math.min(n, lockedQty(locks, t.key));
    if (n) s.titles++;
    if (full) s.playsets++;
    for (const g of [group(s.factions, t.faction), group(s.types, t.side + ':' + t.type)]) {
      g.titles++; g.cards += n;
      if (n) g.owned++;
      if (full) g.full++;
    }
  }

  // One complete box as sold: need is the card's quantity in the product, have is capped at it.
  for (const p of DB.packs) {
    if (!packOk(p)) continue;
    const cs = p.cards.filter(c => !o.side || c.side_code === o.side);
    if (!cs.length) continue;
    let have = 0, need = 0;
    for (const c of cs) {
      const q = c.quantity || 1;
      need += q;
      have += Math.min(q, own(c.code).n);
    }
    s.sets.push({ p, have, need });
  }

  // planDeck once per deck, shared by the deck bars, short-for-decks and the shopping list.
  for (const d of S.decks) {
    if (o.side && deckSide(d) !== o.side) continue;
    s.decks++;
    const { rows, sum } = planDeck(d, locks);
    if (d.built) s.deckBars.push({ d, n: sum.have });
    for (const r of rows) {
      if (!r.print) continue;
      // Each title once, at the most copies any one deck is short of.
      const x = s.short.get(r.key) || s.short.set(r.key, { t: r.t, n: 0, unbuilt: 0, decks: 0 }).get(r.key);
      x.decks++;
      x.n = Math.max(x.n, r.print);
      if (!d.built) x.unbuilt = Math.max(x.unbuilt, r.print);
    }
  }
  s.deckBars.sort((a, b) => b.n - a.n);
  return s;
}

// A bar: coloured segments on a track (the empty rest is "missing"), with its numbers as text beside it.
// parts: [{ pct, color, cls }]. The label is the readable value; the track is decoration.
function bar(parts, label) {
  return `<span class="sx-track" aria-hidden="true">${parts.map(p =>
    `<i class="${p.cls || ''}" style="width:${Math.max(0, Math.min(100, p.pct))}%${p.color ? `;--c:${p.color}` : ''}"></i>`).join('')}</span>
    <span class="sx-val">${label}</span>`;
}

// A donut of parts [{ n, color }] (circle strokes on a circumference of 100), with `center` in the hole.
function donut(parts, center) {
  const total = parts.reduce((a, p) => a + p.n, 0);
  let at = 0;
  const ring = (color, len, off) => `<circle cx="18" cy="18" r="15.915" fill="none" stroke-width="5" style="stroke:${color}"
    stroke-dasharray="${len} ${100 - len}" stroke-dashoffset="${25 - off}"/>`;
  const arcs = total ? parts.map(p => { const len = 100 * p.n / total, s = len ? ring(p.color, len, at) : ''; at += len; return s; }) : [];
  return `<svg class="sx-donut" viewBox="0 0 36 36" aria-hidden="true">${ring('var(--panel2)', 100, 0)}${arcs.join('')}
    <text x="18" y="18" text-anchor="middle" dominant-baseline="central">${center}</text></svg>`;
}

const sxTile = (label, value, sub = '') => `<div class="sx-tile"><div class="sx-tl">${label}</div><div class="sx-tv">${value}</div>${sub ? `<div class="sx-ts">${sub}</div>` : ''}</div>`;
// Owned titles as two segments: a full playset solid, fewer than a playset lighter.
const playsetParts = (g, color) => [{ pct: 100 * g.full / g.titles, color }, { pct: 100 * (g.owned - g.full) / g.titles, color, cls: 'part' }];
const sxMore = (key, n) => n > STATS_TOP ? `<button class="sx-more" data-act="st-all" data-v="${key}">${UI.statsAll[key] ? 'Show fewer' : `Show all ${n}`}</button>` : '';

function viewStats(app) {
  const o = UI.stats;
  const addFirst = 'Add some cards first: <a href="#sets">add whole products</a> or <a href="javascript:" data-act="add-list-open">paste a list</a>.';
  // With decks but no cards, the deck sections still have something to say (what to print, for one).
  const noCards = !Object.keys(S.owned).length;
  if (noCards && !S.decks.length) {
    app.innerHTML = `<div class="sx"><h1>Stats</h1><p class="empty">${addFirst}</p></div>`;
    return;
  }
  const s = statsFor(o);
  const complete = s.sets.filter(x => x.have >= x.need).length;
  app.innerHTML = `
  <div class="sx">
    <div class="toolbar sx-opts">
      <span class="seg">${[['', 'All'], ['runner', 'Runner'], ['corp', 'Corp']].map(([v, l]) =>
        `<button class="${o.side === v ? 'on' : ''}" data-act="st-side" data-v="${v}">${l}</button>`).join('')}</span>
      <label class="check"><input type="checkbox" data-stat="hideRotated" ${o.hideRotated ? 'checked' : ''}> Hide rotated</label>
      <span class="sx-pub"><span class="muted">Products</span> ${publisherSeg()}</span>
    </div>
    ${noCards ? `<p class="muted">${addFirst}</p>` : ''}
    <div class="sx-tiles">
      ${sxTile('Cards', s.cards)}
      ${sxTile('Titles', `${s.titles} <small>/ ${s.titlesAll}</small>`, `${pct(s.titles, s.titlesAll)}% owned`)}
      ${sxTile('Playsets', `${s.playsets} <small>/ ${s.titlesAll}</small>`, `${pct(s.playsets, s.titlesAll)}% of titles`)}
      ${sxTile('Sets complete', `${complete} <small>/ ${s.sets.length}</small>`)}
      ${sxTile('Alt art', s.alt, `${pct(s.alt, s.cards)}% of cards`)}
      ${sxTile('Spare', s.spare, 'beyond a playset')}
    </div>
    ${s.unknown ? `<p class="muted">${plural(s.unknown, 'card')} not in the card data. ${s.unknown === 1 ? 'It counts' : 'They count'} in Cards${o.side ? ' (with no side picked)' : ''} only.</p>` : ''}
    ${statsSets(s, o)}
    ${statsDecks(s)}
    <div class="sx-cols">${statsFactions(s)}${statsTypes(s, o)}</div>
    ${statsShopping(s)}
  </div>`;
}

function statsSets(s, o) {
  const sets = o.hideUnowned ? s.sets.filter(x => x.have) : s.sets;
  const row = (x, icon) => `<a class="sx-row ${x.have ? '' : 'faded'}" href="javascript:" data-act="pack-cards" data-v="${x.p.code}">
    <span class="sx-name">${icon ? setIcon(x.p.cycle_code) : ''}${esc(x.p.name)}</span>
    ${bar([{ pct: 100 * x.have / x.need }], `${x.have} / ${x.need} · ${pct(x.have, x.need)}%`)}</a>`;
  let rows;
  if (o.sort === 'release') {
    // Grouped by cycle; a cycle of several products gets its own total bar.
    const cycles = new Map();
    for (const x of sets) (cycles.get(x.p.cycle_code) || cycles.set(x.p.cycle_code, []).get(x.p.cycle_code)).push(x);
    rows = [...cycles.values()].map(xs => {
      if (xs.length === 1) return row(xs[0], true);
      const cy = xs[0].p.cycle, have = xs.reduce((a, x) => a + x.have, 0), need = xs.reduce((a, x) => a + x.need, 0);
      return `<div class="sx-row sx-cyc ${have ? '' : 'faded'}"><span class="sx-name">${setIcon(cy?.code)}${esc(cy?.name || 'Other')}</span>
        ${bar([{ pct: 100 * have / need }], `${have} / ${need} · ${pct(have, need)}%`)}</div>
        ${xs.map(x => row(x, false)).join('')}`;
    }).join('');
  } else {
    const key = o.sort === 'pct' ? x => x.have / x.need : x => x.need - x.have;
    rows = [...sets].sort((a, b) => key(b) - key(a) || a.p.order - b.p.order).map(x => row(x, true)).join('');
  }
  return `<section class="sx-sec">
    <h2>Set completion</h2>
    <p class="muted">One complete box as sold is 100%: the copies of each card the product came with.</p>
    <div class="toolbar">
      <select data-stat="sort" aria-label="Sort sets">${[['release', 'Release order'], ['pct', '% complete'], ['missing', 'Most missing']]
        .map(([v, l]) => `<option value="${v}" ${o.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <label class="check"><input type="checkbox" data-stat="hideUnowned" ${o.hideUnowned ? 'checked' : ''}> Hide sets I don't own</label>
    </div>
    ${rows ? `<div class="sx-bars">${rows}</div>` : '<p class="muted">No sets match these options.</p>'}
  </section>`;
}

function statsDecks(s) {
  const free = s.cards - s.inDecks;
  const legend = [['Free', free, 'var(--accent)'], ['In built decks', s.inDecks, 'var(--built)']].map(([l, n, c]) =>
    `<li><span class="sx-sw" style="background:${c}"></span>${l} <b>${n}</b> <span class="muted">${pct(n, s.cards)}%</span></li>`).join('');
  const max = Math.max(1, ...s.deckBars.map(x => x.n));
  const short = [...s.short.values()].filter(x => x.unbuilt);
  const shortN = short.reduce((a, x) => a + x.unbuilt, 0);
  const unbuilt = S.decks.some(d => !d.built);
  return `<section class="sx-sec">
    <h2>Free vs in decks</h2>
    <div class="sx-donut-row">
      ${donut([{ n: free, color: 'var(--accent)' }, { n: s.inDecks, color: 'var(--built)' }], s.cards)}
      <ul class="sx-legend">${legend}</ul>
    </div>
    ${!S.decks.length ? '<p class="muted">No decks yet. Add one under <a href="#decks">Decks</a>.</p>' : `
      <h3>Per built deck</h3>
      ${s.deckBars.length ? `<div class="sx-bars">${s.deckBars.map(({ d, n }) => {
        const id = deckIdentity(d), c = id ? fcolor(id.faction) : '#888';
        return `<a class="sx-row" href="#deck/${d.id}"><span class="sx-name"><span class="dot" style="--fc:${c}"></span>${esc(deckName(d))}</span>
          ${bar([{ pct: 100 * n / max, color: c }], `${plural(n, 'card')}`)}</a>`;
      }).join('')}</div>` : '<p class="muted">No built decks.</p>'}
      <h3>Short for saved decks</h3>
      <p>${!unbuilt ? '<span class="muted">Every saved deck is built.</span>'
        : !shortN ? 'Nothing to print: you own every card your unbuilt decks need.'
        : `<a href="javascript:" data-act="st-short"><b>${shortN}</b> ${shortN === 1 ? 'copy' : 'copies'} of ${plural(short.length, 'title')}</a>
          <span class="muted">to print to build every unbuilt deck</span>`}</p>`}
  </section>`;
}

function statsFactions(s) {
  const fs = STATS_FACTIONS.filter(f => s.factions.get(f)?.titles);
  const both = fs.some(f => RUNNER_FACTIONS.includes(f)) && fs.some(f => CORP_FACTIONS.includes(f));
  const name = f => both && f.startsWith('neutral') ? `Neutral ${f === 'neutral-corp' ? 'Corp' : 'Runner'}` : fname(f);
  return `<section class="sx-sec">
    <h2>By faction</h2>
    <p class="muted">Cards owned · % of titles with a full playset (solid; light: some copies).</p>
    <div class="sx-bars">${fs.map(f => {
      const g = s.factions.get(f);
      return `<a class="sx-row" href="javascript:" data-act="st-faction" data-v="${f}"><span class="sx-name"><span class="dot" style="--fc:${fcolor(f)}"></span>${name(f)}</span>
        ${bar(playsetParts(g, fcolor(f)), `${plural(g.cards, 'card')} · ${pct(g.full, g.titles)}%`)}</a>`;
    }).join('')}</div>
  </section>`;
}

function statsTypes(s, o) {
  const sides = o.side ? [o.side] : ['runner', 'corp'];
  return `<section class="sx-sec">
    <h2>By type</h2>
    <p class="muted">Titles owned / titles · % with a full playset (solid; light: some copies).</p>
    ${sides.map(side => `${sides.length > 1 ? `<h3>${side === 'runner' ? 'Runner' : 'Corp'}</h3>` : ''}
      <div class="sx-bars">${STATS_TYPES[side].filter(t => s.types.get(side + ':' + t)?.titles).map(t => {
        const g = s.types.get(side + ':' + t);
        return `<a class="sx-row" href="javascript:" data-act="st-type" data-v="${t}" data-side="${side}"><span class="sx-name">${TYPE_NAMES[t]}</span>
          ${bar(playsetParts(g), `${g.owned} / ${g.titles} · ${pct(g.full, g.titles)}%`)}</a>`;
      }).join('')}</div>`).join('')}
  </section>`;
}

function statsShopping(s) {
  const need = [...s.short.values()].sort((a, b) => b.decks - a.decks || b.n - a.n || a.t.title.localeCompare(b.t.title));
  const close = s.sets.filter(x => x.have < x.need && x.have / x.need >= .8).sort((a, b) => b.have / b.need - a.have / a.need || a.p.order - b.p.order);
  const top = (key, list) => UI.statsAll[key] ? list : list.slice(0, STATS_TOP);
  return `<section class="sx-sec">
    <h2>Shopping list</h2>
    <div class="sx-cols">
      ${s.decks ? `<div>
        <h3>Most needed for your decks</h3>
        ${need.length ? `<table class="list compact"><tbody>${top('need', need).map(x => `<tr>
          <td class="q">${x.n}×</td>
          <td><span class="dot" style="--fc:${fcolor(x.t.faction)}"></span><a href="javascript:" data-act="card" data-key="${esc(x.t.key)}">${esc(x.t.title)}</a></td>
          <td class="muted">${x.decks === 1 ? '1 deck' : `${x.decks} decks`}</td></tr>`).join('')}</tbody></table>${sxMore('need', need.length)}`
          : '<p class="muted">Your decks need nothing you don\'t own.</p>'}
      </div>` : ''}
      <div>
        <h3>Closest sets</h3>
        ${close.length ? `<table class="list compact"><tbody>${top('close', close).map(x => `<tr>
          <td>${setIcon(x.p.cycle_code)}<a href="javascript:" data-act="pack-cards" data-v="${x.p.code}">${esc(x.p.name)}</a></td>
          <td><a href="javascript:" data-act="pack-missing" data-v="${x.p.code}">${plural(x.need - x.have, 'card')} missing</a></td>
          <td class="q">${pct(x.have, x.need)}%</td></tr>`).join('')}</tbody></table>${sxMore('close', close.length)}`
          : '<p class="muted">No sets between 80 and 99% complete.</p>'}
      </div>
    </div>
  </section>`;
}

// Opens the Collection list from a Stats tap, with only the filters that tap is about.
function collectionFrom(changes, only = null) {
  Object.assign(UI.filters, { q: '', side: '', faction: '', type: '', set: '', show: 'all', hideRotated: UI.stats.hideRotated }, changes);
  saveFilters();
  UI.only = only;
  location.hash = '#collection';
}

/* ---------- find decks on NetrunnerDB ---------- */

// Published decklists, fetched a day at a time from NetrunnerDB's decklists/by_date endpoint and cached in
// IndexedDB (`nrdb` store, key `decklists`). Kept apart from the collection, so backups are unaffected.
// Cache shape: { days: { 'YYYY-MM-DD': fetchedIso }, decks: [{ id, name, date, user, badge, votes, favs, cards }], mwl, startupCycles }
const FIND = { cache: null, loading: false, progress: '', error: '', stop: false, scored: null,
  place: 0, returnTo: 0 }; // how far down the results you were, and where to go when they're drawn next
const onResults = () => UI.view === 'find' && !UI.arg;
const onPublished = () => UI.view === 'find' && !!UI.arg;
const FIND_RANGES = [[1, '1 month'], [3, '3 months'], [6, '6 months'], [12, '1 year'], [24, '2 years']];
UI.find = Object.assign({ months: 3, side: '', faction: '', format: 'standard', missing: 3, borrow: true, badge: false, q: '', sort: 'missing' },
  store.get('findFilters', {}));
delete UI.find.mwl; // the earlier filter by the ban list the author tagged

const isoDay = d => d.toISOString().slice(0, 10);

// Format data, refreshed with each fetch of decklists and kept in the cache:
// - `cache.mwl`: NetrunnerDB's ban lists with their banned cards (API v2, which has the current ones).
// - `cache.startupCycles`: the cycles in Startup's active card pool (API v3; v2 has no card pools).
const NRDB_V3 = 'https://api.netrunnerdb.com/api/v3/public/';
async function fetchFormats(cache) {
  const get = async url => {
    const r = await fetch(url);
    if (!r.ok) throw new Error(`NetrunnerDB ${url}: HTTP ${r.status}`);
    return (await r.json()).data;
  };
  const mwl = await get(NRDB_API + 'mwl');
  cache.mwl = (Array.isArray(mwl) ? mwl : []).filter(isObj).map(m => ({
    code: str(m.code), name: str(m.name).slice(0, 100), start: isoDate(m.date_start) ? m.date_start : '', active: m.active === true,
    banned: ownEntries(m.cards).filter(([c, v]) => /^\d{1,10}$/.test(c) && isObj(v) && v.deck_limit === 0).map(([c]) => c) }));
  const startup = await get(NRDB_V3 + 'formats/startup');
  const poolId = str(startup?.attributes?.active_card_pool_id);
  if (!/^[\w-]+$/.test(poolId)) throw new Error('NetrunnerDB: no Startup card pool');
  const pool = await get(NRDB_V3 + 'card_pools/' + poolId);
  const cycles = pool?.attributes?.card_cycle_ids;
  cache.startupCycles = (Array.isArray(cycles) ? cycles : []).map(str).map(c => c.replace(/_/g, '-')); // v3 ids → v2 cycle codes
}

// Legality from a deck's cards, not the ban list its author tagged it with (many decks have none, some the wrong one).
// Standard: no card only in rotated sets, none banned on the active Standard ban list.
// Startup: every card has a printing in Startup's card pool, none banned on the newest Startup ban list.
// Deck size, influence and card limits aren't checked. Cards newer than the app's card data count as legal.
const FORMATS = {
  standard: { name: 'Standard', mwl: c => c.mwl?.find(m => m.active && m.code.startsWith('standard')),
    inPool: () => t => !t.rotated },
  startup: { name: 'Startup', mwl: c => c.mwl?.filter(m => m.code.startsWith('startup')).sort((a, b) => b.start.localeCompare(a.start))[0],
    inPool: c => { const cy = new Set(c.startupCycles || []); return t => t.printings.some(p => cy.has(p.pack.cycle_code)); } },
};
function formatRules() {
  return Object.entries(FORMATS).map(([id, f]) => {
    const banned = new Set((f.mwl(FIND.cache)?.banned || []).map(c => DB.byCode.get(c)?.key).filter(Boolean));
    const inPool = f.inPool(FIND.cache);
    return [id, t => inPool(t) && !banned.has(t.key)];
  });
}
function legalIn(cards, rules) {
  const titles = Object.keys(cards).map(c => DB.titles.get(DB.byCode.get(c).key));
  return Object.fromEntries(rules.map(([id, ok]) => [id, titles.every(ok)]));
}
const haveFormats = c => c.mwl?.every(m => m.banned) && c.startupCycles;

// NetrunnerDB data is not trusted: only whole-number ids and counts, plain card codes, dates and text are kept,
// so everything can go into the page (text is escaped where it is shown).
function cleanDecklist(d) {
  if (!isObj(d) || !Number.isSafeInteger(d.id) || d.id <= 0 || !isoDate(d.date_creation)) return null;
  const cards = {};
  for (const [code, q] of ownEntries(d.cards)) if (/^\d{1,10}$/.test(code) && count(q)) cards[code] = count(q);
  return { id: d.id, name: str(d.name).slice(0, 200), date: new Date(d.date_creation).toISOString().slice(0, 10), user: str(d.user_name).slice(0, 100),
    badge: d.tournament_badge === true, votes: count(d.votes_count), favs: count(d.favorites_count), cards };
}

async function loadFindCache() {
  if (!FIND.cache) {
    const c = await idb.get('nrdb', 'decklists');
    FIND.cache = isObj(c) && isObj(c.days) && Array.isArray(c.decks) ? c : { days: {}, decks: [] };
  }
  // Caches from before format data was kept get it now, without a new fetch of decklists.
  if (FIND.cache.decks.length && !haveFormats(FIND.cache) && navigator.onLine !== false) {
    await fetchFormats(FIND.cache).then(() => idb.put('nrdb', 'decklists', FIND.cache)).catch(e => console.warn(e));
  }
  return FIND.cache;
}

// Days to fetch: never fetched, or fetched before the day was two days old (new decks and votes may have come since).
function daysToFetch(cache, months) {
  const out = [], now = new Date();
  const start = new Date(now); start.setUTCMonth(start.getUTCMonth() - months);
  for (let d = new Date(now); d >= start; d.setUTCDate(d.getUTCDate() - 1)) {
    const day = isoDay(d), got = cache.days[day];
    if (!got || Date.parse(got) - Date.parse(day) < 2 * 864e5) out.push(day);
  }
  return out;
}

async function fetchDecklists() {
  if (FIND.loading) return;
  const cache = await loadFindCache();
  const days = daysToFetch(cache, UI.find.months);
  if (!days.length) { toast('Decklists are up to date.'); return; }
  Object.assign(FIND, { loading: true, stop: false, error: '', progress: `0 of ${days.length} days` });
  renderFind();
  const byId = new Map(cache.decks.map(d => [d.id, d]));
  await fetchFormats(cache).catch(e => console.warn(e));
  let done = 0, sinceSave = 0;
  const persist = async () => { cache.decks = [...byId.values()]; FIND.scored = null; await idb.put('nrdb', 'decklists', cache); };
  const queue = [...days];
  const worker = async () => { try { await fetchDays(); } catch (e) { FIND.stop = true; throw e; } };
  const fetchDays = async () => {
    while (queue.length && !FIND.stop) {
      const day = queue.shift();
      let r;
      try { r = await fetch(`${NRDB_API}decklists/by_date/${day}`); }
      catch { throw new Error(offlineMsg('Could not reach NetrunnerDB.')); }
      if (r.status === 429) throw new Error('NetrunnerDB asked us to slow down. Try again in a few minutes; what was fetched is kept.');
      if (!r.ok) throw new Error(`NetrunnerDB decklists for ${day}: HTTP ${r.status}`);
      const j = await r.json();
      for (const d of Array.isArray(j.data) ? j.data : []) {
        const deck = cleanDecklist(d);
        if (deck) byId.set(deck.id, deck);
      }
      cache.days[day] = new Date().toISOString();
      done++; sinceSave++;
      FIND.progress = `${done} of ${days.length} days · ${plural(byId.size, 'decklist')}`;
      const p = $('#find-progress');
      if (p) p.textContent = FIND.progress;
      if (sinceSave >= 30) { sinceSave = 0; await persist(); }
    }
  };
  // Wait for every worker before saving: one that is still fetching when another fails would otherwise mark its
  // day as fetched without its decklists ever being saved, and that day would not be fetched again.
  const failed = (await Promise.allSettled([worker(), worker(), worker(), worker()])).find(r => r.status === 'rejected');
  if (failed) FIND.error = failed.reason?.message || String(failed.reason);
  await persist();
  FIND.loading = false;
  FIND.progress = '';
  renderFind();
}

// Scores every cached decklist against the collection. Recomputed when the collection or cache changes.
function scoreDecklists() {
  const locks = computeLocks(), rules = formatRules(), queued = queuedByTitle();
  return FIND.cache.decks.map(d => {
    const { cards, unknown: codes } = knownCards(d);
    const unknown = unknownCopies(d, codes);
    const deck = { cards };
    const { sum } = planDeck(deck, locks, queued);
    const id = deckIdentity(deck);
    return { d, cards, sum, id, unknown, legal: legalIn(cards, rules), side: id?.side || deckSide(deck), search: norm(d.name + ' ' + (id?.title || '') + ' ' + d.user) };
  });
}

function findResults() {
  const f = UI.find;
  if (!FIND.scored) FIND.scored = scoreDecklists();
  const cutoff = (() => { const d = new Date(); d.setUTCMonth(d.getUTCMonth() - f.months); return isoDay(d); })();
  const q = norm(f.q);
  const missing = r => r.sum.print + r.unknown + (f.borrow ? 0 : r.sum.borrow);
  const list = FIND.scored.filter(r => r.d.date >= cutoff && (!f.side || r.side === f.side) && (!f.faction || r.id?.faction === f.faction)
    && (!f.format || r.legal[f.format]) && (!f.badge || r.d.badge) && (f.missing === '' || missing(r) <= +f.missing) && (!q || r.search.includes(q)));
  const sorts = {
    missing: (a, b) => missing(a) - missing(b) || a.sum.borrow - b.sum.borrow || b.d.votes - a.d.votes,
    votes: (a, b) => b.d.votes - a.d.votes,
    date: (a, b) => b.d.date.localeCompare(a.d.date),
  };
  return list.sort(sorts[f.sort] || sorts.missing);
}

// The cards of a published deck that the app knows, and the codes of the others.
function knownCards(d) {
  const cards = {}, unknown = [];
  for (const [code, q] of Object.entries(d.cards)) if (DB.byCode.has(code)) cards[code] = q; else unknown.push(code);
  return { cards, unknown };
}
const unknownCopies = (d, codes) => codes.reduce((a, code) => a + d.cards[code], 0);
const publishedUrl = d => `https://netrunnerdb.com/en/decklist/${d.id}`;
const publishedDeck = id => FIND.cache?.decks.find(d => d.id === +id);

// A published deck, opened from the results: #find/<its number on NetrunnerDB>.
function viewPublished(app) {
  if (!FIND.cache) {
    app.innerHTML = '<p class="loading">Loading cached decklists…</p>';
    loadFindCache().then(() => { if (UI.view === 'find') render(); });
    return;
  }
  const d = publishedDeck(UI.arg);
  if (!d) { location.replace('#find'); return; }
  const { cards, unknown } = knownCards(d);
  const deck = { name: d.name, cards, unknown: unknown.map(code => `${d.cards[code]}x ${code}`) };
  const { rows, sum } = planDeck(deck);
  app.innerHTML = unsavedDeck(deck, sum, {
    back: '<a href="#find" class="back">← Find on NetrunnerDB</a>',
    about: ` · by ${esc(d.user)} · <a href="${publishedUrl(d)}" target="_blank" rel="noopener">on NetrunnerDB</a>`,
    buttons: `<button class="primary" data-act="find-save" data-id="${d.id}">Save to my decks</button>`,
    cards: cardTables(rows, null),
    unknown: unknownCopies(d, unknown), noun: 'card',
  });
}

function viewFind(app) {
  if (UI.arg) return viewPublished(app);
  const { returnTo } = FIND;
  FIND.returnTo = 0;
  app.innerHTML = `<div class="import-page">${importHead('find')}<div class="find" id="find"><p class="loading">Loading cached decklists…</p></div></div>`;
  loadFindCache().then(() => { renderFind(); if (returnTo && onResults()) window.scrollTo(0, returnTo); });
}

function renderFind() {
  const box = $('#find');
  if (!box || !FIND.cache) return;
  const f = UI.find, cache = FIND.cache;
  const factions = f.side === 'corp' ? CORP_FACTIONS : f.side === 'runner' ? RUNNER_FACTIONS : [...RUNNER_FACTIONS, ...CORP_FACTIONS];
  const stale = daysToFetch(cache, f.months).length;
  box.innerHTML = `
    <section class="check-panel">
      <h2>Find decks I can build</h2>
      <p class="muted">Checks decklists published on NetrunnerDB against your free cards.
        ${plural(cache.decks.length, 'decklist')} cached${stale ? ` · ${plural(stale, 'day')} to fetch or refresh` : ''}.</p>
      <div class="row">
        <select data-find="months" aria-label="Published within">${FIND_RANGES.map(([v, l]) => `<option value="${v}" ${+f.months === v ? 'selected' : ''}>Last ${l}</option>`).join('')}</select>
        ${FIND.loading ? `<button data-act="find-stop">Stop</button> <span class="muted" id="find-progress">${esc(FIND.progress)}</span>`
          : `<button class="primary" data-act="find-fetch" ${stale ? '' : 'disabled'}>${cache.decks.length ? 'Fetch new decklists' : 'Fetch decklists'}</button>`}
      </div>
      ${FIND.error ? `<p class="error">${esc(FIND.error)}</p>` : ''}
    </section>
    <div class="toolbar">
      <input type="search" id="find-q" placeholder="Search deck, identity or author…" value="${esc(f.q)}">
      <span class="seg">${[['', 'All'], ['runner', 'Runner'], ['corp', 'Corp']].map(([v, l]) => `<button class="${f.side === v ? 'on' : ''}" data-act="find-side" data-v="${v}">${l}</button>`).join('')}</span>
      <select data-find="faction"><option value="">Any faction</option>${factions.map(x => `<option value="${x}" ${f.faction === x ? 'selected' : ''}>${fname(x)}</option>`).join('')}</select>
      <select data-find="format" aria-label="Format">${Object.entries(FORMATS).map(([id, fm]) => { const m = fm.mwl(cache);
        return `<option value="${id}" ${f.format === id ? 'selected' : ''}>Legal in ${fm.name}${m ? ` (${esc(m.name.replace(/\s*\(.*\)$/, ''))})` : ''}</option>`; }).join('')}
        <option value="" ${!f.format ? 'selected' : ''}>Any format</option></select>
      <select data-find="missing">${[['0', 'Buildable now'], ['1', 'Missing ≤ 1'], ['3', 'Missing ≤ 3'], ['5', 'Missing ≤ 5'], ['10', 'Missing ≤ 10'], ['', 'Any']]
        .map(([v, l]) => `<option value="${v}" ${String(f.missing) === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <select data-find="sort" aria-label="Sort">${[['missing', 'Fewest missing'], ['votes', 'Most votes'], ['date', 'Newest']].map(([v, l]) => `<option value="${v}" ${f.sort === v ? 'selected' : ''}>${l}</option>`).join('')}</select>
      <label class="check"><input type="checkbox" data-find="borrow" ${f.borrow ? 'checked' : ''}> Cards in built decks count as owned</label>
      <label class="check"><input type="checkbox" data-find="badge" ${f.badge ? 'checked' : ''}> Tournament decks only</label>
    </div>
    <div id="find-results"></div>`;
  renderFindResults();
}

function renderFindResults() {
  const out = $('#find-results');
  if (!out) return;
  if (!FIND.cache.decks.length) { out.innerHTML = '<p class="empty">No decklists cached yet. Pick a range and fetch them.</p>'; return; }
  const list = findResults();
  const shown = list.slice(0, 100);
  out.innerHTML = `<p class="muted">${plural(list.length, 'decklist')} match${list.length > 100 ? ', showing the first 100' : ''}.</p>` +
    (shown.length ? `<div class="find-list">${shown.map(findRow).join('')}</div>` : '<p class="empty">No decklists match these filters.</p>');
}

function findRow(r) {
  const { d, sum, id } = r;
  const short = [...sum.printList.map(p => `${p.n}× ${esc(p.t.title)}`), r.unknown ? `${r.unknown} unknown to this app's card data` : ''].filter(Boolean);
  const pills = sum.status === 'ok' && !r.unknown ? '<span class="pill ok">Buildable</span>'
    : `${sum.borrow ? `<span class="pill borrow">${sum.borrow} in your decks</span>` : ''} ${sum.printing ? `<span class="pill printing">${sum.printing} printing</span>` : ''} ${sum.print + r.unknown ? `<span class="pill print">${sum.print + r.unknown} missing</span>` : ''}`;
  return `<div class="find-row" style="--fc:${id ? fcolor(id.faction) : '#888'}">
    <div class="deck-id">${id ? cardImg(id.newest.code, id.title, 'small') : '<span class="ph">No identity</span>'}</div>
    <div class="deck-info">
      <b><a href="#find/${d.id}">${esc(deckName(d))}</a></b>
      <span class="muted">${id ? esc(id.title) : ''}</span>
      <span class="muted">${esc(d.user)} · ${d.date} · ♥ ${d.votes} · ★ ${d.favs}${d.badge ? ' · 🏆' : ''}</span>
      <span>${pills}</span>
      ${short.length ? `<details class="unknown"><summary>Missing cards</summary><p>${short.join(', ')}</p></details>` : ''}
    </div>
    <div><button data-act="find-save" data-id="${d.id}">Save as deck</button></div>
  </div>`;
}

/* ---------- card details modal ---------- */

const SYMBOLS = { credit: '¢', click: '⏱', 'recurring-credit': '↺¢', subroutine: '↳', trash: '🗑', mu: 'MU', link: '⛓', interrupt: '⚡' };
// Card text is HTML from NetrunnerDB: escaped, then the few tags it uses are let through again (no attributes).
const cardText = s => esc(s).replace(/&lt;(\/?)(strong|em|ul|li)&gt;/g, '<$1$2>').replace(/\[([a-z-]+)\]/g, (m, k) => SYMBOLS[k] ? `<span class="sym">${SYMBOLS[k]}</span>` : fname(k)).replace(/\n/g, '<br>');

// True while Add cards from a list is adding a list (it may be waiting for NetrunnerDB).
let addingList = false;

function renderAddList(el) {
  el.hidden = false;
  el.innerHTML = `
  <div class="modal-box narrow" role="dialog" aria-label="Add cards from a list">
    <button class="close" data-act="modal-close" aria-label="Close">×</button>
    <div class="modal-body">
      <h2>Add cards from a list</h2>
      <p class="muted">For a new starter deck, a trade, a booster… Paste a list ("3x Hedge Fund") or NetrunnerDB deck links.
        The counts are added to what you already have.</p>
      <textarea id="add-list-in" rows="8" placeholder="3x Hedge Fund&#10;2x Ice Wall"></textarea>
      <div class="row"><button class="primary" data-act="add-list" ${addingList ? 'disabled' : ''}>Add to collection</button></div>
      <div id="add-list-out"></div>
    </div>
  </div>`;
  focusIfNoKeyboard($('#add-list-in'));
}

// The cards of the current page, in order: the whole filtered Collection list (not just the rows loaded so far),
// or the card links on any other page, each card once.
function cardSequence() {
  if (UI.view === 'collection' && UI.listRows) return UI.listRows.map(r => ({ key: r.t.key, code: r.p.code }));
  const seen = new Set();
  return $$('#app [data-act="card"]').map(a => ({ key: a.dataset.key, code: a.dataset.code || null }))
    .filter(x => DB.titles.has(x.key) && !seen.has(x.key + ' ' + x.code) && seen.add(x.key + ' ' + x.code));
}

function modalStep(d) {
  const x = UI.modalSeq?.[(UI.modalIdx ?? -1) + d];
  if (!x || UI.modalIdx < 0) return;
  UI.modalIdx += d;
  UI.modal = x.key;
  UI.modalCode = x.code;
  // In the Collection list, the row follows along, so closing leaves you where you got to.
  const row = x.code && UI.view === 'collection' && $(`#items tr[data-code="${CSS.escape(x.code)}"]`);
  if (row) focusRow(row);
  renderModal();
  // Fetch the next image ahead, so stepping on shows it at once.
  const after = UI.modalSeq[UI.modalIdx + d];
  if (after) {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.src = imgUrl(after.code || mainPrinting(DB.titles.get(after.key)).code, 'large');
  }
}

function renderModal() {
  const el = $('#modal');
  if (UI.modal === ':add-list') return renderAddList(el);
  if (UI.modal === ':text') return renderText(el);
  if (UI.modal === ':news') return renderNews(el);
  const t = UI.modal && DB.titles.get(UI.modal);
  if (!t) { el.hidden = true; el.innerHTML = ''; return; }
  const shown = DB.byCode.get(UI.modalCode) || mainPrinting(t);
  const decks = S.decks.map(d => ({ d, e: deckEntries(d).find(e => e.key === t.key) })).filter(x => x.e);
  const c = t.newest;
  const seq = UI.modalSeq || [], i = UI.modalIdx ?? -1;
  // Previous / next: on the backdrop either side of the box (.out), or beside the image on phones (.in), where a
  // bottom sheet leaves no room outside. A gap keeps the box centred when there is no previous or next.
  const step = (d, where) => {
    const label = d < 0 ? 'Previous card' : 'Next card';
    if (!seq[i + d] || i < 0) return where === 'out' ? '<span class="mnav-gap"></span>' : '';
    return `<button class="mnav ${where} ${d < 0 ? 'prev' : 'next'}" data-act="modal-step" data-d="${d}" aria-label="${label}" title="${label} (${d < 0 ? '←' : '→'})">${d < 0 ? '‹' : '›'}</button>`;
  };
  el.hidden = false;
  el.innerHTML = `
  <div class="modal-wrap">
  ${step(-1, 'out')}
  <div class="modal-box" role="dialog" aria-label="${esc(t.title)}">
    <button class="close" data-act="modal-close" aria-label="Close">×</button>
    <div class="modal-img">${cardImg(shown.code, t.title, 'large')}${step(-1, 'in')}${step(1, 'in')}</div>
    <div class="modal-body">
      ${i >= 0 && seq.length > 1 ? `<div class="mcount muted">${i + 1} of ${seq.length}</div>` : ''}
      <h2>${esc(t.title)}</h2>
      <div class="muted">${fname(t.faction)} · ${TYPE_NAMES[t.type] || t.type}${c.keywords ? ': ' + esc(c.keywords) : ''}${c.faction_cost ? ' · influence ' + c.faction_cost : ''}</div>
      <p class="text">${cardText(c.text)}</p>
      <h3>Your copies</h3>
      <table class="list compact"><thead><tr><th>Printing</th><th>Owned</th><th title="How many of the owned copies are alt art">Of these, alt art</th></tr></thead><tbody>
      ${t.printings.filter(p => pubOk(p.pack) || own(p.code).n || p === shown).map(p => {
        const o = own(p.code);
        return `<tr class="${p === shown ? 'cur' : ''}">
          <td>${setIcon(p.pack.cycle_code)}<a href="javascript:" data-act="modal-show" data-code="${p.code}">${esc(p.pack.name)}</a> <span class="muted">#${p.position} · ${PUBLISHERS[p.pack.publisher]}</span></td>
          <td>${stepper('print-n', `data-code="${p.code}"`, o.n)}</td>
          <td>${altStepper(p.code)}</td></tr>`;
      }).join('')}
      </tbody></table>
      <h3>In decks</h3>
      ${decks.length ? `<ul class="plain">${decks.map(({ d, e }) => `<li><a href="#deck/${d.id}" data-act="modal-close-nav">${esc(deckName(d))}</a>: ${e.qty}× ${d.built ? '<span class="pill built">Built</span>' : '<span class="muted">not built</span>'}</li>`).join('')}</ul>`
        : '<p class="muted">Not in any deck.</p>'}
      <p><a href="https://netrunnerdb.com/en/card/${shown.code}" target="_blank" rel="noopener">View on NetrunnerDB ↗</a></p>
    </div>
  </div>
  ${step(1, 'out')}
  </div>`;
}

/* ---------- refresh after a count change ---------- */

function refresh(key) {
  const locks = computeLocks();
  const t = DB.titles.get(key);
  for (const el of $$(`#items tr${sel(key)}`)) {
    const span = el.dataset.span === '' ? null : +el.dataset.span;
    el.outerHTML = printingRow(t, DB.byCode.get(el.dataset.code), locks, span);
  }
  if ($('#stats')) $('#stats').innerHTML = `${collectionStats(locks)} <span class="muted">· showing ${UI.resultsCount}</span>`;
  if (['deck', 'decks', 'import', 'stats', 'proxies', 'print'].includes(UI.view) || (UI.view === 'find' && UI.arg)) render();
  else renderModal();
}

/* ---------- actions ---------- */

const currentDeck = () => S.decks.find(d => d.id === UI.arg) || (UI.newDeck?.id === UI.arg ? UI.newDeck : undefined);

// The result is over, so the next page takes its place: Back would only lead to the paste tab twice.
const leaveCheck = hash => { UI.check = noCheck(); location.replace(hash); };

const act = {
  'card': el => {
    UI.modal = el.dataset.key; UI.modalCode = el.dataset.code || null;
    // Previous / next go through the cards of the page it was opened from, in the order shown.
    UI.modalSeq = cardSequence();
    UI.modalIdx = UI.modalSeq.findIndex(x => x.key === UI.modal && (!x.code || x.code === UI.modalCode));
    renderModal();
  },
  'modal-step': el => modalStep(+el.dataset.d),
  'modal-close': () => { UI.modal = null; renderModal(); },
  'add-list-open': () => { UI.modal = ':add-list'; renderModal(); },
  'add-list': async () => {
    // Deck links take a while to fetch; a second tap meanwhile (even after closing and reopening this sheet)
    // would add every card again.
    if (addingList) return;
    addingList = true;
    $('[data-act="add-list"]').disabled = true;
    const input = $('#add-list-in');
    let added = 0;
    const unknown = [], failed = [];
    try {
      for (const chunk of splitDeckInputs(input.value)) {
        try {
          const d = await parseDeckInput(chunk);
          for (const [code, q] of Object.entries(d.cards)) { setOwn(code, own(code).n + q); added += q; }
          unknown.push(...d.unknown);
        } catch (e) { failed.push(e.message); }
      }
    } finally { addingList = false; }
    // Closed and opened again meanwhile: leave the new sheet open, with what was typed in it.
    const reopened = UI.modal === ':add-list' && $('#add-list-in') !== input;
    const draft = reopened ? $('#add-list-in').value : '';
    if (!reopened) UI.modal = null;
    render();
    if (reopened) $('#add-list-in').value = draft;
    toast(`Added ${plural(added, 'card')} to your collection.` + (unknown.length ? ` ${plural(unknown.length, 'line')} not recognised: ${unknown.slice(0, 3).join(', ')}${unknown.length > 3 ? '…' : ''}` : ''));
    if (failed.length) alert('Some deck links could not be read:\n' + failed.join('\n'));
  },
  'modal-close-nav': () => { UI.modal = null; renderModal(); },
  // On "Could not start", whether it failed before or after the collection loaded.
  'retry': () => location.reload(),
  'save-retry': () => { if (dirty) flush(); retryDraft(); },
  'save-dismiss': () => { $('#save-error').hidden = true; },
  'modal-show': el => { UI.modalCode = el.dataset.code; renderModal(); },
  'sort': el => {
    const f = UI.filters, v = el.dataset.v;
    // A product's card list starts in its own order; a heading tapped there takes over from it.
    if (UI.only?.sort) { Object.assign(f, listSort()); delete UI.only.sort; }
    // The same column again flips the order; a new one starts A–Z, or most first for counts.
    if (f.sort === v) f.dir = f.dir === 'desc' ? 'asc' : 'desc';
    else { f.sort = v; f.dir = SORT_NUMERIC.has(v) ? 'desc' : 'asc'; }
    saveFilters();
    renderResults();
  },
  'print-n': el => { const c = el.dataset.code; setOwn(c, own(c).n + +el.dataset.d); refresh(DB.byCode.get(c).key); },
  'alt': el => {
    const c = el.dataset.code, o = own(c), d = +el.dataset.d;
    // Alt art is part of Owned, never extra: it only marks copies you already have.
    if (d > 0 && o.custom >= o.n) return toast(altFull(o));
    setOwn(c, o.n, o.custom + d);
    refresh(DB.byCode.get(c).key);
  },

  'f-side': el => { UI.filters.side = el.dataset.v; UI.filters.faction = ''; UI.filters.type = ''; saveFilters(); render(); },
  'f-set': el => { UI.filters.set = el.dataset.v; saveFilters(); render(); },
  'only-clear': () => { UI.only = null; render(); },

  'st-side': el => { UI.stats.side = el.dataset.v; store.set('stats', UI.stats); render(); },
  'st-all': el => { UI.statsAll[el.dataset.v] = !UI.statsAll[el.dataset.v]; render(); },
  'st-faction': el => { const f = el.dataset.v; collectionFrom({ faction: f, side: CORP_FACTIONS.includes(f) ? 'corp' : 'runner' }); },
  'st-type': el => collectionFrom({ type: el.dataset.v, side: el.dataset.side }),
  // A list to copy, and a link to each short deck's Print cards page.
  'st-short': () => {
    const short = [...statsFor(UI.stats).short.values()].filter(x => x.unbuilt)
      .sort((a, b) => TYPES.indexOf(a.t.type) - TYPES.indexOf(b.t.type) || a.t.title.localeCompare(b.t.title));
    const decks = S.decks.filter(d => !d.built && (!UI.stats.side || deckSide(d) === UI.stats.side))
      .map(d => ({ d, n: planDeck(d).sum.print })).filter(x => x.n);
    const links = decks.map(({ d, n }) => `<a href="javascript:" data-act="proxy-deck" data-v="${d.id}">${esc(deckName(d))}</a> (${n})`).join(', ');
    showText('Short for saved decks', short.map(x => `${x.unbuilt}x ${x.t.title}`).join('\n'),
      `Each card at the most copies any one unbuilt deck is short of. Print cards for a deck: ${links}.`);
  },
  'lock': () => {
    S.locked = !S.locked;
    save(false);
    render();
    toast(S.locked ? 'Collection locked. Counts can\'t be changed until you unlock it.' : 'Collection unlocked.');
  },

  // From Collection: the picked set's first product, else every product.
  'sets-open': () => {
    const p = UI.filters.set && visiblePacks().find(x => x.cycle_code === UI.filters.set);
    location.hash = p ? '#sets/' + p.code : '#sets';
  },
  'sets-filter': el => { UI.setsFilter = el.dataset.v; store.set('setsFilter', UI.setsFilter); render(); },
  'sets-rotated': el => { UI.setsHideRotated = el.checked; store.set('setsHideRotated', el.checked); render(); },
  'pack-cards': el => { const p = DB.packByCode.get(el.dataset.v); collectionCards(p.name, p.cards.map(c => c.code)); },
  // The cards short of the next box (the first one, if none is complete).
  'pack-missing': el => {
    const p = DB.packByCode.get(el.dataset.v), boxes = boxesOwned(p);
    collectionCards(`${p.name}: cards short of ${boxes ? 'another box' : 'a complete box'}`,
      p.cards.filter(c => own(c.code).n < (boxes + 1) * qty(c)).map(c => c.code));
  },
  // Removing needs a complete box: a product short of even one box only goes with Clear.
  'pack-box': el => {
    const p = DB.packByCode.get(el.dataset.v), d = +el.dataset.d;
    if (d < 0 && !boxesOwned(p)) return toast(`No complete box of ${p.name} to remove. Use Clear, or change single cards from its card list.`);
    const next = new Map(p.cards.map(c => [c.code, own(c.code).n + d * qty(c)]));
    const warn = d < 0 ? removalWarnings(next) : [];
    if (warn.length && !confirm([`Remove a box of ${p.name}?`, ...warn].join('\n\n'))) return;
    for (const [code, n] of next) setOwn(code, n);
    if (d > 0) S.packStatus[p.code] = 'done';
    save();
    render();
    toast(`${d > 0 ? 'Added' : 'Removed'} a box of ${p.name}.`);
  },
  'pack-clear': el => {
    const p = DB.packByCode.get(el.dataset.v);
    if (!p.cards.some(c => own(c.code).n)) return toast(`You have no cards of ${p.name}.`);
    const next = new Map(p.cards.map(c => [c.code, 0]));
    if (!confirm([`Set every card of ${p.name} to 0?`, ...removalWarnings(next)].join('\n\n'))) return;
    for (const code of next.keys()) setOwn(code, 0);
    delete S.packStatus[p.code];
    save();
    render();
  },

  'w-complete': el => {
    const W = UI.welcome, p = el.dataset.pack;
    W.complete[p] = Math.max(0, (W.complete[p] || 0) + +el.dataset.d);
    if (W.complete[p]) W.partial[p] = false;
    const row = el.closest('.w-pack');
    row.querySelector('.n').textContent = W.complete[p];
    row.classList.toggle('has', W.complete[p] > 0);
    row.querySelector('input').checked = !!W.partial[p];
    row.classList.toggle('some', !!W.partial[p]);
    $('#w-summary').textContent = welcomeSummary();
  },
  'w-partial': el => {
    const W = UI.welcome;
    W.partial[el.dataset.pack] = el.checked;
    el.closest('.w-pack').classList.toggle('some', el.checked);
    $('#w-summary').textContent = welcomeSummary();
  },
  'w-finish': async el => {
    // Deck links take a while to fetch; a second tap meanwhile would add their cards again.
    if (el.disabled) return;
    el.disabled = true;
    try { await finishWelcome(); } finally { el.disabled = false; }
  },
  'w-setup': () => { location.hash = '#setup'; },
  'w-skip': () => { S.onboarded = true; save(false);location.hash = '#collection'; },
  'publisher': el => {
    S.publisher = el.dataset.v;
    if (UI.filters.set && !visiblePacks().some(p => p.cycle_code === UI.filters.set)) { UI.filters.set = ''; saveFilters(); }
    save(false);
    $('.menu').open = false;
    render();
  },

  'check': async () => {
    const C = UI.check;
    const text = C.text = $('#check-in').value;
    C.error = ''; C.result = null;
    // While a deck link was loading, the list can have changed or the page been left.
    const gone = () => UI.check !== C || C.text !== text || UI.view !== 'import';
    try {
      const d = await parseDeckInput(text);
      if (gone()) return;
      if (!Object.keys(d.cards).length) throw new Error('No cards recognised in that list.');
      C.result = { id: 'check', name: d.name || 'Checked deck', cards: d.cards, unknown: d.unknown, source: d.source || '' };
    } catch (e) { if (gone()) return; C.error = e.message; return render(); }
    location.hash = '#import/result';
  },
  'check-save': () => {
    const r = UI.check.result;
    if (!r) return;
    const deck = newDeck(r.name, r.cards, r.source);
    leaveCheck('#deck/' + deck.id);
  },
  'check-close': () => leaveCheck('#decks'),
  'find-fetch': () => fetchDecklists(),
  'find-stop': () => { FIND.stop = true; },
  'find-side': el => { UI.find.side = el.dataset.v; UI.find.faction = ''; store.set('findFilters', UI.find); renderFind(); },
  'find-save': el => {
    const d = publishedDeck(el.dataset.id);
    if (!d) return;
    location.hash = '#deck/' + newDeck(d.name, knownCards(d).cards, publishedUrl(d)).id;
  },
  // A deck from scratch opens ready for cards.
  'deck-new': () => { const { id } = UI.newDeck = makeDeck('', {}); UI.deckEdit = id; location.hash = '#deck/' + id; },
  // Edit cards / Stop editing.
  'deck-edit': () => { UI.deckEdit = UI.deckEdit === UI.arg ? null : UI.arg; render(); focusIfNoKeyboard($('#deck-add')); },
  'deck-build': () => {
    const deck = currentDeck(), { sum } = planDeck(deck);
    // Cards you don't own yet are printed first (Print cards); the button isn't offered then.
    if (sum.print || sum.printing) return;
    if (sum.status !== 'ok') {
      if (!confirm(`To build this deck: deconstruct ${[...sum.decks.keys()].map(deckName).join(', ')}. Continue?`)) return;
      for (const d of sum.decks.keys()) d.built = false;
    }
    deck.built = true;
    save(); render();
  },
  'deck-unbuild': el => {
    const deck = el.dataset.id ? S.decks.find(d => d.id === el.dataset.id) : currentDeck();
    deck.built = false;
    save(); render();
    toast(`${deckName(deck)} deconstructed; its cards are free again.`);
  },
  'deck-delete': () => {
    const deck = currentDeck();
    if (!confirm(`Delete ${deckName(deck)}? Its cards return to your collection.`)) return;
    S.decks = S.decks.filter(d => d !== deck);
    save();
    location.hash = '#decks';
  },
  'deck-q': el => { const deck = currentDeck(); deckAdjust(deck, el.dataset.key, +el.dataset.d); save(); render(); },
  'deck-add': el => {
    const deck = currentDeck();
    deckAdjust(deck, el.dataset.key, 1);
    keepDeck(deck);
    save(); render();
    $('#deck-add').focus();
  },
  'deck-group': el => { UI.deckGroup = el.dataset.v; store.set('deckGroup', UI.deckGroup); render(); },
  'show-print': () => {
    const { sum } = planDeck(currentDeck());
    showText('Cards to print', sum.printList.map(p => `${p.n}x ${p.t.title}`).join('\n'),
      `You don't own enough of ${plural(sum.printList.length, 'card')} (${sum.print} copies).`,
      `<button data-act="proxy-open">Print cards</button>`);
  },
  'pq-done': el => finishJob(el.dataset.id, true),
  'pq-cancel': el => finishJob(el.dataset.id, false),
  'copy-deck': () => showText('Deck list', deckText(currentDeck())),
  'proxy-open': () => { UI.proxyMode = null; location.hash = '#proxies/' + currentDeck().id; },
  'proxy-deck': el => { UI.proxyMode = null; location.hash = '#proxies/' + el.dataset.v; },
  'proxy-mode': el => { UI.proxyMode = el.dataset.v; render(); },
  'pdf-opt': el => { store.set('proxyPdf', { ...pdfOpts(), [el.dataset.k]: el.dataset.v }); render(); },
  'proxy-pdf': () => {
    const deck = currentDeck();
    startPdf(deck.id, proxyImages(proxyList(deck, proxyMode(deck))), deckName(deck), `${safeFileName(deck.name) || 'Deck'} cards.pdf`, [deck.id]);
  },
  'import-open': () => { location.hash = importHash(); },
  'print-open': () => { $('#pq').open = false; location.hash = '#print'; },
  'print-deck': el => { UI.print.ids[el.checked ? 'add' : 'delete'](el.dataset.id); render(); },
  'print-all': el => { UI.print.ids = el.dataset.v === 'all' ? new Set(S.decks.map(d => d.id)) : new Set(); render(); },
  'print-mode': el => { UI.print.mode = el.dataset.v; savePrintOpts(); render(); },
  'print-split': el => { UI.print.split = el.dataset.v === '1'; savePrintOpts(); render(); },
  'print-pdf': () => {
    const { decks, images } = printSheet();
    startPdf(MULTI, images, decks.length === 1 ? deckName(decks[0]) : decks.map(deckName).join(', '),
      decks.length === 1 ? `${safeFileName(decks[0].name) || 'Deck'} cards.pdf` : `Cards for ${decks.length} decks.pdf`, decks.map(d => d.id));
  },
  'draft-pdf': () => {
    const { key, title, images } = UI.draftPrint;
    startPdf(key, images, title, `${safeFileName(title)} cards.pdf`, []);
  },
  'pdf-retry': () => { if (PDF.job?.state === 'missing') loadImages(PDF.job); },
  'pdf-without': () => {
    const job = PDF.job;
    if (job?.state !== 'missing') return;
    if (job.got.size) buildPdf(job, job.missing);
    else { PDF.job = null; render(); toast('No card image could be loaded, so there is nothing to put in a PDF.'); }
  },
  'pdf-cancel': () => { PDF.job = null; render(); },
  'copy-text': () => copyText(),

  'refresh-db': async () => {
    $('.menu').open = false;
    toast('Fetching card data from NetrunnerDB…');
    try {
      await refreshCards();
      toast(`Card data updated: ${DB.byCode.size} printings.`);
    } catch (e) { alert(e.message); }
  },
  'backup': () => {
    $('.menu').open = false;
    const now = new Date().toISOString();
    Object.assign(S.meta, { lastBackup: now, changesSinceBackup: 0, firstUnbackedChange: null });
    downloadBackup(backupName(now), now);
    save(false);
    toast('Backup downloaded.');
  },
  'restore': () => { $('.menu').open = false; $('#restore-file').click(); },
  'news': () => {
    $('.menu').open = false;
    $('#news').hidden = true;
    UI.modal = ':news';
    renderModal(); // marks what's unseen; from now on it counts as seen
    const newest = newsItems().reduce((m, x) => cmpVersion(x.v, m) > 0 ? x.v : m, '');
    if (newest) store.set('newsSeen', newest);
    NEWS.unseen = new Set();
    $$('.news-dot').forEach(d => { d.hidden = true; });
  },
  'news-dismiss': () => { $('#news').hidden = true; },
  'update-reload': async () => {
    // Save first: the reload must not lose a change still waiting for its debounced save.
    await Promise.all([flush(), retryDraft()]);
    const w = PWA.waiting;
    if (!w || w.state === 'activated') return location.reload(); // another tab already switched
    PWA.reloading = true;
    w.postMessage('skip-waiting');
  },
};

/* ---------- backup and restore ---------- */

// People already keep backup files, so the format must stay compatible: every old backup must still restore
// (through migrate()), and anything new must be optional. Breaking it is not an option.
const BACKUP_APP = 'netrunner-collection';
const backupName = (iso, suffix = '') => `netrunner-collection-${localDate(iso)}${suffix}.json`;
// YYYY-MM-DD in local time, for file names.
const localDate = iso => { const d = new Date(iso); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 10); };
const niceDate = iso => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
const cardCount = c => Object.values(c.owned).reduce((a, o) => a + (o.n || 0), 0);

function downloadBackup(name, exportedAt) {
  const file = { app: BACKUP_APP, exportedAt, collection: S };
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(file, null, 1)], { type: 'application/json' }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 10e3);
}

function backupNote() {
  const m = S.meta, n = m.changesSinceBackup || 0;
  $('#backup-note').textContent = (m.lastBackup ? `Last backup ${niceDate(m.lastBackup)}` : 'Not backed up yet') +
    (n ? ` · ${plural(n, 'change')} since` : '');
}

// Accepts a backup file, or a version 1 export / collection.json from the Go version (the bare collection).
function readBackup(data, file) {
  if (data?.app === BACKUP_APP && isObj(data.collection)) return { c: data.collection, date: isoDate(data.exportedAt) ? data.exportedAt : undefined };
  if (isObj(data) && data.owned && data.decks) return { c: data, date: isoDate(data.meta?.updated) ? data.meta.updated : new Date(file.lastModified).toISOString() };
  throw new Error('That file is not a Netrunner Collection backup.');
}

async function restoreFile(file) {
  try {
    if (S.locked) throw new Error('The collection is locked. Unlock it before restoring a backup.');
    const { c: raw, date } = readBackup(JSON.parse(await file.text()), file);
    if (!isObj(raw.owned) || !Array.isArray(raw.decks)) throw new Error('That backup has no collection in it.');
    // From here on only the checked copy is used.
    const c = migrate(raw);
    const changed = S.meta.changed;
    // Only the saved drafts that this version can show are counted, as in the list. If that code can't be loaded, all of them.
    const { readSaved } = await import('./draft/saved.js').catch(() => ({ readSaved: list => list || [] }));
    const here = readSaved(S.savedDrafts).length, there = readSaved(c.savedDrafts).length;
    // Compared as times, not text: a file from the earlier version may give its date with a UTC offset.
    const newer = changed && date && Date.parse(changed) > Date.parse(date);
    const msg = [`Restore ${file.name}?`,
      `Backup from ${date ? niceDate(date) : 'an unknown date'}: ${plural(cardCount(c), 'card')}, ${plural(c.decks.length, 'deck')}${there ? `, ${plural(there, 'saved draft')}` : ''}.`];
    if (newer) msg.push(`This backup is from ${niceDate(date)}. This device has newer changes (last one ${niceDate(changed)}` +
      `${S.meta.changesSinceBackup ? `, ${plural(S.meta.changesSinceBackup, 'change')} since your last backup` : ''}). Replace them anyway?`);
    if (here) msg.push(`Your ${plural(here, 'saved draft')} on this device will be ${there ? 'replaced' : `deleted, because this backup has none${Array.isArray(raw.savedDrafts) && raw.savedDrafts.length ? ' that this version of the app can read' : ''}`}.`);
    const hasData = Object.keys(S.owned).length || S.decks.length || S.savedDrafts?.length;
    if (hasData) msg.push('Your current collection is downloaded first as a safety copy.');
    if (!confirm(msg.join('\n\n'))) return;
    await flush();
    // The safety copy is not a backup, so it doesn't reset the change counter.
    const now = new Date().toISOString();
    if (hasData) downloadBackup(backupName(now, '-before-restore'), now);
    S = c;
    S.savedDrafts ||= []; // so that other tabs don't put theirs back
    // The device now matches the backup, so nothing is waiting to be backed up.
    Object.assign(S.meta, { changesSinceBackup: 0, firstUnbackedChange: null, lastBackup: date || now, changed: S.meta.changed || date || now });
    save(false);
    UI.modal = null;
    // The page shown may be a deck the backup doesn't have.
    if (location.hash === '#collection') route(); else location.hash = '#collection';
    toast(`Restored ${plural(cardCount(S), 'card')} and ${plural(S.decks.length, 'deck')}.`);
  } catch (e) { alert(e.message); }
  $('#restore-file').value = '';
}

const makeDeck = (name, cards, source = '') => ({ id: uid(), name, built: false, cards: { ...cards }, source, notes: '', created: new Date().toISOString() });

function newDeck(name, cards, source) {
  const deck = makeDeck(name, cards, source);
  S.decks.push(deck);
  save();
  return deck;
}

// Adds a deck made from scratch to your decks, once it has something to save.
function keepDeck(deck) {
  if (deck !== UI.newDeck) return;
  S.decks.push(deck);
  UI.newDeck = null;
}

/* ---------- print queue ---------- */

// Each PDF made goes into the print queue. Done adds its cards to the collection, as copies of the printing whose image
// the PDF used: printed cards are cards you own like any other. Cancel drops it.
const printQueue = () => S.printQueue || [];
const jobSize = j => Object.values(j.cards).reduce((a, n) => a + n, 0);

// Copies in the print queue, per title.
function queuedByTitle() {
  const m = new Map();
  for (const j of printQueue()) for (const [code, n] of Object.entries(j.cards)) {
    const key = DB.byCode.get(code)?.key;
    if (key) m.set(key, (m.get(key) || 0) + n);
  }
  return m;
}

// A job for the cards that went into a PDF (one per copy; other faces and Méliès U's extra fronts don't add a card).
// The same cards for the same decks again (the PDF made twice) don't make a second job. Returns whether it was added.
function queueJob(job) {
  const cards = {};
  for (const x of job.items) if (x.main && job.placed.has(x.id)) cards[x.codes[0]] = (cards[x.codes[0]] || 0) + 1;
  if (!Object.keys(cards).length) return false;
  const same = j => JSON.stringify(j.cards) === JSON.stringify(cards) && j.decks.join() === job.decks.join();
  if (printQueue().some(same)) return false;
  (S.printQueue ||= []).push({ id: uid(), created: new Date().toISOString(), title: job.name || 'Deck', cards, decks: job.decks });
  save();
  return true;
}

function finishJob(id, done) {
  const j = printQueue().find(x => x.id === id);
  if (!j) return;
  S.printQueue = printQueue().filter(x => x !== j);
  if (!S.printQueue.length) delete S.printQueue;
  if (done) for (const [code, n] of Object.entries(j.cards)) if (DB.byCode.has(code)) setOwn(code, own(code).n + n);
  save();
  render();
  toast(done ? `${plural(jobSize(j), 'printed card')} added to your collection.` : `Print job for ${j.title} cancelled.`);
}

const PRINTER_SVG = '<svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true"><path d="M7 9V3h10v6" fill="none" stroke="currentColor" stroke-width="2"/><rect x="3" y="9" width="18" height="8" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><rect x="7" y="14" width="10" height="7" fill="var(--panel)" stroke="currentColor" stroke-width="2"/></svg>';

// The printer button at the top: a dot while jobs wait; its drop-down lists them.
function renderPrintMenu() {
  const jobs = printQueue(), n = jobs.reduce((a, j) => a + jobSize(j), 0);
  const sum = $('#pq summary');
  if (!sum) return; // a page from before the print queue (say still in the browser's cache)
  sum.innerHTML = PRINTER_SVG + (jobs.length ? '<span class="pq-dot"></span>' : '');
  sum.title = jobs.length ? `Print queue: ${plural(n, 'card')} waiting to be printed` : 'Print queue: nothing waiting';
  sum.setAttribute('aria-label', sum.title);
  const cardList = j => Object.entries(j.cards).map(([code, k]) => [DB.byCode.get(code), k]).filter(([c]) => c)
    .sort((a, b) => a[0].title.localeCompare(b[0].title)).map(([c, k]) => `${k}× ${esc(c.title)}`).join('<br>');
  $('#pq-body').innerHTML = `
    <div class="menu-label">Print queue</div>
    ${jobs.length ? jobs.map(j => `<div class="pq-job">
        <details><summary><b>${esc(j.title)}</b> <span class="muted">${plural(jobSize(j), 'card')} · ${niceDate(j.created)}</span></summary>
          <div class="pq-cards">${cardList(j)}</div></details>
        <div class="pq-acts">${S.locked
          // Adding cards changes counts, which a locked collection refuses: say so on the button, not after a click.
          ? '<button class="primary" disabled title="The collection is locked: unlock it with the lock at the top to add these cards">Locked: unlock at the top</button>'
          : `<button class="primary" data-act="pq-done" data-id="${j.id}">Printed: add to collection</button>`}
          <button data-act="pq-cancel" data-id="${j.id}">Cancel</button></div>
      </div>`).join('')
      : '<div class="menu-note">Nothing waiting. Each PDF you make from Print cards waits here until you mark it printed.</div>'}
    <button data-act="print-open">Print cards for several decks…</button>`;
}

// Shows text in a sheet with a copy button. Works over plain http on a phone, where the clipboard API is blocked.
function showText(title, text, note = '', actions = '') {
  UI.modal = ':text';
  UI.modalText = { title, text, note, actions };
  renderModal();
}

function renderText(el) {
  const T = UI.modalText;
  el.hidden = false;
  el.innerHTML = `
  <div class="modal-box narrow" role="dialog" aria-label="${esc(T.title)}">
    <button class="close" data-act="modal-close" aria-label="Close">×</button>
    <div class="modal-body">
      <h2>${esc(T.title)}</h2>
      ${T.note ? `<p class="muted">${T.note}</p>` : ''}
      <textarea id="text-out" rows="${Math.min(14, T.text.split('\n').length + 1)}" readonly>${esc(T.text)}</textarea>
      <div class="row"><button class="primary" data-act="copy-text">Copy</button>${T.actions}</div>
    </div>
  </div>`;
}

async function copyText() {
  const ta = $('#text-out');
  try { await navigator.clipboard.writeText(ta.value); }
  catch {
    ta.focus();
    ta.select();
    ta.setSelectionRange(0, ta.value.length);
    if (!document.execCommand('copy')) return toast('Select the text and copy it manually.');
  }
  toast('Copied.');
}

function saveFilters() { store.set('filters', UI.filters); }

/* ---------- events ---------- */

document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  // Until the collection has loaded (or when starting failed) only Try again works; the menu's actions need it.
  if (!S) { if (el?.dataset.act === 'retry') act.retry(); return; }
  // A click in a Collection row picks it for typing counts.
  const row = e.target.closest('#items tr');
  if (row) focusRow(row, false);
  for (const d of $$('details.menu[open], details.dd[open], details.pq[open]')) if (!d.contains(e.target) || el?.dataset.act === 'f-set') d.open = false;
  if (el && act[el.dataset.act] && el.type !== 'checkbox') {
    if (el.tagName === 'A' && el.getAttribute('href') === 'javascript:') e.preventDefault();
    if (S.locked && LOCKED_ACTS.has(el.dataset.act)) {
      $('.menu').open = false;
      const a = el.dataset.act;
      return toast(a === 'restore' ? 'Collection is locked. Unlock it before restoring a backup.'
        : 'Collection is locked. Use the lock at the top to change counts.');
    }
    act[el.dataset.act](el, e);
    return;
  }
  // A click on the backdrop (or the space around the box and its buttons) closes the pop-up.
  if (e.target.id === 'modal' || e.target.classList?.contains('modal-wrap') || e.target.classList?.contains('mnav-gap')) act['modal-close']();
});

document.addEventListener('change', e => {
  const el = e.target;
  if (el.type === 'checkbox' && el.dataset.act) return act[el.dataset.act](el);
  if (el.dataset.find) {
    UI.find[el.dataset.find] = el.type === 'checkbox' ? el.checked : el.value;
    store.set('findFilters', UI.find);
    if (el.dataset.find === 'months') renderFind(); else renderFindResults();
  }
  if (el.dataset.filter) {
    UI.filters[el.dataset.filter] = el.type === 'checkbox' ? el.checked : el.value;
    // Hide rotated also drops rotated sets from the set picker, so a picked rotated set is cleared.
    const rotToggle = el.dataset.filter === 'hideRotated';
    if (rotToggle && el.checked && DB.cycles.get(UI.filters.set)?.rotated) UI.filters.set = '';
    saveFilters();
    if (rotToggle) render(); else renderResults();
  }
  if (el.dataset.stat) {
    UI.stats[el.dataset.stat] = el.type === 'checkbox' ? el.checked : el.value;
    store.set('stats', UI.stats);
    render();
  }
  if (el.dataset.deckField) delete el.dataset.editing; // the edit is done; the next one counts again
  if (el.id === 'restore-file' && el.files[0]) restoreFile(el.files[0]);
});

let searchTimer;
document.addEventListener('input', e => {
  const el = e.target;
  if (el.id === 'q') {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { UI.filters.q = el.value; saveFilters(); renderResults(); }, 150);
  }
  if (el.id === 'deck-add') $('#deck-add-results').innerHTML = addCardResults(el.value, currentDeck());
  if (el.id === 'check-in') {
    const C = UI.check;
    // A result is for the list as it was checked.
    C.text = el.value; C.result = null; C.error = '';
    $('#check-error').innerHTML = '';
  }
  if (el.id === 'find-q') {
    clearTimeout(searchTimer);
    searchTimer = setTimeout(() => { UI.find.q = el.value; store.set('findFilters', UI.find); renderFindResults(); }, 150);
  }
  // Saved as you type, not on change: that fires only when the field loses focus, and a phone can close the app
  // before it does (the save when the page is hidden only covers changes it knows about).
  // One edit of a field counts once towards "changes since backup", not once per pause in typing.
  if (el.dataset.deckField) {
    const deck = currentDeck();
    deck[el.dataset.deckField] = el.value;
    if (deck === UI.newDeck) {
      if (!el.value.trim()) return;
      keepDeck(deck);
      // Only this part: drawing the whole page would take the focus from the field.
      $('#deck-state').innerHTML = deckState(deck);
    }
    save(!el.dataset.editing);
    el.dataset.editing = '1';
  }
  if (el.id === 'w-decks') { UI.welcome.decks = el.value; $('#w-summary').textContent = welcomeSummary(); }
});

document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && UI.modal) { act['modal-close'](); return; }
  if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && UI.modal && UI.modal[0] !== ':' && !e.target.closest?.('input, textarea, select')) {
    e.preventDefault();
    return modalStep(e.key === 'ArrowLeft' ? -1 : 1);
  }
  if (e.target.id === 'deck-add' && !e.isComposing) {
    if (e.key === 'Enter') { $('#deck-add-results button.on')?.click(); return; }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); moveAddCard(e.key === 'ArrowDown' ? 1 : -1); return; }
  }
  if (e.target.id === 'check-in' && e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { act.check(); return; }
  onListKey(e);
});

// Card images that NetrunnerDB doesn't have fall back to the title placeholder.
document.addEventListener('error', e => { if (e.target.tagName === 'IMG') e.target.classList.add('broken'); }, true);

window.addEventListener('hashchange', () => {
  UI.modal = null;
  // Back from a published deck to the same place in the results: they're drawn too late for the browser to do it.
  if (onResults()) FIND.place = window.scrollY;
  FIND.returnTo = onPublished() ? FIND.place : 0;
  route();
  // Opened from far down the results, a published deck would start halfway.
  if (onPublished()) window.scrollTo(0, 0);
});

// The tab of the page you're on goes to its top.
$('.tabs').addEventListener('click', e => {
  const a = e.target.closest('a');
  if (!a || a.hash !== location.hash || e.ctrlKey || e.metaKey || e.shiftKey) return;
  e.preventDefault();
  window.scrollTo(0, 0);
});

/* ---------- offline, installing and updates ---------- */

const PWA = { waiting: null, reloading: false, storage: '' };

/* ---------- what's new ---------- */

// changelog.json lists the changes people can see, each line tagged with the VERSION (sw.js) it shipped in. The
// service worker precaches it with the rest of the version, so the list always matches the code that's running.
// The last version seen is kept per device in localStorage, never in the collection: backups stay as they are.
const NEWS = { checked: '', entries: [], unseen: new Set() };
const NEWS_GROUPS = [['new', 'New'], ['improved', 'Improved'], ['fixed', 'Fixed']];

// '2026-11-14.10' is newer than '2026-11-14.9': the date compares as text, the number after the dot as a number.
function cmpVersion(a, b) {
  const [da, na] = String(a).split('.'), [db, nb] = String(b).split('.');
  return da < db ? -1 : da > db ? 1 : (Number(na) || 0) - (Number(nb) || 0);
}

const newsItems = () => NEWS.entries.flatMap(e => NEWS_GROUPS.flatMap(([g]) => e[g]));
const newsHtml = text => esc(text).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>');
// The bold lead-in, or the start of a line that has none ("Fixed" lines), for the toast.
function newsLead(text) {
  const t = (/^\*\*(.+?)\*\*/.exec(text)?.[1] ?? text).replace(/[.:]\s*$/, '');
  return t.length > 60 ? t.slice(0, 57).trimEnd() + '…' : t;
}

async function loadNews() {
  const raw = await (await fetch('changelog.json')).json();
  const item = x => x && typeof x.v === 'string' && typeof x.text === 'string' ? { v: x.v, text: x.text } : null;
  NEWS.checked = typeof raw?.checked === 'string' ? raw.checked : '';
  NEWS.entries = (Array.isArray(raw?.entries) ? raw.entries : []).map(e => ({
    date: String(e?.date ?? ''),
    ...Object.fromEntries(NEWS_GROUPS.map(([g]) => [g, (Array.isArray(e?.[g]) ? e[g] : []).map(item).filter(Boolean)])),
  }));
  const newest = newsItems().reduce((m, x) => cmpVersion(x.v, m) > 0 ? x.v : m, '');
  $('#build-note').textContent = NEWS.checked ? `Build ${NEWS.checked}` : '';
  if (!newest) return;
  let seen = store.get('newsSeen', null);
  if (seen == null) {
    // First start on this device: a new user gets no list of old changes. Someone who used the app before the
    // list existed hears about what came after the last version they could have had without it.
    seen = base == null ? newest : '2026-11-14.2';
    store.set('newsSeen', seen);
  }
  const unseen = newsItems().filter(x => cmpVersion(x.v, seen) > 0);
  NEWS.unseen = new Set(unseen);
  $$('.news-dot').forEach(d => { d.hidden = !unseen.length; });
  // The toast shows once per version; the dot stays until the list is opened.
  if (!unseen.length || store.get('newsToasted', '') === newest || !$('#update').hidden) return;
  store.set('newsToasted', newest);
  const head = NEWS_GROUPS.flatMap(([g]) => NEWS.entries.flatMap(e => e[g])).find(x => NEWS.unseen.has(x));
  $('#news-text').innerHTML = `Updated: <b>${esc(newsLead(head.text))}</b>${unseen.length > 1 ? ` + ${unseen.length - 1} more` : ''}`;
  $('#news').hidden = false;
}

function renderNews(el) {
  const date = d => { const t = new Date(d + 'T00:00:00'); return isNaN(t) ? esc(d) : t.toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }); };
  el.hidden = false;
  el.innerHTML = `
  <div class="modal-box narrow" role="dialog" aria-label="What's new">
    <button class="close" data-act="modal-close" aria-label="Close">×</button>
    <div class="modal-body news-list">
      <h2>What's new</h2>
      ${NEWS.checked ? `<div class="muted">Build ${esc(NEWS.checked)}</div>` : ''}
      ${NEWS.entries.map(e => `
        <h3>${date(e.date)}</h3>
        ${NEWS_GROUPS.filter(([g]) => e[g].length).map(([g, label]) => `
          <h4>${label}</h4>
          <ul>${e[g].map(x => `<li${NEWS.unseen.has(x) ? ' class="unseen" title="New since you last looked"' : ''}>${newsHtml(x.text)}</li>`).join('')}</ul>`).join('')}`).join('')
        || '<p class="muted">Nothing listed yet.</p>'}
    </div>
  </div>`;
}

const isIOS = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const isStandalone = () => navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

// The service worker (sw.js) makes the app work offline. A new version waits until the user taps Reload,
// so the app never reloads on its own and nothing unsaved is lost.
async function registerWorker() {
  if (!('serviceWorker' in navigator)) return; // e.g. plain http on a LAN address: works, but not offline
  const reg = await navigator.serviceWorker.register('sw.js', { updateViaCache: 'none' });
  const offer = w => {
    // Without a controller this is the first install, not an update.
    if (!w || !navigator.serviceWorker.controller) return;
    PWA.waiting = w;
    $('#news').hidden = true; // one of the two at a time; Reload brings this one back with more in it
    $('#update').hidden = false;
  };
  offer(reg.waiting);
  reg.addEventListener('updatefound', () => {
    const w = reg.installing;
    w.addEventListener('statechange', () => { if (w.state === 'installed') offer(w); });
  });
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (PWA.reloading) location.reload(); });
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') reg.update().catch(() => {}); });
}

// Asks the browser to keep the data even when space runs low. Chrome usually agrees for installed apps,
// Firefox asks the user, Safari 17+ decides itself.
async function checkStorage() {
  const s = navigator.storage;
  if (!s?.persist) PWA.storage = 'unsupported';
  else PWA.storage = (await s.persisted() || await s.persist()) ? 'protected' : 'not protected';
  storageNote();
}

function storageNote() {
  const el = $('#storage-note');
  if (PWA.storage === 'protected') el.innerHTML = 'Storage: <span class="storage-ok">protected ✓</span>';
  else if (PWA.storage) el.innerHTML = `Storage: not protected. The browser may delete the collection when it runs short of space${
    isIOS ? ' or after 7 days unused' : ''}. ${isStandalone() ? '' : `Installing the app (${isIOS ? 'Share → Add to Home Screen' : 'Install in the browser menu'}) usually protects it. `}Keep a backup either way.`;
}

window.addEventListener('appinstalled', () => checkStorage());

/* ---------- start ---------- */

(async function start() {
  try {
    // Card data comes from the cache when there is one; only the very first start waits for NetrunnerDB.
    let raw = await idb.get('nrdb', 'data');
    let cached = !!raw;
    // A cached copy that can't be read (damaged, or from an incompatible version) is fetched again, instead of
    // failing every start: Try again would only reload the same copy.
    if (raw) try { loadDB(raw); } catch (e) { console.warn('Cached card data unreadable, fetching it again:', e); raw = null; cached = false; }
    if (!raw) loadDB(raw = await fetchNrdb());
    // The product filter became a set filter; keep the set of a product picked before.
    if (UI.filters.pack) { UI.filters.set = DB.packByCode.get(UI.filters.pack)?.cycle_code || ''; delete UI.filters.pack; saveFilters(); }
    // "Missing from a complete set" was removed (Add by set's "N missing" does it); it falls back to all cards.
    if (UI.filters.show === 'short') { UI.filters.show = 'all'; saveFilters(); }
    await loadState();
    // The choices for a draft were only kept on the device before; now they're part of the collection and its backups.
    const choices = store.get('draftChoices');
    if (choices) {
      if (!S.draftChoices && isObj(choices)) { S.draftChoices = choices; save(false); await flush(); }
      if (!dirty) store.remove('draftChoices');
    }
    route();
    registerWorker().catch(e => console.warn('Service worker not registered:', e));
    checkStorage().catch(() => {});
    loadNews().catch(e => console.warn('Changelog not loaded:', e));
    if (cached && navigator.onLine !== false && !(Date.now() - Date.parse(raw.fetched) < NRDB_MAX_AGE)) {
      refreshCards().then(() => toast('Card data updated from NetrunnerDB.'))
        .catch(e => console.warn('Background card data refresh failed:', e));
    }
  } catch (e) {
    $('#app').innerHTML = `<p class="error">Could not start: ${esc(e.message)}</p><p><button class="primary" data-act="retry">Try again</button></p>`;
  }
})();
