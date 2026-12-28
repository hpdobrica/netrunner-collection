// The screens of an online draft: joining, waiting for the players, picking, and what's shown when it's over. What they show comes from the
// service, see online.js. Everything in a view was written by others, so names go through esc().
import { codeFrom, codeText, NAME_LENGTH, nameFrom } from './names.js';
import * as online from './online.js';
import { showPack } from './pack.js';
import { build, copy, plural, setHtml } from './page.js';
import { showPick } from './pick.js';

const NAME = 'draftName'; // the name you used last, on this device
export const lastName = ctx => { const name = ctx.store.get(NAME); return typeof name === 'string' ? nameFrom(name) : ''; };
export const keepName = (ctx, name) => ctx.store.set(NAME, name);

const linkTo = code => `${location.origin}${location.pathname}#draft/join/${code}`;

/** The state of a running online grid draft for rules.js. */
const stateOf = ({ view, starter }) => ({ ...view.game, starter });
/** The players for the pick and finished screens. "You took…", "You picked first" */
export const playersIn = view => view.players.map(p => ({ name: p.no === view.you ? 'You' : p.name }));

const PROBLEMS = {
  noDraft: 'There\'s no draft with this code. Check the code, or ask the host whether the draft is over.',
  closed: 'This draft is closed to new players. Ask the host to open it.',
  full: 'Every seat in this draft is taken.',
  removed: 'The host removed you from this draft.',
};
const UNAVAILABLE = 'Online drafting isn\'t available right now.', EITHER = 'Either the draft service isn\'t available, or you\'re offline.';
const UNREACHABLE = `${UNAVAILABLE} ${EITHER}`;

/** What went wrong when starting a draft, or why none can be started now. a: from start() in online.js or checkService(). */
export function startProblem(a) {
  if (a.problem === 'offline') return `${UNAVAILABLE} You're offline.`;
  if (a.problem === 'wait') return `${UNAVAILABLE} Too many drafts were started from here or by everyone today. Try again in ${a.wait > 5400 ? `${Math.ceil(a.wait / 3600)} hours` : plural(Math.ceil(a.wait / 60), 'minute')}.`;
  if (a.problem === 'invalid') return `The draft service can't use this draft set: ${a.why}`;
  if (a.problem === 'storage') return `The draft could not be saved on this device, so it wasn't started: ${a.why}`;
  return a.problem === 'off' ? `${UNAVAILABLE} New drafts are switched off for now.` : UNREACHABLE;
}

/** The page to show for the online draft, or null if there's none: [key, draw, whether to scroll up]. finished: draws the finished screen. */
export function onlineScreen(ctx, data, finished) {
  const r = online.current(), { state, why } = online.link();
  if (!r?.code) return null;
  const id = `online/${r.code}`;
  if (r.joining) return [`join/${r.code}`, () => joinScreen(ctx, r.code)];
  if (r.over && r.over !== 'finished') return [`${id}/${r.over}`, () => overScreen(ctx, r)];
  if (r.over || r.view?.phase === 'finished') return [`${id}/done`, finished, true];
  if (state === 'stopped' && why === 'elsewhere') return [`${id}/elsewhere`, () => elsewhereScreen()];
  if (!r.view) return [`${id}/connecting`, () => connectingScreen(ctx, r)];
  if (r.view.phase !== 'drafting') return [`${id}/waiting`, () => waitingScreen(ctx, r.code)];
  const { game } = r.view, me = online.seatOf(r.view), mine = online.canPick(r.view);
  // Drawn again only when something about the pick changed, or a selection would be lost. tries: after a refused pick it's drawn again too.
  const pick = `${id}/pick/${game.picks.length}/${r.view.players[me].random}/${mine}`, { pending } = online.link();
  if (pick !== tried.pick) tried = { pick, tries: 0, pending: false };
  if (tried.pending && !pending) tried.tries++;
  tried.pending = pending;
  return [`${pick}/${tried.tries}`, () => pickScreen(ctx, data, r), mine && !online.isPanelOpen()];
}
let tried = {};

/* ---------- parts ---------- */

/** Says that the connection is lost, if it is. */
function connectionHtml() {
  const { state, failed } = online.link();
  if (state === 'open' || (state === 'connecting' && failed < 2)) return '';
  return `<p class="banner borrow" role="status"><b>Not connected.</b> ${failed < 4 ? 'Connecting again…' : `${EITHER} The app keeps trying, and the draft goes on when you're connected again.`}</p>`;
}

const statusOf = (p, view) => [p.no === view.you && 'you', p.no === view.host && 'host', view.phase !== 'finished' && !p.connected && 'not connected', p.away && 'away',
  p.random && view.phase !== 'finished' && 'random picks', view.phase === 'finished' && (p.saved ? 'has their cards' : 'doesn\'t have their cards yet')].filter(Boolean).join(', ');

