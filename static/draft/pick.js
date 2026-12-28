// The pick screen: the face-up cards, whose turn it is, and what each player has so far. It only draws a state and
// hands over the pick that was made; saving it, or sending it to another device, is up to the caller.
import { tally } from './lists.js';
import { plural } from './page.js';
import { currentTurn, openSlots, packSlots, firstOf, poolOf, LINES } from './rules.js';
import { statsFor, byType, TYPE_NAMES, POINTS_NEEDED } from './pools.js';

const KINDS = { corp: 'Corp grid', runner: 'Runner grid' };
export const SIDE_NAMES = { corp: 'Corp', runner: 'Runner' };
const sameLine = (a, b) => !!a && !!b && a.line === b.line && a.index === b.index;
const ARROWS = { row: '▶', col: '▼' };
// Taking needs a second tap. One this soon after the first is a double tap, not a decision.
export const DOUBLE_TAP = 350;
const lineName = l => `${l.line === 'row' ? 'row' : 'column'} ${l.index + 1}`;

/**
 * Draws the screen into el. ctx: { esc, imgUrl, imgLarge }. d: { state, cards, players: [{ name }] }, and in an online draft also
 * me: the player on this device, whose name is "You", random: the service picks for them, and sent: a pick is on its way already. Without me, both use this device.
 * The first tap selects, a second one on the same place takes; onPick(pick) is then called, once.
 * -> { pause }: pause(true) while there's no connection. Then you can still select, but not take.
 */
