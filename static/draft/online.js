// The online draft of this device: what's stored of it, and its connection. The screens are in online-screens.js.
//
// It's a record of its own, so that joining a draft never touches a draft set you made. Neither it nor the device ID is in backups.
//   key      the draft key, if you started the draft here. It's stored before it's sent, so a lost answer doesn't start a second draft
//   set      the id of the draft set you started it with
//   code     the draft code, or null while the service hasn't answered yet
//   name     your name
//   joining  you pressed Join, and the service hasn't answered yet
//   previous while joining: the record of the draft you were in before. It comes back if you don't get in
//   view     the last view the service sent, and starter: the starter pack. At the end they hold what everyone drafted
//   over     why it's over: 'finished', 'ended' or 'removed', or null. Then there's nothing to connect to any more
import { addUnknown } from './pools.js';
import { currentTurn, poolOf } from './rules.js';
import { Connection, randomKey, SERVICE, startDraft } from './connection.js';

const KEY = 'online', DEVICE = 'deviceId';

let ctx = null, changed = () => {};
let id = null, record = null, connection = null;
let opened = null, queue = Promise.resolve();
let unsaved = false; // the last view couldn't be stored
let ending = false;  // you ended the draft yourself

export { checkService } from './connection.js';

/** Online drafts are offered: the app knows a draft service. */
export const available = !!SERVICE;
export const current = () => record;
/** What the screens need to know about the connection. */
export const link = () => ({ state: connection?.state ?? 'stopped', why: connection?.why ?? null, failed: connection?.failed ?? 0, pending: !!connection?.pending, unsaved });
/** You, in the view, and your seat, counted from 0. */
export const seatOf = view => view.players.findIndex(p => p.no === view.you);
export const meIn = view => view.players[seatOf(view)];

/** Two records of the same draft have the same mark. */
const mark = r => r ? r.key || r.code : null;

/** Loads it, the first time, and connects. fn: called after every change. */
export function openOnline(context, fn) {
  ctx = context;
  changed = fn;
  return opened ||= load().catch(e => { opened = null; throw e; });
}

async function load() {
  if (!available) return;
  id = await ctx.load(DEVICE);
  if (!id) {
    await ctx.swap(DEVICE, stored => !stored, randomKey()); // another tab may have made one just now
    id = await ctx.load(DEVICE);
  }
  record = await ctx.load(KEY) ?? null;
  connect();
}

/** Stores a record in place of the one here. Another tab may have changed to another draft: then that one is used, and it's false. */
function put(next) {
  const before = mark(record);
  record = next;
  const run = queue.then(async () => {
    if (await ctx.swap(KEY, stored => mark(stored) === before || mark(stored) === mark(next), next)) return true;
    await takeStored();
    return false;
  });
  queue = run.catch(() => {});
  return run;
}

async function takeStored() {
  connection?.end();
  connection = null;
  record = await ctx.load(KEY) ?? null;
  connect();
  changed();
}

/** Another tab may have joined, finished or left a draft while this one was in the background. */
export async function refreshOnline() {
  if (!opened || !available) return;
  connection?.back();
  await queue;
  const stored = await ctx.load(KEY) ?? null;
  if (mark(stored) !== mark(record) || (connection?.why === 'elsewhere' && stored?.over)) await takeStored();
}

function connect() {
  connection?.end();
  connection = null;
  if (!record?.code || record.over) return;
  connection = new Connection({
    code: record.code,
    joinMessage: () => ({ type: 'join', id, ...(record.joining && { name: record.name }) }),
    nothingToDo: () => record.view?.phase !== 'finished' && (panelOpen || !myTurn(record.view)),
    onView, onChange: connectionChanged,
  });
  connection.open();
}
globalThis.addEventListener?.('online', () => connection?.back());

let panelOpen = false;
/** The host panel is open: then it has to be up to date. */
export const setPanelOpen = open => { panelOpen = open; };
export const isPanelOpen = () => panelOpen;

/** You have something to pick from. */
export const canPick = view => view.type === 'normal' ? !!view.game.pack : currentTurn(view.game)?.player === seatOf(view);
const myTurn = view => view?.phase === 'drafting' && !meIn(view).random && canPick(view);

/** The cards of the players whose picks this device knows, as [{ player, codes }], you first. With normal packs that's only you. */
export function poolsIn({ view, starter }) {
  const me = seatOf(view);
  if (view.type === 'normal') return [{ player: me, codes: [...starter, ...view.game.picks] }];
  return [me, 1 - me].map(player => ({ player, codes: poolOf({ ...view.game, starter }, player) }));
}
/** You have all your cards, though with normal packs others may still be picking. */
export const isComplete = view => view?.phase === 'finished' || (view?.type === 'normal' && view.phase === 'drafting' && view.game.picks.length === 15 * view.game.rounds);
/** The draft of this device still has something to show: it's running, or your cards are here. */
export const isHere = r => !!r?.view && (!r.over || r.over === 'finished');

