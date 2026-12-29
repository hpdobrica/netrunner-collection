import { eq, test, throws } from '../harness.js';
import { AppObject, migrate, readBackup } from './functions.js';

const EMPTY = { version: 2, owned: {}, decks: [], packStatus: {}, onboarded: false, meta: {} };
const date = '2026-11-14T10:00:00.000Z';
/** A collection with every field the format has. A field that's added has to be here too. */
const FULL = {
  version: 2, owned: { 30075: { n: 3, custom: 1 } },
  decks: [{ id: 'abc', name: 'My deck', built: true, cards: { 30075: 3 }, source: 'https://netrunnerdb.com/en/decklist/1', notes: 'red sleeves', created: date }],
  packStatus: { gw: 'done', df: 'partial' }, onboarded: true,
  meta: { updated: date, changed: date, lastBackup: date, firstUnbackedChange: date, changesSinceBackup: 2 },
  printQueue: [{ id: 'job1', created: date, title: 'My deck', cards: { 30075: 2 }, decks: ['abc'] }],
  locked: true, publisher: 'nsg', draftConfig: { version: 1, limits: { a: 1 } }, draftChoices: { type: 'normal', players: 4 },
  savedDrafts: [{ id: 's1', date, type: 'grid' }],
};
const same = (a, b, what) => {
  const sorted = v => v && typeof v === 'object' && !Array.isArray(v) ? Object.fromEntries(Object.keys(v).sort().map(k => [k, sorted(v[k])])) : Array.isArray(v) ? v.map(sorted) : v;
  eq(sorted(a), sorted(b), what);
};

