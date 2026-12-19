// The draft page (#draft): setup, the pick screen and the final pools, saved in this browser after every pick.
import { createDraft, applyPick, isDone, poolOf } from './rules.js';
import { readSet, cardList } from './set.js';
import { showPick, poolHtml, setList, zoom } from './pick.js';

const KEY = 'draft', VERSION = 1;
let D = null;        // the saved draft: { version, id, mode, players, cards, state }
let loaded = false;
let unreadable = false; // a draft is saved, but in another version's format
let setup = { file: '', set: null, error: '', names: ['', ''], first: 0 };
let host = null;     // { el, ctx } of the page as last opened

/** Opens the page in el. ctx: { esc, imgUrl, imgLarge, bySet, toast, showText, load, save } from the app. */
export async function openDraft(el, ctx) {
  host = { el, ctx };
  // The app redraws its page when its data changes in the background. That must not undo a selection or typing.
  // The results do change: they show the sets you own the cards from.
  if (el.querySelector('.dr-pick, .dr-setup')) return;
  if (!loaded) await load();
  if (host.el === el) draw();
}

// A draft in another version's format counts as no draft, here and in commit(), so it can't block a new one.
const readable = saved => saved?.version === VERSION ? saved : null;

async function load() {
  const saved = await host.ctx.load(KEY);
  D = readable(saved);
  unreadable = !!saved && !D;
  loaded = true;
}

const same = (a, b) => (a?.id ?? null) === (b?.id ?? null) && (a?.state.picks.length ?? 0) === (b?.state.picks.length ?? 0);

// Another tab may have moved the draft on while this one was in the background.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !loaded || !host?.el.isConnected) return;
  const before = D;
  await load().catch(() => {});
  if (D !== before && !same(D, before)) draw(); else D = before;
});

// Saves before showing the result, so what is on screen is what a reload brings back. Refuses to overwrite a draft
// that another tab has changed, and shows that one instead.
async function commit(next) {
  const { ctx } = host;
  try {
    const stored = readable(await ctx.load(KEY));
    if (!same(stored, D)) {
      await load();
      ctx.toast('The draft was changed in another tab. Showing that version.');
    } else {
      await ctx.save(KEY, next);
      D = next;
      unreadable = false;
    }
  } catch (e) {
    ctx.toast(`Not saved, so the pick was not made: ${e.message}`);
  }
  if (host.el.isConnected) draw();
}

function draw() {
  const { el, ctx } = host;
  if (!D) return drawSetup(el, ctx);
  if (isDone(D.state)) return drawResult(el, ctx);
  showPick(el, ctx, D, async pick => {
    await commit({ ...D, state: applyPick(D.state, pick) });
    if (host.el.isConnected) window.scrollTo(0, 0);
  });
  el.insertAdjacentHTML('beforeend', '<p class="dr-foot"><button class="danger" data-do="end">Abandon this draft</button></p>');
  el.querySelector('[data-do="end"]').addEventListener('click', () => {
    if (confirm('Abandon this draft? All picks are deleted.')) commit(null);
  });
}

