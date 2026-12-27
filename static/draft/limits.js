// The Curated cards page (#draft/limits): how many copies of each card the packs can have. Every change counts and is saved at once.
import { DEFAULTS } from './config.js';
import { remembered } from './choices.js';
import { build, forgetHtml, plural, setHtml } from './page.js';
import { zoom } from './pick.js';
import { SLOTS, TYPES, TYPE_NAMES } from './pools.js';
import { configFrom, withLimit, withoutLimits } from './settings.js';

const HIGHEST = DEFAULTS.copies.highest_limit;
const NONE = { q: '', side: '', faction: '', type: '', slot: '', limit: '' };
const SIDE_SLOTS = { corp: ['ice', 'operation', 'asset', 'upgrade', 'agenda', 'flex'], runner: ['breaker', 'program', 'hardware', 'resource', 'event', 'flex'] };
const FLEX = ['corp', 'runner'].flatMap(side => DEFAULTS.packs[side].slots.find(s => s.slot === 'flex').accepts); // the slots of cards that can fill one
let filters = { ...NONE }; // kept while the app is open

const capital = text => text[0].toUpperCase() + text.slice(1);
const options = (all, list, chosen) => [['', all], ...list].map(([v, label]) => `<option value="${v}" ${String(v) === chosen ? 'selected' : ''}>${label}</option>`).join('');