test('restoring: every field of a current collection comes back', () => {
  const file = JSON.parse(JSON.stringify({ app: 'netrunner-collection', exportedAt: date, collection: FULL }));
  const { c, date: from } = readBackup(file, {});
  eq(from, date);
  same(migrate(c), FULL);
});
test('restoring: doing it twice changes nothing more', () => same(migrate(migrate(FULL)), migrate(FULL)));
test('restoring: a version 1 export, the bare collection with plain counts', () => {
  const old = { version: 1, owned: { '01110': 3, '01050': { n: 2 } }, decks: [{ id: 'd1', name: 'Old', built: false, cards: { '01110': 3 } }], meta: { updated: date } };
  const { c, date: from } = readBackup(old, { lastModified: 0 });
  eq(from, date);
  same(migrate(c), { ...EMPTY, owned: { '01110': { n: 3, custom: 0 }, '01050': { n: 2, custom: 0 } }, onboarded: true, meta: { updated: date },
    decks: [{ id: 'd1', name: 'Old', built: false, cards: { '01110': 3 }, source: '', notes: '' }] });
});
test('restoring: an old export without a date has the date of the file', () => {
  eq(readBackup({ owned: {}, decks: [] }, { lastModified: Date.parse(date) }).date, date);
});
test('restoring: a backup without a readable date still restores', () => {
  eq(readBackup({ app: 'netrunner-collection', exportedAt: 'yesterday', collection: {} }, {}).date, undefined);
});
test('restoring: any other file is refused', () => {
  for (const data of [null, 7, 'text', [], {}, { app: 'other', collection: {} }, { app: 'netrunner-collection' }, { app: 'netrunner-collection', collection: [] }, { owned: {} }]) {
    throws(() => readBackup(data, { lastModified: 0 }), /not a Netrunner Collection backup/);
  }
});
test('restoring: nothing usable gives an empty collection', () => {
  for (const s of [undefined, null, 7, 'text', [], {}, { owned: [], decks: {}, meta: 3, printQueue: 'x', savedDrafts: {}, packStatus: null }]) same(migrate(s), EMPTY, JSON.stringify(s));
});
test('restoring: counts are whole numbers from 1 to 99999, and alt art is part of them', () => {
  const owned = migrate({ owned: { a: '4', b: 2.9, c: 1e9, d: 0, e: -3, f: 'x', g: null, h: { n: 2, custom: 5 }, i: { n: 3, custom: -1 }, j: Infinity, k: true, l: { custom: 2 } } }).owned;
  eq(owned, { a: { n: 4, custom: 0 }, b: { n: 2, custom: 0 }, c: { n: 99999, custom: 0 }, h: { n: 2, custom: 2 }, i: { n: 3, custom: 0 }, j: { n: 99999, custom: 0 } });
});
test('restoring: deck ids are safe for the page, and none is used twice', () => {
  const { decks } = migrate({ decks: [{ id: 'same', name: '1' }, { id: 'same', name: '2' }, { id: '"><img>', name: '3' }, { name: '4' }, 'no deck', null] });
  eq(decks.map(d => d.name), ['1', '2', '3', '4']);
  eq([decks[0].id, new Set(decks.map(d => d.id)).size, decks.every(d => /^[\w-]{1,64}$/.test(d.id))], ['same', 4, true]);
});
test('restoring: a deck\'s source is only kept if it\'s a NetrunnerDB page', () => {
  const source = s => migrate({ decks: [{ source: s }] }).decks[0].source;
  eq(source('https://netrunnerdb.com/en/deck/view/12'), 'https://netrunnerdb.com/en/deck/view/12');
  for (const bad of ['javascript:alert(1)', 'https://netrunnerdb.com.example.com/', 'https://netrunnerdb.com/"x', 'http://netrunnerdb.com/a', 5]) eq(source(bad), '');
});
test('restoring: __proto__ in a file changes nothing', () => {
  const s = migrate(JSON.parse('{ "owned": { "__proto__": { "n": 3 }, "a": 1 }, "packStatus": { "__proto__": "done" }, "decks": [{ "cards": { "__proto__": 2 } }] }'));
  eq([Object.keys(s.owned), s.owned.n, Object.getPrototypeOf(s.owned) === AppObject.prototype, Object.keys(s.decks[0].cards)], [['a'], undefined, true, []]);
});
test('restoring: fields the format doesn\'t have are dropped', () => {
  const s = migrate({ ...FULL, extra: 1, meta: { ...FULL.meta, extra: 1 }, publisher: 'other', locked: 'yes' });
  eq([s.extra, s.meta.extra, s.publisher, s.locked], [undefined, undefined, undefined, undefined]);
});
test('restoring: print jobs without cards are dropped, and at most 200 are read', () => {
  const { printQueue } = migrate({ printQueue: [{ id: 'x', cards: {} }, { id: 'y', cards: { a: 1 }, decks: ['ok', '<b>', 3] }, { id: 'y', cards: { a: 1 }, title: 'T'.repeat(300) }] });
  eq([printQueue.length, printQueue[0].id, printQueue[0].decks, printQueue[1].id !== 'y', printQueue[1].title.length], [2, 'y', ['ok'], true, 200]);
  eq(migrate({ printQueue: Array.from({ length: 250 }, (_, i) => ({ id: `j${i}`, cards: { a: 1 } })) }).printQueue.length, 200);
});
test('restoring: draft settings are kept as they are, unless far too large or deep', () => {
  const deep = levels => levels ? { a: deep(levels - 1) } : 1;
  eq(migrate({ draftConfig: { from: 'a newer version' } }).draftConfig, { from: 'a newer version' });
  for (const draftConfig of [deep(13), { a: 'x'.repeat(100001) }, [], 'x']) eq(migrate({ draftConfig }).draftConfig, undefined);
  eq([migrate({ draftConfig: deep(12) }).draftConfig, migrate({ draftChoices: { a: 'x'.repeat(1001) } }).draftChoices], [deep(12), undefined]);
});
test('restoring: at most 100 saved drafts, and an empty list stays', () => {
  eq([migrate({ savedDrafts: [] }).savedDrafts, migrate({ savedDrafts: Array(120).fill({ id: 'a' }) }).savedDrafts.length], [[], 100]);
  eq(migrate({ savedDrafts: ['x', { id: 'a' }, { a: 'x'.repeat(50001) }] }).savedDrafts, [{ id: 'a' }]);
});
test('restoring: setup counts as done once there are cards', () => {
  eq([migrate({ owned: { a: 1 } }).onboarded, migrate({ onboarded: 'yes' }).onboarded], [true, false]);
});