/** Adds the cards in a view that the app doesn't know to cardInfo(), see pools.js. */
export function addUnknownIn(cards, { view, starter }) {
  const add = (codes, kind) => { for (const code of codes) if (code) addUnknown(cards, code, kind); };
  add(starter || [], 'corp');
  const game = view?.game;
  if (!game) return;
  if (view.type === 'normal') {
    add(game.pack || [], game.kinds[game.round - 1]);
    game.picks.forEach((code, i) => add([code], game.kinds[Math.floor(i / 15)]));
    return;
  }
  for (const s of game.stages) add(s.cards, s.kind);
  for (const p of game.picks) add(p.cards, game.stages[p.stage].kind);
}

async function onView({ view, starter }) {
  const saving = put({ ...record, view, starter: starter ?? record.starter ?? [], joining: false, previous: null });
  changed();
  try {
    if (!await saving) return;
    unsaved = false;
  } catch (e) {
    // During the draft the next view is stored again. At the end it counts: the service keeps the draft until it worked.
    console.warn('The online draft could not be saved:', e);
    unsaved = view.phase === 'finished';
    changed();
    return;
  }
  if (view.phase === 'finished' && !meIn(view).saved) connection?.say({ type: 'saved' });
}
/** Tries again to store what you drafted. */
export const saveAgain = () => onView({ view: record.view });

/** Joining didn't work or was cancelled: back to the draft from before, if there was one. */
function goBack() {
  const stored = put(record.previous ?? null);
  connect();
  return stored;
}

/** Why the last try to join didn't work: { code, why }. */
let refused = null;
export const refusal = () => refused;

function connectionChanged() {
  const { state, why } = connection;
  if (state === 'stopped' && why !== 'elsewhere') {
    connection = null;
    const { view, joining, code } = record;
    if (joining) { refused = { code, why }; goBack().catch(() => {}); }
    // Cards that are complete stay here, also if the draft ended before the others were done.
    else if (!isComplete(view) && ending) put(null).catch(() => {});
    else put({ ...record, over: isComplete(view) ? 'finished' : why === 'noDraft' ? 'ended' : 'removed' }).catch(() => {});
    ending = false;
  }
  changed();
}

/** Starts a draft online with a draft set. -> null, or what went wrong, see startDraft. */
export async function start(r, name) {
  // The same key again if an answer was lost: then the draft may be there already.
  let { key } = record?.set === r.id && !record.code && record.name === name ? record : { key: randomKey() };
  for (let tries = 0; tries < 3; tries++) {
    const before = record;
    try {
      if (!await put({ key, set: r.id, code: null, name, joining: false, view: null, starter: r.starter || [], over: null })) return null;
    } catch (e) {
      record = before; // or the next try would look like a change from another tab
      return { problem: 'storage', why: e.message };
    }
    const answer = await startDraft({ key, id, name, r });
    if (mark(record) !== key) return null; // another tab went on with something else
    if (answer.code) {
      await put({ ...record, code: answer.code }).catch(() => {});
      connect();
      changed();
      return null;
    }
    if (answer.problem !== 'taken') return answer;
    key = randomKey();
  }
  return { problem: 'unreachable' };
}

/** Joins a draft. How it went shows in current() or refusal(). Throws if it can't be stored. */
export async function joinDraft(code, name) {
  const before = record, left = before?.joining ? before.previous : before;
  refused = null;
  // First, or a late view of the old draft would end up in the new one's record.
  connection?.end();
  connection = null;
  try {
    if (await put({ key: null, set: null, code, name, joining: true, previous: left?.code !== code ? left : null, view: null, starter: [], over: null })) connect();
  } catch (e) {
    record = before;
    connect();
    throw e;
  }
  changed();
}

/** Forgets the draft on this device, or stops joining one. The service isn't told: to it, the player lost the connection. */
export async function leave() {
  connection?.end();
  connection = null;
  refused = null;
  unsaved = panelOpen = false;
  await (record?.joining ? goBack() : put(null)).catch(e => ctx.toast(`The draft could not be deleted here: ${e.message}`));
  changed();
}

/** Takes the seat back from another tab or device. */
export const useHere = () => { connection?.open(); changed(); };

export function pick(p) {
  connection?.pick({ ...p, n: record.view.game.picks.length + 1 });
  changed(); // so that the screen knows it's waiting, and can tell when the pick was refused
}
/** Sends anything but a pick. These are never sent again by themselves. */
export function say(type, more) {
  const sent = connection?.say({ type, ...more });
  ending = type === 'end' && !!sent;
  if (!sent) ctx.toast('Not connected. Try again in a moment.');
}