export function showPick(el, ctx, d, onPick) {
  const { esc } = ctx, { state, cards, players, me, random } = d;
  const turn = currentTurn(state), stage = state.stages[state.stage], isGrid = turn.type === 'grid';
  // whose cards are shown below, and whether you can only watch
  const own = me ?? turn.player, watch = own !== turn.player || !!random;
  const name = p => esc(players[p].name);
  const same = state.stages.filter(s => s.kind === stage.kind), nth = same.indexOf(stage) + 1;
  const kind = !isGrid ? `Agenda pack, round ${turn.round} of ${turn.rounds}` : KINDS[stage.kind] + (same.length > 1 ? ` ${nth} of ${same.length}` : '');
  const points = poolOf(state, own).reduce((n, c) => n + (cards[c].points || 0), 0);
  const about = !isGrid ? `Agenda points ${points}/${POINTS_NEEDED}` : state.turn === 0 ? 'first pick' : `${name(firstOf(state))} picked first`;
  // Of the passed packs only the one this player holds, what is left of it first.
  const shown = isGrid ? stage.cards.map((_, i) => i) : packSlots(stage, turn.pack).sort((a, b) => (state.owners[a] !== null) - (state.owners[b] !== null) || a - b);
  const last = state.picks.at(-1);
  let line = null, slots = [], side = stage.kind === 'runner' ? 'runner' : 'corp';

  const slotHtml = i => {
    const code = stage.cards[i], c = cards[code], owner = state.owners[i], taken = owner !== null;
    return `<div class="dr-slot ${taken ? `taken p${owner}` : ''}" data-slot="${i}" ${isGrid ? `style="grid-area:${Math.floor(i / 3) + 2}/${i % 3 + 2}"` : ''}>
      ${cardButtons(ctx, code, c, { pick: !isGrid && !watch, sizes: isGrid ? GRID_SIZES : PACK_SIZES, lazy: !isGrid, i, owner: taken ? name(owner) : '' })}
    </div>`;
  };
  const handle = l => `<button class="dr-line ${l.line}" data-do="line" data-line="${l.line}" data-index="${l.index}" aria-label="Select ${lineName(l)}" aria-pressed="false"
    style="grid-area:${l.line === 'row' ? `${l.index + 2}/1` : `1/${l.index + 2}`}" ${openSlots(state, l).length && !watch ? '' : 'disabled'}>${ARROWS[l.line]}</button>`;

  el.innerHTML = `
  <section class="dr-pick p${turn.player}">
    <div class="dr-turn" role="status">
      <div>${me === undefined ? `<b>${name(turn.player)}</b> picks` : turn.player === me ? '<b>Your turn:</b> pick' : `<b>${name(turn.player)}</b> is picking`} ${isGrid ? 'a row or column' : turn.count === 1 ? '1 agenda' : `${turn.count} agendas`}</div>
      <small>${kind} · ${about}</small>
      <p class="dr-hint"></p>
    </div>
    ${last ? `<p class="dr-last muted">${name(last.player)} took ${last.cards.map(c => esc(cards[c].title)).join(', ')}.</p>` : ''}
    <div class="${isGrid ? 'dr-grid' : 'dr-pack'}">
      ${isGrid ? LINES.map(handle).join('') : ''}${shown.map(slotHtml).join('')}
    </div>
    <div class="dr-sofar"></div>
  </section>`;

  let paused = false, sent = !!d.sent, selected = 0;
  const mark = () => {
    const on = isGrid ? (line ? openSlots(state, line) : []) : slots, ready = isGrid ? on.length > 0 : on.length === turn.count;
    for (const s of el.querySelectorAll('.dr-slot')) {
      const is = on.includes(+s.dataset.slot);
      s.classList.toggle('on', is);
      if (isGrid || watch || s.classList.contains('taken')) continue;
      const title = cards[stage.cards[+s.dataset.slot]].title, card = s.querySelector('.dr-card');
      card.setAttribute('aria-pressed', is);
      card.setAttribute('aria-label', is && ready ? `${title}: take` : title);
      s.querySelector('.dr-take').textContent = !is ? '' : !ready ? '1 more' : turn.count === 1 ? '✓ Take' : '✓ Take both';
    }
    for (const b of el.querySelectorAll('.dr-line')) {
      const l = { line: b.dataset.line, index: +b.dataset.index }, is = sameLine(line, l);
      b.classList.toggle('on', is);
      b.setAttribute('aria-pressed', is);
      b.setAttribute('aria-label', `${is ? 'Take' : 'Select'} ${lineName(l)}`);
      b.textContent = is ? '✓' : ARROWS[l.line];
    }
    // Always one line, so that nothing moves between the two taps.
    el.querySelector('.dr-hint').textContent = sent && me !== undefined ? 'Sending your pick…' : watch ? 'Tap a card to enlarge it' : paused && ready ? 'You can take these when you\'re connected again' : isGrid
      ? ready ? `Tap ✓ to take these ${on.length} cards` : 'Tap an arrow to select, tap it again to take'
      : ready ? `Tap ${turn.count === 1 ? 'it' : 'either one'} again to take ${turn.count === 1 ? 'it' : 'both'}`
        : on.length ? 'Select 1 more' : `Select ${turn.count}, then tap again to take`;
  };
  // Only the cards of the player who is picking, or your own.
  const sofar = () => {
    const box = el.querySelector('.dr-sofar');
    const sides = `<div class="seg" role="group" aria-label="Side">${['corp', 'runner'].map(s => `<button data-do="side" data-side="${s}" class="${s === side ? 'on' : ''}" aria-pressed="${s === side}">${SIDE_NAMES[s]}</button>`).join('')}</div>`;
    box.innerHTML = poolHtml(ctx, { codes: poolOf(state, own), cards, name: players[own].name, p: own }, side, { list: typeList(ctx), extra: sides });
  };
  mark();
  sofar();

  const take = (e, pick) => {
    if (sent || paused || e.timeStamp - selected < DOUBLE_TAP) return;
    sent = true;
    mark();
    onPick({ player: turn.player, ...pick });
  };
  const acts = {
    line: (b, e) => {
      const l = { line: b.dataset.line, index: +b.dataset.index };
      if (sameLine(line, l)) return take(e, line);
      line = l;
      selected = e.timeStamp;
      mark();
    },
    slot: (b, e) => {
      const i = +b.dataset.i, has = slots.includes(i);
      if (has && slots.length === turn.count) return take(e, { slots });
      slots = has ? slots.filter(x => x !== i) : [...slots, i].slice(-turn.count); // one too many replaces the oldest
      selected = e.timeStamp;
      mark();
    },
    side: b => { side = b.dataset.side; sofar(); },
    zoom: b => zoom(ctx, cards, b.dataset.code),
  };
  el.firstElementChild.addEventListener('click', e => {
    const b = e.target.closest('[data-do]');
    if (b && !b.disabled) acts[b.dataset.do]?.(b, e);
  });
  smallerOnError(el.firstElementChild);
  // Have the next cards ready by the time they're shown.
  const next = state.stages[state.stage + 1];
  const soon = !next ? [] : next.type === 'passed' ? packSlots(next, firstOf(state, state.stage + 1)).map(i => next.cards[i]) : next.cards;
  for (const c of soon.slice(0, 9)) {
    const i = new Image();
    Object.assign(i, { crossOrigin: 'anonymous', sizes: GRID_SIZES, srcset: srcset(ctx, c) });
  }
  return { pause(on) { if (paused !== on) { paused = on; mark(); } } };
}

const ZOOM = '<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true"><circle cx="10" cy="10" r="6" fill="none" stroke="currentColor" stroke-width="2.5"/><path d="M15 15l6 6" stroke="currentColor" stroke-width="2.5"/></svg>';

// How wide a card is shown, for the browser to choose an image that is sharp on its screen.
const GRID_SIZES = '(max-width: 640px) 28vw, 200px', PACK_SIZES = '(max-width: 640px) 30vw, 135px';
const srcset = (ctx, code) => `${ctx.imgUrl(code, 'large')} 300w, ${ctx.imgLarge(code)} 750w`;