function drawSetup(el, ctx) {
  const { esc } = ctx, s = setup, n = k => s.set.stages.filter(x => x.kind === k);
  const agendas = () => n('agenda')[0].type === 'passed' ? '2 agenda packs' : `${n('agenda').length} agenda grids`;
  el.innerHTML = `<form class="dr-setup">
    <h1>Grid draft</h1>
    <p class="muted">For 2 players. Corp and Runner cards come in 3×3 grids: take turns picking a row or column. Agendas come in 2 packs: pick 2 cards, then swap packs. Then build a Corp and a Runner deck from your picks.</p>
    ${unreadable ? '<p class="error">A draft saved by another version of the app can\'t be opened. Starting a new draft replaces it.</p>' : ''}
    <h2>1. Draft file</h2>
    <label class="dr-file"><input type="file" accept=".json,application/json" aria-label="Draft file"><span class="dr-choose">${s.file ? 'Change file' : 'Choose file'}</span>
      <span class="dr-name ${s.file ? '' : 'muted'}">${s.file ? esc(s.file) : 'No file chosen'}</span></label>
    ${s.error ? `<p class="error" role="alert">${esc(s.error)}</p>` : ''}
    ${s.set ? `<p role="status">✓ Ready: ${n('corp').length} Corp grids, ${agendas()} and ${n('runner').length} Runner grids.</p>` : '<p class="muted">The .json file made by the pack generator.</p>'}
    <h2>2. Players</h2>
    <div class="dr-players">${[0, 1].map(p => `<div><input type="text" data-name="${p}" maxlength="20" autocomplete="off" placeholder="Player ${p + 1}" aria-label="Name of player ${p + 1}" value="${esc(s.names[p])}">
      <label class="check"><input type="radio" name="first" value="${p}" ${s.first === p ? 'checked' : ''}> Picks first</label></div>`).join('')}</div>
    <h2>3. Where you play</h2>
    <div class="dr-mode"><label class="check"><input type="radio" name="mode" checked> On this device</label>
      <label class="check muted"><input type="radio" name="mode" disabled> Remote (not available yet)</label></div>
    <p><button type="button" class="primary" data-do="start" ${s.set ? '' : 'disabled'}>Start draft</button></p>
  </form>`;
  const form = el.firstElementChild;
  form.addEventListener('submit', e => e.preventDefault());
  form.addEventListener('input', e => {
    if (e.target.dataset.name) s.names[+e.target.dataset.name] = e.target.value;
    if (e.target.name === 'first') s.first = +e.target.value;
  });
  form.querySelector('[type="file"]').addEventListener('change', async e => {
    const f = e.target.files[0];
    if (!f) return;
    Object.assign(s, { file: f.name, set: null, error: '' });
    try { s.set = readSet(await f.text()); } catch (err) { s.error = err.message; }
    if (el.isConnected) draw();
  });
  form.querySelector('[data-do="start"]').addEventListener('click', () => {
    const players = s.names.map((name, p) => ({ name: name.trim() || `Player ${p + 1}` }));
    const next = { version: VERSION, id: crypto.getRandomValues(new Uint32Array(2)).join('-'), mode: 'local', players, cards: s.set.cards,
      state: createDraft({ stages: s.set.stages, first: s.first }) };
    commit(next).then(() => { if (D) setup = { ...setup, file: '', set: null }; window.scrollTo(0, 0); });
  });
}

function drawResult(el, ctx) {
  const pool = (p, side) => poolHtml(ctx, D, p, side, { list: setList(ctx), extra: `<button data-do="copy" data-p="${p}" data-side="${side}">Copy list</button>` });
  el.innerHTML = `<section class="dr-result">
    <h1>Draft finished</h1>
    <p class="muted">Build a Corp and a Runner deck of at least 40 cards each, with any influence and at most 3 copies of a card. A 40–44 card Corp deck needs 18–19 agenda points. Identities: The Syndicate and The Catalyst.</p>
    <p class="muted">Cards are listed by set and card number, so you can fetch them. If your collection here has a card, its set is the one you own it from.</p>
    <div class="dr-cols">${[0, 1].map(p => `<div>${pool(p, 'corp')}${pool(p, 'runner')}</div>`).join('')}</div>
    <p class="dr-foot"><button class="danger" data-do="new">New draft</button></p>
  </section>`;
  el.firstElementChild.addEventListener('click', async e => {
    const b = e.target.closest('[data-do]');
    if (b?.dataset.do === 'zoom') zoom(ctx, D.cards, b.dataset.code);
    if (b?.dataset.do === 'new' && confirm('Start a new draft? These pools are deleted, so copy the lists first.')) commit(null);
    if (b?.dataset.do === 'copy') {
      const p = +b.dataset.p, text = cardList(poolOf(D.state, p), D.cards, b.dataset.side);
      try { await navigator.clipboard.writeText(text); ctx.toast('Copied.'); } catch { ctx.showText(b.closest('.dr-pool').querySelector('h3').textContent, text); }
    }
  });
}