/** The players and what the host can do with each. */
function playersHtml({ esc }, view, buttons) {
  return `<ul class="dr-seats">${view.players.map(p => `<li class="${p.name === null ? 'muted' : ''}"><span>${p.name === null ? 'Empty seat' : `<b>${esc(p.name)}</b> <small class="muted">${statusOf(p, view)}</small>`}</span>
    ${buttons && p.no !== view.you ? buttons(p) : ''}</li>`).join('')}</ul>`;
}
const isHost = view => view.host === view.you;
/** A player's name, or null for an empty seat. */
const nameOf = (view, no) => view.players.find(p => p.no === no)?.name ?? null;
const randomButton = p => p.away ? `<button data-do="random" data-no="${p.no}">Turn on random picks</button>` : '';

/** What the buttons of all these screens do. */
function actions(ctx) {
  const view = () => online.current().view;
  return {
    start: () => online.say('start'),
    close: () => online.say('close'),
    open: () => online.say('open'),
    continue: () => online.say('continue'),
    remove: b => {
      const player = +b.dataset.no;
      const name = nameOf(view(), player);
      if (confirm(name === null ? 'Remove this empty seat? Its packs aren\'t used then. This can\'t be undone.' : `Remove ${name}? The draft is then closed to new players.`)) online.say('remove', { player });
    },
    random: b => {
      const player = +b.dataset.no;
      if (confirm(`Turn on random picks for ${nameOf(view(), player)}? The service then picks random cards for them, until they come back and tap Continue picking.`)) online.say('random', { player });
    },
    end: () => {
      const missing = view().phase === 'finished' ? view().players.filter(p => !p.saved).map(p => p.name) : [];
      const what = missing.length ? `${missing.join(' and ')} ${missing.length === 1 ? 'doesn\'t' : 'don\'t'} have their cards on their device yet, and would lose them.` : 'It\'s deleted for everyone, with all picks.';
      if (confirm(`End this draft? ${what}`)) online.say('end');
    },
    leave: () => {
      const r = online.current(), running = r?.view && r.view.phase !== 'finished' && !r.over;
      if (running && !confirm(`Leave this draft? ${isHost(r.view) ? 'It goes on without you. To delete it for everyone, end it instead.' : 'The others can go on without you.'}\n\nTo come back, enter the code ${codeText(r.code)} on this device again.`)) return;
      online.leave();
    },
    'leave-over': () => online.leave(),
    here: () => online.useHere(),
    'copy-link': () => copy(ctx, 'Link to the draft', linkTo(online.current().code)),
    share: () => navigator.share({ title: 'Netrunner draft', text: `Join my draft with the code ${codeText(online.current().code)}`, url: linkTo(online.current().code) }).catch(() => {}),
  };
}
function listen(node, ctx) {
  const acts = actions(ctx);
  node.addEventListener('click', e => { const b = e.target.closest('[data-do]'); if (b && !b.disabled) acts[b.dataset.do]?.(b); });
}

/** The host panel during and after the draft, closed at first. keep: open if it was open before. -> { node, update } */
export function hostPanel(ctx, keep = false) {
  const node = build('<details class="dr-part dr-host"><summary>Host panel</summary><div></div></details>');
  // The next pick is a new screen, but the panel stays as it was.
  node.open = keep && online.isPanelOpen();
  online.setPanelOpen(node.open);
  node.addEventListener('toggle', () => { const was = online.isPanelOpen(); online.setPanelOpen(node.open); if (node.open && !was && online.current()?.view.phase === 'drafting') online.say('look'); });
  listen(node, ctx);
  return { node, update() {
    const { view, over } = online.current();
    node.hidden = !isHost(view) || !!over;
    if (!node.hidden) setHtml(node.lastElementChild, `${playersHtml(ctx, view, randomButton)}<p class="row"><button class="danger" data-do="end">End draft</button></p>`);
  } };
}

/* ---------- joining ---------- */