/** ctx, data: see view.js. -> { node, update } */
export function limitsScreen(ctx, data) {
  const { esc } = ctx;
  const node = build(`<section class="dr-limits">
    <a href="#draft" class="back">← Draft</a>
    <h1>Curated cards</h1>
    <p class="muted">The copy limit is the most copies of a card that the packs of one draft set can have. With 0, it's left out. Draft sets for 7 or more players can have more copies. With <i>Singleton</i>, they have at most 1 copy of each card with a limit above 0.</p>
    <p class="banner" data-part="off"><i>Curated cards</i> is turned off on the Draft page, so these limits aren't used.</p>
    <div class="dr-search"><input type="search" name="q" placeholder="Search titles…" aria-label="Search titles" autocomplete="off" value="${esc(filters.q)}"></div>
    <div class="toolbar">
      <select name="side" aria-label="Side">${options('Both sides', [['corp', 'Corp'], ['runner', 'Runner']], filters.side)}</select>
      <select name="faction" aria-label="Faction"></select>
      <select name="type" aria-label="Type"></select>
      <select name="slot" aria-label="Slot"></select>
      <select name="limit" aria-label="Copy limit">${options('Any limit', [['changed', 'Changed'], [0, 'Not in packs'], ...Array.from({ length: HIGHEST }, (_, i) => [i + 1, `Up to ${i + 1}`])], filters.limit)}</select>
    </div>
    <div class="dr-bar"><span class="muted" role="status" data-part="count"></span><button type="button" data-do="reset-all">Reset all</button></div>
    <div data-part="rows"></div>
  </section>`);
  const part = name => node.querySelector(`[data-part="${name}"]`), field = name => node.querySelector(`[name="${name}"]`);
  let shown = new Set(); // the codes in the list. A changed card stays in it until a filter changes

  /** The cards as they are now: those with a limit to change, by title, with the limit in use as now. */
  function load() {
    const { cards, facts, copies } = data(), { config } = configFrom(ctx.draftConfig(), facts);
    const changed = new Map(config.copies.changed_limits.map(c => [c.code, c.limit]));
    return facts.filter(c => !c.ffg).map(c => {
      const own = copies.get(c.code);
      return { ...c, type: cards[c.code].type, now: changed.get(c.code) ?? c.limit, owned: own ? own.free + own.decks.reduce((n, d) => n + d.n, 0) : 0 };
    }).sort((a, b) => a.title.localeCompare(b.title));
  }

  const inSlot = c => filters.slot === 'econ' ? c.roles.includes('econ') : filters.slot === 'flex' ? FLEX.includes(c.slot) : c.slot === filters.slot;
  const matches = c => (!filters.side || c.side === filters.side) && (!filters.faction || c.faction === filters.faction) && (!filters.type || c.type === filters.type) && (!filters.slot || inSlot(c))
    && (!filters.limit || (filters.limit === 'changed' ? c.now !== c.limit : c.now === +filters.limit)) && ctx.searchKey(c.title).includes(ctx.searchKey(filters.q));

  function rowHtml(c) {
    const slot = `<span class="dr-slotname" style="--sc:${SLOTS[c.slot].color}">${SLOTS[c.slot].name}</span>${c.roles.includes('econ') ? ' <span class="dr-tag">Economy</span>' : ''}`;
    const title = esc(c.title), type = capital(c.type), faction = esc(ctx.factionName(c.faction));
    const step = (by, sign, word) => `<button type="button" data-do="step" data-by="${by}" aria-label="${word} ${title}" ${c.now + by < 0 || c.now + by > HIGHEST ? 'disabled' : ''}>${sign}</button>`;
    return `<tr data-code="${c.code}" class="${c.now ? '' : 'unowned'} ${c.now === c.limit ? '' : 'dr-changed'}">
      <td class="card"><span class="dot" style="--fc:${ctx.factionColor(c.faction)}"></span><button type="button" class="dr-link" data-do="zoom">${title}</button>
        <small class="muted">${type} · ${faction}${c.owned ? ` · own ${c.owned}` : ''}<br>${slot}</small></td>
      <td>${type}</td><td>${faction}</td><td>${slot}</td><td>${c.owned || ''}</td>
      <td><span class="stepper">${step(-1, '−', 'Fewer')}<span class="n">${c.now}</span>${step(1, '+', 'More')}</span>
        ${c.now === c.limit ? '' : `<button type="button" class="dr-reset" data-do="reset" aria-label="Reset ${title} to ${c.limit}">Reset to ${c.limit}</button>`}</td></tr>`;
  }

  function drawCount(all) {
    const changed = all.filter(c => c.now !== c.limit).length;
    part('count').textContent = `${plural(shown.size)} shown · ${changed ? `${changed} changed` : 'none changed'}`;
    node.querySelector('[data-do="reset-all"]').disabled = !changed && !configFrom(ctx.draftConfig(), data().facts).problems.length;
  }
  function draw(all) {
    part('off').hidden = remembered(ctx).limits;
    setHtml(part('rows'), shown.size ? `<table class="list"><thead><tr><th>Card</th><th>Type</th><th>Faction</th><th>Slot</th><th>Owned</th><th>Copy limit</th></tr></thead>
      <tbody>${all.filter(c => shown.has(c.code)).map(rowHtml).join('')}</tbody></table>` : '<p class="empty">No cards match these filters.</p>');
    drawCount(all);
  }

  /** Fills the choices that depend on the side, and lists the cards that match. */
  function filter() {
    const all = load(), ofSide = all.filter(c => !filters.side || c.side === filters.side);
    const factions = [...new Set(ofSide.map(c => c.faction))].map(f => [f, ctx.factionName(f)]);
    // Both sides have a Neutral.
    for (const f of factions) if (!filters.side && f[0].startsWith('neutral-')) f[1] += ` ${capital(f[0].slice(8))}`;
    const types = (filters.side ? TYPES[filters.side] : Object.values(TYPES).flat()).map(t => [t, TYPE_NAMES[t]]);
    const slots = [...[...new Set(filters.side ? SIDE_SLOTS[filters.side] : Object.values(SIDE_SLOTS).flat())].map(s => [s, SLOTS[s].name]), ['econ', 'Economy cards']];
    if (!slots.some(([s]) => s === filters.slot)) filters.slot = '';
    if (!factions.some(([f]) => f === filters.faction)) filters.faction = '';
    if (!types.some(([t]) => t === filters.type)) filters.type = '';
    setHtml(field('faction'), options('Any faction', factions.sort((a, b) => a[1].localeCompare(b[1])).map(([v, l]) => [esc(v), esc(l)]), filters.faction));
    setHtml(field('type'), options('Any type', types, filters.type));
    setHtml(field('slot'), options('Any slot', slots, filters.slot));
    shown = new Set(all.filter(matches).map(c => c.code));
    draw(all);
  }

  /** Changes one card, and draws only its row. */
  function set(row, change, focus) {
    const card = load().find(c => c.code === row.dataset.code);
    ctx.saveDraftConfig(withLimit(ctx.draftConfig(), card, Math.min(HIGHEST, Math.max(0, change(card)))));
    const all = load(), next = document.createElement('tbody');
    next.innerHTML = rowHtml(all.find(c => c.code === card.code));
    const now = next.firstElementChild;
    row.replaceWith(now);
    forgetHtml(part('rows')); // or Reset all would leave the old rows
    drawCount(all);
    (now.querySelector(`${focus}:not(:disabled)`) || now.querySelector('.stepper button:not(:disabled)')).focus({ preventScroll: true });
  }

  node.addEventListener('input', e => { filters[e.target.name] = e.target.value; filter(); });
  node.addEventListener('click', e => {
    const b = e.target.closest('[data-do]'), row = b?.closest('tr'), what = b?.dataset.do;
    if (what === 'zoom') zoom(ctx, data().cards, row.dataset.code);
    if (what === 'step') set(row, c => c.now + +b.dataset.by, `[data-by="${b.dataset.by}"]`);
    if (what === 'reset') set(row, c => c.limit, '[data-by="1"]');
    if (what === 'reset-all' && confirm('Put all copy limits back to their defaults?')) { ctx.saveDraftConfig(withoutLimits(ctx.draftConfig())); filter(); }
  });
  filter();
  return { node, update: () => draw(load()) };
}
