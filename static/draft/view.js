// The draft page (#draft): setup, the pick screen and the final pools, saved in this browser after every pick.
import { createDraft, applyPick, isDone, poolOf } from './rules.js';
import { readSet, cardList } from './set.js';
import { showPick, poolHtml, setList, zoom } from './pick.js';
import { createSaver } from './save.js';

const KEY = 'draft', VERSION = 1;
let unreadable = false; // a draft is saved, but in another version's format
let setup = { file: '', set: null, error: '', names: ['', ''], first: 0 };
let host = null;     // { el, ctx } of the page as last opened

// A draft in another version's format counts as no draft, so it can't block a new one.
const saver = createSaver({
  async load() {
    const saved = await host.ctx.load(KEY), ok = saved?.version === VERSION;
    unreadable = !!saved && !ok;
    return ok ? saved : null;
  },
  async save(draft) {
    await host.ctx.save(KEY, draft);
    unreadable = false;
  },
});

/** Opens the page in el. ctx: { esc, imgUrl, imgLarge, bySet, toast, showText, load, save, saveStatus } from the app. */
export async function openDraft(el, ctx) {
  host = { el, ctx };
  // The app redraws its page when its data changes in the background. That must not undo a selection or typing.
  // The results do change: they show the sets you own the cards from.
  if (el.querySelector('.dr-pick, .dr-setup')) return;
  await saver.open();
  if (host.el === el) draw();
}

// Another tab may have moved the draft on while this one was in the background.
document.addEventListener('visibilitychange', async () => {
  if (document.visibilityState !== 'visible' || !host) return;
  if (await saver.refresh().catch(() => false)) redraw();
});

const redraw = () => { if (host.el.isConnected) draw(); };

const PICKS = 'Your last picks aren\'t saved.', CHANGE = 'Your last change to the draft isn\'t saved.';
let unsavedText = '';

// The change counts even if it can't be saved: the app then shows a popup with Try again (retrySave).
async function commit(next, text = CHANGE) {
  unsavedText = text;
  await report(saver.commit(next));
  redraw();
}

/** Saves a draft that couldn't be saved before. */
export async function retrySave() {
  if (await report(saver.retry()) === 'changed') redraw();
}

async function report(saving) {
  const { ctx } = host;
  ctx.saveStatus('Saving…');
  const result = await saving;
  if (result === 'failed') ctx.saveStatus('Not saved', unsavedText, saver.error);
  else ctx.saveStatus(result === 'saved' ? 'Saved' : '');
  if (result === 'changed') ctx.toast('The draft was changed in another tab. Showing that version.');
  return result;
}

function draw() {
  const { el, ctx } = host, D = saver.draft;
  if (!D) return drawSetup(el, ctx);
  if (isDone(D.state)) return drawResult(el, ctx, D);
  showPick(el, ctx, D, async pick => {
    await commit({ ...D, state: applyPick(D.state, pick) }, PICKS);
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
    commit(next).then(() => { if (saver.draft) setup = { ...setup, file: '', set: null }; window.scrollTo(0, 0); });
  });
}

function drawResult(el, ctx, D) {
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