// The title sits under the image, and shows while it loads or if it can't be loaded.
const cardFace = (ctx, code, c, sizes, lazy) => `<span class="ph">${ctx.esc(c.title)}</span><img ${lazy ? 'loading="lazy"' : ''} crossorigin="anonymous"
  sizes="${sizes}" srcset="${srcset(ctx, code)}" src="${ctx.imgUrl(code, 'large')}" alt="">`;

/** A card to tap: to pick it, with a button to enlarge it, or only to enlarge it. owner: who took it already. i: its place, if that's needed. */
export const cardButtons = (ctx, code, c, { pick, sizes, lazy = true, i = '', owner = '' }) => {
  const title = ctx.esc(c.title), face = cardFace(ctx, code, c, sizes, lazy), taken = owner ? `<span class="dr-owner">${owner}</span>` : '';
  if (!pick) return `<button class="dr-card" data-do="zoom" data-code="${code}" aria-label="Enlarge ${title}">${face}</button>${taken}`;
  return `<button class="dr-card" data-do="slot" data-i="${i}" aria-pressed="false" aria-label="${title}" ${owner ? 'disabled' : ''}>${face}</button>
    ${taken || '<span class="dr-take" aria-hidden="true"></span>'}<button class="dr-zoom" data-do="zoom" data-code="${code}" aria-label="Enlarge ${title}">${ZOOM}</button>`;
};

// Older cards have no 750 px image: those fall back to the 300 px one.
export const smallerOnError = box => box.addEventListener('error', e => {
  if (e.target.tagName !== 'IMG' || !e.target.srcset) return;
  e.target.removeAttribute('srcset');
  e.target.classList.remove('broken');
}, true);

/**
 * One player's cards and stats for a side. pool: { codes, cards, name, p }, with p for the colour. list(codes, cards, side) gives the HTML of the
 * cards. extra: buttons beside the heading.
 */
export function poolHtml(ctx, { codes: all, cards, name, p }, side, { list, extra = '' }) {
  const { esc } = ctx, codes = all.filter(c => cards[c].side === side), st = statsFor(codes, cards, side);
  return `<section class="dr-pool p${p}">
    <div class="dr-pool-head"><h3>${esc(name)}: ${SIDE_NAMES[side]} <span class="muted">${plural(codes.length)}</span></h3>${extra}</div>
    <div class="dr-stats">${st.roles.map(r => `<span class="${r.need && r.n >= r.need ? 'ok' : ''}"><b>${r.n}${r.need ? `<small>/${r.need}</small>` : ''}</b>${r.label}</span>`).join('')}</div>
    <p class="muted dr-types">${st.types.map(t => `${t.label} ${t.n}`).join(' · ')}</p>
    ${codes.length ? list(codes, cards, side) : '<p class="muted">No cards yet.</p>'}
  </section>`;
}

export const typeList = ({ esc }) => (codes, cards, side) => byType(codes, cards, side).map(g => `<div class="dr-type"><span class="muted">${TYPE_NAMES[g.type]}</span> ${g.cards.map(c =>
  `<button data-do="zoom" data-code="${c.code}">${c.n > 1 ? c.n + '× ' : ''}${esc(c.title)}</button>`).join('')}</div>`).join('');

/** The cards by set and in card number order, to fetch them from a collection. ctx.bySet comes from the app. */
export const setList = ({ esc, bySet }) => (codes, cards) => {
  const count = tally(codes);
  return bySet([...count.keys()]).map(g => `<h4>${g.icon}${esc(g.name)} <span class="muted">${plural(g.cards.reduce((n, c) => n + count.get(c.code), 0))}</span></h4>
    <ul class="dr-fetch">${g.cards.map(c => `<li><span class="dr-no">${c.number}</span><button data-do="zoom" data-code="${c.code}">${esc(cards[c.code].title)}</button>
      ${c.also.length ? `<small class="muted">or ${c.also.map(a => `${a.icon}${esc(a.name)} ${a.number}`).join(', ')}</small>` : ''}<b>${count.get(c.code)}×</b></li>`).join('')}</ul>`).join('');
};

/** Shows a card large enough to read. */
export function zoom(ctx, cards, code) {
  const box = document.createElement('dialog');
  box.className = 'dr-big';
  box.setAttribute('aria-label', cards[code].title);
  box.innerHTML = `<div>${cardFace(ctx, code, cards[code], '420px')}</div><button>Close</button>`;
  box.addEventListener('click', () => box.close());
  // Leaving the page, e.g. with the back button, closes it too.
  const close = () => box.close();
  window.addEventListener('hashchange', close);
  box.addEventListener('close', () => { window.removeEventListener('hashchange', close); box.remove(); });
  smallerOnError(box);
  document.body.append(box);
  box.showModal();
}