/** The page to join a draft. text: the code from the link, or ''. */
export function joinScreen(ctx, text) {
  const { esc } = ctx, linked = codeFrom(text);
  // The browser on an iPhone and the app on its Home Screen don't share what they store.
  const inBrowser = /iPhone|iPad/.test(navigator.userAgent) && !matchMedia('(display-mode: standalone)').matches;
  const node = build(`<form class="dr-setup"><h1>Join an online draft</h1>
    <label class="dr-seed">Draft code<input type="text" name="code" maxlength="20" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="k7mf-2xqp" value="${linked ? codeText(linked) : ''}"></label>
    <label class="dr-seed">Your name<input type="text" name="name" maxlength="${NAME_LENGTH}" autocomplete="off" value="${esc(lastName(ctx))}"><small>The other players see it.</small></label>
    <p class="muted">${PRIVACY}</p>
    ${inBrowser ? '<p class="banner">Do you have this app on your Home Screen? Then open it there, and enter the code on its Draft tab.</p>' : ''}
    <div data-part="problem"></div>
    <p class="row"><button class="primary">Join</button> <button type="button" data-do="cancel">Cancel</button></p></form>`);
  const { code, name } = node.elements, part = node.querySelector('[data-part="problem"]'), button = node.querySelector('.primary');
  let problem = '', waiting = false; // you pressed Join here, and the service hasn't answered yet
  function update() {
    const r = online.current(), joining = !!r?.joining, refused = online.refusal();
    // You're in: on to the draft, also when you typed the code. If you're on another tab of the app by now, it waits until you're back.
    if (waiting && !joining && !refused && r?.view) { if (node.isConnected) location.replace('#draft'); return; }
    waiting = joining;
    for (const el of [code, name, button]) el.disabled = joining;
    button.textContent = joining ? 'Joining…' : 'Join';
    const text = problem || (joining ? online.link().failed > 1 ? `${UNREACHABLE} The app keeps trying.` : '' : refused && refused.code === codeFrom(code.value) ? PROBLEMS[refused.why] : '');
    setHtml(part, text ? `<p class="banner print" role="alert">${esc(text)}</p>` : '');
  }
  node.addEventListener('input', () => { problem = ''; update(); });
  node.addEventListener('submit', async e => {
    e.preventDefault();
    const wanted = codeFrom(code.value), you = nameFrom(name.value), r = online.current();
    problem = !wanted ? 'A draft code has 8 letters and digits, such as k7mf-2xqp.' : !you ? 'Enter your name.' : '';
    if (problem) return update();
    // Joining a finished draft again would delete its cards here, and the service has deleted them too.
    if (r?.code === wanted && online.isHere(r)) { location.hash = '#draft'; return; }
    if (r?.code && r.code !== wanted && !confirm(r.over || r.view?.phase === 'finished' ? 'Join this draft? Your last online draft is then closed. If you didn\'t save it, its cards are deleted from this device.'
      : `You're still in the draft ${codeText(r.code)}. Leave it and join this one?`)) return;
    keepName(ctx, you);
    try { await online.joinDraft(wanted, you); } catch (err) { problem = `The draft could not be saved on this device, so you didn't join: ${err.message}`; update(); }
  });
  node.querySelector('[data-do="cancel"]').addEventListener('click', async () => {
    if (online.current()?.joining) await online.leave();
    location.hash = '#draft';
  });
  return { node, update };
}
export const PRIVACY = 'Names and picks go through the draft service of this app, which deletes them after the draft.';

/* ---------- waiting for the players ---------- */

function connectingScreen(ctx, r) {
  const node = build(`<section class="dr-set"><h1>Online draft</h1><p class="loading">Connecting to the draft ${codeText(r.code)}…</p><div data-part="connection"></div>
    <p><button class="danger" data-do="leave">Leave draft</button></p></section>`);
  listen(node, ctx);
  return { node, update: () => setHtml(node.querySelector('[data-part="connection"]'), connectionHtml()) };
}

/** Whether empty seats can be removed: a grid draft always has 2 players, and any other at least 2. */
const canShrink = view => view.type !== 'grid' && view.players.length > 2;

function waitingScreen(ctx, code) {
  const node = build(`<section class="dr-set"><div class="dr-head"><h1>Online draft</h1><div data-part="out"></div></div>
    <div data-part="connection"></div>
    <section class="dr-part"><h2>Draft code</h2><p class="dr-code">${codeText(code)}</p>
      <p class="muted" data-part="share">Send the link to the other ${online.current().view.type === 'grid' ? 'player' : 'players'}, or let them enter the code: Draft tab, Join an online draft. Whoever has it can join, so only share it with them.</p>
      <p class="row"><button data-do="copy-link">Copy link</button>${navigator.share ? ' <button data-do="share">Share…</button>' : ''}</p></section>
    <section class="dr-part"><h2 data-part="count"></h2><div data-part="players"></div><div data-part="host"></div></section></section>`);
  const part = name => node.querySelector(`[data-part="${name}"]`);
  listen(node, ctx);
  function update() {
    const { view } = online.current(), host = isHost(view), empty = view.players.filter(p => p.name === null).length, offline = online.link().state !== 'open';
    part('share').hidden = !host;
    setHtml(part('connection'), connectionHtml());
    setHtml(part('out'), host ? '<button class="danger" data-do="end">End draft</button>' : '<button class="danger" data-do="leave">Leave draft</button>');
    part('count').textContent = view.type === 'grid' ? 'Players' : `Players: ${view.players.length - empty} of ${view.players.length}`;
    setHtml(part('players'), playersHtml(ctx, view, host && (p => p.name !== null ? `<button data-do="remove" data-no="${p.no}">Remove</button>` : canShrink(view) ? `<button data-do="remove" data-no="${p.no}">Remove seat</button>` : '')));
    setHtml(part('host'), `<p class="muted" role="status">${empty ? `Waiting for ${empty === 1 ? 'another player' : `${empty} players`}.` : host ? 'Everyone is here.' : `Waiting for ${ctx.esc(nameOf(view, view.host))} to start the draft.`}
      ${view.phase === 'closed' ? 'The draft is closed to new players.' : ''}</p>
      ${host ? `<p class="row"><button class="primary" data-do="start" ${empty || offline ? 'disabled' : ''}>Start draft</button>
        ${view.phase === 'open' ? '<button data-do="close">Close to new players</button>' : '<button data-do="open">Open to new players</button>'}</p>
        <p class="muted small">The seats are shuffled when the draft starts, which decides ${view.type === 'grid' ? 'who picks first' : 'who passes to whom'}.${empty && canShrink(view) ? ' It can start once every seat is taken, so remove the seats you don\'t need.' : ''}</p>` : ''}`);
  }
  return { node, update };
}

