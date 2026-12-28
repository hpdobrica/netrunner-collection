// The pick screen of an online draft with normal packs: the pack in front of you, what you have so far, and who has packs waiting.
// It only draws a view and hands over the pick that was made. The one for grid drafts is in pick.js.
import { plural } from './page.js';
import { cardButtons, DOUBLE_TAP, poolHtml, SIDE_NAMES, smallerOnError, typeList, zoom } from './pick.js';
import { POINTS_NEEDED } from './pools.js';

const SIZE = 15;
const KIND_NAMES = { corp: 'Corp pack', agenda: 'Agenda pack', runner: 'Runner pack' };

/** Which pack of its kind a round is: "Corp pack 2 of 3". game: from a view, see service/normal.js. */
export function roundName({ round, kinds }) {
  const kind = kinds[round - 1], same = kinds.flatMap((k, i) => k === kind ? [i + 1] : []);
  return KIND_NAMES[kind] + (same.length > 1 ? ` ${same.indexOf(round) + 1} of ${same.length}` : '');
}

/** The seat that passes its packs to this one, and the one that gets them from it. Seats are counted from 0. */
export function neighbours({ left, waiting: { length: n } }, seat) {
  const next = (seat + 1) % n, before = (seat + n - 1) % n;
  return left ? { from: before, to: next } : { from: next, to: before };
}

/** What's going on when no pack is in front of you. */
function waitingText(view, seat) {
  const { game, players } = view, n = game.picks.length;
  if (n === SIZE * game.rounds) return '<b>That was your last pick.</b> The others are still picking';
  if (players[seat].random) return '<b>The service picks for you</b>';
  if (n && n % SIZE === 0) return '<b>This round is done for you.</b> The others are still picking';
  return `<b>Waiting for a pack</b> from ${players[neighbours(game, seat).from].name}`;
}

/**
 * Draws the screen into el. d: { view, seat, codes, cards, sent }: the view with the players' names ready for HTML, your seat, counted from 0, and all your
 * cards, the starter pack included. sent: a pick is on its way already. A tap selects a card, a second one takes it; onPick({ card }) is then called, once.
 * -> { pause, update }: pause(true) while there's no connection, and update(view) for what others do.
 */
export function showPack(el, ctx, { view, seat, codes, cards, sent = false }, onPick) {
  const { game } = view, { esc } = ctx, { pack } = game, kind = game.kinds[game.round - 1], watch = view.players[seat].random;
  const n = Math.min(game.picks.length - (game.round - 1) * SIZE + 1, SIZE), points = codes.reduce((k, c) => k + (cards[c].points || 0), 0);
  let chosen = null, side = kind === 'runner' ? 'runner' : 'corp', paused = false, selected = 0;

  el.innerHTML = `
  <section class="dr-pick p0">
    <div class="dr-turn" role="status">
      <div>${pack ? '<b>Your pack:</b> pick 1 card' : waitingText(view, seat)}</div>
      <small>${roundName(game)} · ${pack ? `pick ${n} of ${SIZE}` : `round ${game.round} of ${game.rounds}`}${kind === 'agenda' ? ` · Agenda points ${points}/${POINTS_NEEDED}` : ''}<span data-part="more"></span></small>
      <p class="dr-hint"></p>
    </div>
    ${pack ? `<div class="dr-pack">${pack.map(code => `<div class="dr-slot" data-code="${code}">${cardButtons(ctx, code, cards[code], { pick: true, sizes: PACK_SIZES })}</div>`).join('')}</div>` : ''}
    <div class="dr-table"></div>
    <div class="dr-sofar"></div>
  </section>`;
  const hint = el.querySelector('.dr-hint'), table = el.querySelector('.dr-table'), sofar = el.querySelector('.dr-sofar');

  function mark() {
    for (const s of el.querySelectorAll('.dr-slot')) {
      const is = s.dataset.code === chosen, card = s.querySelector('.dr-card'), { title } = cards[s.dataset.code];
      s.classList.toggle('on', is);
      card.setAttribute('aria-pressed', is);
      card.setAttribute('aria-label', is ? `${title}: take` : title);
      s.querySelector('.dr-take').textContent = is ? '✓ Take' : '';
    }
    // Always one line, so that nothing moves between the two taps.
    hint.textContent = !pack ? game.picks.length < SIZE * game.rounds && !watch ? 'The next pack appears here by itself' : '' : sent ? 'Sending your pick…' : !chosen ? 'Tap a card to select it, tap it again to take it'
      : paused ? 'You can take it when you\'re connected again' : 'Tap it again to take it';
  }
  function pool() {
    const sides = `<div class="seg" role="group" aria-label="Side">${['corp', 'runner'].map(s => `<button data-do="side" data-side="${s}" class="${s === side ? 'on' : ''}" aria-pressed="${s === side}">${SIDE_NAMES[s]}</button>`).join('')}</div>`;
    sofar.innerHTML = poolHtml(ctx, { codes, cards, name: 'You', p: 0 }, side, { list: typeList(ctx), extra: sides });
  }
  /** What everyone is doing, by seat. The most packs wait at whoever holds up the table. */
  function update(now) {
    const { players, game: g } = now, { to } = neighbours(g, seat), more = g.waiting[seat] - 1;
    el.querySelector('[data-part="more"]').textContent = more > 0 ? ` · ${more} more waiting` : '';
    const doing = (p, k) => p.random ? 'random picks' : k > 1 ? `<b>${plural(k, 'pack')}</b>` : k ? 'picking' : 'waiting';
    table.innerHTML = `<h3>Table</h3><p class="muted small">You pass to ${players[to].name} in this round.</p>
      <ol>${players.map((p, i) => `<li class="${i === seat ? 'you' : ''}"><span>${i === seat ? 'You' : p.name}</span> <small>${doing(p, g.waiting[i])}${p.away ? ', away' : p.connected || i === seat ? '' : ', not connected'}</small></li>`).join('')}</ol>`;
  }

  const acts = {
    slot: (b, e) => {
      const { code } = b.closest('.dr-slot').dataset;
      if (sent || watch) return;
      if (code !== chosen) { chosen = code; selected = e.timeStamp; return mark(); }
      if (paused || e.timeStamp - selected < DOUBLE_TAP) return;
      sent = true;
      mark();
      onPick({ card: code });
    },
    side: b => { ({ side } = b.dataset); pool(); },
    zoom: b => zoom(ctx, cards, b.dataset.code),
  };
  el.firstElementChild.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b) acts[b.dataset.do]?.(b, e); });
  smallerOnError(el.firstElementChild);
  mark();
  pool();
  update(view);
  return { update, pause(on) { if (paused !== on) { paused = on; mark(); } } };
}
const PACK_SIZES = '(max-width: 640px) 30vw, 135px';
