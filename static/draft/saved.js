// Saved drafts: what a finished draft leaves behind in the collection, and reading it back. A backup can come from anyone, so
// everything is checked each time it's read. No page or storage access.
//
//   { id, date, type, players, you, pools }
//   date     when it was saved
//   players  the names, by seat
//   you      your place in players, or null: a draft on one device has no "you"
//   pools    what this device knows: [{ player, corp: { code: copies }, runner: { code: copies } }], in the order to show them. The
//            side is stored, so that a card this app doesn't know is still on the right one
//
// Never in it: the device ID, the draft key and the draft code.
import { tally } from './lists.js';
import { nameFrom } from './names.js';
import { addUnknown } from './pools.js';
import { defaultName } from './save.js';

/** The most there can be: the whole collection is stored again on every change. */
export const MOST = 100;
const MOST_PLAYERS = 10, MOST_COPIES = 99, MOST_TITLES = 400;
const SIDES = ['corp', 'runner'];

const isObj = v => v !== null && typeof v === 'object' && !Array.isArray(v);
const isIndex = (v, length) => Number.isInteger(v) && v >= 0 && v < length;
const isDate = v => typeof v === 'string' && v.length <= 40 && !Number.isNaN(Date.parse(v));
const nameOf = (name, p) => (typeof name === 'string' && nameFrom(name.slice(0, 200))) || defaultName(p);
const newId = () => crypto.getRandomValues(new Uint32Array(2)).join('-');

/** Only card codes with a number of copies, always in the same order. */
const readCards = cards => Object.fromEntries((isObj(cards) ? Object.entries(cards) : [])
  .filter(([code, n]) => /^\d{5}$/.test(code) && Number.isInteger(n) && n >= 1 && n <= MOST_COPIES).sort(([a], [b]) => a < b ? -1 : 1).slice(0, MOST_TITLES));

/** One saved draft with only what's valid in it, or null if there's nothing left to show. */
function read(d) {
  if (!isObj(d) || typeof d.id !== 'string' || !/^[\w-]{1,64}$/.test(d.id) || !isDate(d.date) || !['grid', 'normal'].includes(d.type)) return null;
  if (!Array.isArray(d.players) || d.players.length < 2 || d.players.length > (d.type === 'grid' ? 2 : MOST_PLAYERS)) return null;
  const players = d.players.map(nameOf), pools = [];
  for (const pool of Array.isArray(d.pools) ? d.pools.slice(0, 2) : []) {
    if (!isObj(pool) || !isIndex(pool.player, players.length) || pools.some(p => p.player === pool.player)) continue;
    pools.push({ player: pool.player, corp: readCards(pool.corp), runner: readCards(pool.runner) });
  }
  return pools.length ? { id: d.id, date: d.date, type: d.type, players, you: isIndex(d.you, players.length) ? d.you : null, pools } : null;
}

/** The saved drafts that can be shown, newest first. stored: from the collection, whatever is in it. */
export function readSaved(stored) {
  const ids = new Set(), list = [];
  for (const d of Array.isArray(stored) ? stored.slice(0, MOST) : []) {
    const one = read(d);
    if (!one || ids.has(one.id)) continue;
    ids.add(one.id);
    list.push(one);
  }
  return list.sort((a, b) => Date.parse(b.date) - Date.parse(a.date));
}

/** A finished draft as a saved one. players: the names. pools: [{ player, codes }]. cards: see cardInfo(). */
export function savedFrom({ type, players, you = null, pools }, cards, date = new Date().toISOString()) {
  return read({ id: newId(), date, type, players, you, pools: pools.map(({ player, codes }) => ({ player,
    ...Object.fromEntries(SIDES.map(side => [side, Object.fromEntries(tally(codes.filter(c => cards[c].side === side)))])) })) });
}

/** The saved draft with the same players and cards, whenever it was saved, if there is one. The app may have learned a card's side since. */
export function findSame(list, draft) {
  const what = ({ type, players, you, pools }) => JSON.stringify([type, players, you, pools.map(p => [p.player, readCards({ ...p.corp, ...p.runner })])]);
  return draft && list.find(d => what(d) === what(draft));
}

/** Its pools as [{ player, codes }]. */
export const poolsOf = d => d.pools.map(p => ({ player: p.player, codes: SIDES.flatMap(side => Object.entries(p[side]).flatMap(([code, n]) => Array(n).fill(code))) }));

/** Adds its cards that this app doesn't know to cardInfo(). */
export function addUnknownOf(cards, d) {
  for (const p of d.pools) for (const side of SIDES) for (const code of Object.keys(p[side])) addUnknown(cards, code, side);
}