/* ---------- picking ---------- */

function pickScreen(ctx, data, r) {
  const { esc } = ctx, node = build(`<div><div data-part="notes" class="dr-notes"></div><div></div><p class="dr-foot"><button class="danger" data-do="leave">Leave draft</button></p></div>`);
  const notes = node.firstElementChild, panel = hostPanel(ctx, true), me = online.seatOf(r.view), isGrid = r.view.type === 'grid';
  node.lastElementChild.before(panel.node);
  const box = notes.nextElementSibling, { cards } = data();
  const send = ({ player, ...take }) => { online.pick(take); online.link().pending || ctx.toast('Not connected. Try again in a moment.'); };
  // showPack puts names in as they are.
  const safe = view => ({ ...view, players: view.players.map(p => ({ ...p, name: esc(p.name) })) });
  const screen = isGrid ? showPick(box, ctx, { state: stateOf(r), cards, players: playersIn(r.view), me, random: r.view.players[me].random, sent: online.link().pending }, send)
    : showPack(box, ctx, { view: safe(r.view), seat: me, codes: online.poolsIn(r)[0].codes, cards, sent: online.link().pending }, send);
  listen(notes, ctx);
  listen(node.lastElementChild, ctx);

  function notesHtml({ view }) {
    const you = view.players[me], others = view.players.filter(p => p.no !== view.you), out = [connectionHtml()];
    if (you.random && !online.isComplete(view)) {
      out.push(`<div class="banner borrow"><b>Random picks are on for you.</b> The service picks for you, because you were away.
        ${view.continues > 0 ? `<span class="row"><button class="primary" data-do="continue">Continue picking</button></span>` : 'You came back too often to end them again, so you can only watch.'}</div>`);
    }
    for (const p of others) {
      const name = `<b>${esc(p.name)}</b>`;
      // With normal packs, the list of the table shows the other cases.
      if (p.random && isGrid) out.push(`<p class="banner">${name} has random picks, until they come back and continue.</p>`);
      else if (p.away) out.push(`<div class="banner borrow">${name} has been away for 5 minutes. ${isHost(view) ? `<span class="row">${randomButton(p)}</span>` : 'The host can turn on random picks for them.'}</div>`);
      else if (!p.connected && isGrid) out.push(`<p class="banner">${name} isn't connected right now.</p>`);
    }
    return out.join('');
  }
  function update() {
    const now = online.current();
    // Without a connection we don't know about the others.
    setHtml(notes, online.link().state === 'open' ? notesHtml(now) : connectionHtml());
    screen.pause(online.link().state !== 'open');
    screen.update?.(safe(now.view));
    panel.update();
  }
  return { node, update };
}

/* ---------- no draft any more ---------- */

function elsewhereScreen() {
  const node = build(`<section class="dr-set"><h1>This draft is open somewhere else</h1><p>You opened it in another tab or window, so it stopped here.</p>
    <p><button class="primary">Use it here</button></p></section>`);
  node.querySelector('button').addEventListener('click', online.useHere);
  return { node };
}

function overScreen(ctx, r) {
  const removed = r.over === 'removed';
  const node = build(`<section class="dr-set"><h1>${removed ? 'You were removed' : 'The draft is over'}</h1>
    <p>${removed ? 'The host removed you from this draft before it started.' : 'The host ended it, or nobody picked for 3 days. It was deleted.'}${r.set ? ' Your draft set is still here.' : ''}</p>
    <p><button class="primary" data-do="leave-over">OK</button></p></section>`);
  listen(node, ctx);
  return { node };
}
