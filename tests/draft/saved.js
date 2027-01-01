// Tests of saved drafts: what's saved, reading back whatever a backup holds, and the pages.
import { cardInfo, stagesOf } from '../../static/draft/pools.js';
import { applyPick, createDraft, currentTurn, isDone, packSlots, poolOf } from '../../static/draft/rules.js';
import { newRecord } from '../../static/draft/save.js';
import { addUnknownOf, findSame, MOST, poolsOf, readSaved, savedFrom } from '../../static/draft/saved.js';
import { joinDraft, leave } from '../../static/draft/online.js';
import { openDraft } from '../../static/draft/view.js';
import { alone, cards as facts, FFG_SETS, file, printings, run, sample } from './data.js';

export default function savedTests(test, eq) {
  const info = () => cardInfo(file, facts), sorted = codes => [...codes].sort();
  const some = (side, n) => Object.entries(info()).filter(([, c]) => c.side === side).slice(0, n).map(([code]) => code);
  const corp = some('corp', 3), runner = some('runner', 2), codes = [...runner, ...corp, corp[0]];
  const grid = { type: 'grid', players: ['Ann', 'Ben'], pools: [{ player: 0, codes }, { player: 1, codes: runner }] };
  const normal = { type: 'normal', players: ['Ann', 'Ben', 'Cy'], you: 2, pools: [{ player: 2, codes }] };
  /** As it comes out of a backup file. */
  const stored = x => JSON.parse(JSON.stringify(x));

  test('saved drafts: every card comes back, for both draft types', () => {
    for (const d of [grid, normal]) {
      const one = savedFrom(d, info()), [back] = readSaved(stored([one]));
      eq(back, one);
      eq([back.type, back.players, back.you], [d.type, d.players, d.you ?? null]);
      eq(poolsOf(back).map(p => [p.player, sorted(p.codes)]), d.pools.map(p => [p.player, sorted(p.codes)]));
    }
  });
  test('saved drafts: nothing but the players, the cards and the date is kept', () => {
    const one = savedFrom({ ...normal, code: 'k7mf2xqp', key: 'secret', id: 'x' }, info());
    eq(Object.keys(one), ['id', 'date', 'type', 'players', 'you', 'pools']);
    eq(/k7mf2xqp|secret/.test(JSON.stringify(one)), false);
  });
  test('saved drafts: the same draft is found again, whatever the order of its cards, and another one isn\'t', () => {
    const list = readSaved(stored([savedFrom(grid, info(), '2026-01-01T00:00:00Z'), savedFrom(normal, info())]));
    const again = d => !!findSame(list, savedFrom(d, info()));
    eq([again(grid), again({ ...normal, pools: [{ player: 2, codes: [...codes].reverse() }] })], [true, true]);
    // An unknown card counts as Corp in an online draft, until the app knows it.
    const unknown = side => savedFrom({ ...normal, pools: [{ player: 2, codes: ['99999'] }] }, { 99999: { side } });
    eq([!!findSame([unknown('corp')], unknown('runner')), findSame(list, null)], [true, null]);
    eq([again({ ...grid, players: ['Ann', 'Bob'] }), again({ ...normal, you: 1 }), again({ ...normal, pools: [{ player: 2, codes: codes.slice(1) }] })], [false, false, false]);
  });
  test('saved drafts: the newest is first', () => {
    const at = date => savedFrom(grid, info(), date);
    eq(readSaved([at('2026-01-02'), at('2026-03-01'), at('2025-12-31')]).map(d => d.date), ['2026-03-01', '2026-01-02', '2025-12-31']);
  });
  test('saved drafts: broken ones are left out, and the rest stays', () => {
    const good = savedFrom(normal, info());
    for (const none of [undefined, null, 5, 'x', {}, [null], [[]], ['x'], [{}]]) eq(readSaved(none), []);
    for (const change of [{ id: '"><b>' }, { id: 7 }, { id: '' }, { date: 'soon' }, { date: 5 }, { type: 'constructor' }, { type: null }, { players: 'Ann' }, { players: ['Ann'] },
      { players: Array(11).fill('x') }, { type: 'grid' }, { pools: null }, { pools: [] }, { pools: [{ player: 3 }] }, { pools: [{ player: '0' }] }, { pools: [{ player: -1 }] }])
      eq(readSaved(stored([{ ...good, id: 'bad', ...change }, good])), [good], JSON.stringify(change));
    eq(readSaved([good, good]).length, 1, 'the same id twice');
    eq(readSaved(Array.from({ length: MOST + 5 }, (_, i) => ({ ...good, id: `n${i}` }))).length, MOST);
  });
  test('saved drafts: only valid cards, numbers and names get through', () => {
    const good = savedFrom(normal, info()), bad = JSON.parse('{ "__proto__": 1, "constructor": 2, "<img>": 1, "123456": 1, "30001": 0, "30002": -1, "30003": 1.5, "30004": "2", "30005": 1000, "30006": 2 }');
    const [d] = readSaved([{ ...good, you: 9, players: ['  Ann\u202e ', 5, 'x'.repeat(5000)], pools: [{ player: 0, corp: bad, runner: 'x' }, { player: 0, corp: { 30007: 1 } }], more: 1 }]);
    eq(d, { ...good, players: ['Ann', 'Player 2', 'x'.repeat(20)], you: null, pools: [{ player: 0, corp: { 30006: 2 }, runner: {} }] });
  });
  test('saved drafts: cards this app doesn\'t know are still there, on the right side', () => {
    const cards = info(), [d] = readSaved([{ ...savedFrom(normal, info()), pools: [{ player: 0, corp: { 99998: 1 }, runner: { 99999: 2 } }] }]);
    addUnknownOf(cards, d);
    eq([cards[99998].side, cards[99999].side, cards[99999].title], ['corp', 'runner', 'Unknown card 99999']);
  });

  test('saved drafts: old, new and odd backups can all be read', async () => {
    // app.js can't be imported, so this takes migrate() out of it.
    const text = await (await fetch('../../static/app.js')).text(), from = text.indexOf('function migrate('), to = text.indexOf('// counts: the save changes');
    const migrate = new Function(`const uid = () => 'new'; ${text.slice(from, to)}; return migrate;`)();
    const base = { version: 2, owned: { 30001: { n: 2, custom: 1 } }, decks: [{ id: 'd', name: 'Deck', cards: { 30001: 1 } }] }, good = savedFrom(normal, info());
    const old = migrate(stored(base));
    eq([old.owned, old.decks.length, 'savedDrafts' in old], [base.owned, 1, false]);
    eq(migrate(stored({ ...base, savedDrafts: [good] })).savedDrafts, [good]);
    eq(migrate({ ...base, savedDrafts: [] }).savedDrafts, []);
    for (const odd of ['x', 5, {}, null]) eq('savedDrafts' in migrate({ ...base, savedDrafts: odd }), false);
    let deep = {};
    for (let i = 0; i < 20000; i++) deep = { deep };
    const back = migrate({ ...base, savedDrafts: [good, 5, null, { ...good, id: 'deep', deep }, { ...good, id: 'long', note: 'x'.repeat(60000) }, { id: 'newer', type: 'sealed' }] });
    eq([back.owned, back.savedDrafts.map(d => d.id)], [base.owned, [good.id, 'newer']]);
    // The draft settings and choices, too: what's in them stays, unless it's too deep to be stored.
    const settings = { draftConfig: { copies: { changed_limits: [{ code: '30001', limit: 2 }] } }, draftChoices: { type: 'grid' } }, kept = migrate({ ...base, ...stored(settings) });
    eq([kept.draftConfig, kept.draftChoices], [settings.draftConfig, settings.draftChoices]);
    const none = migrate({ ...base, draftConfig: { deep }, draftChoices: { deep } });
    eq([none.owned, 'draftConfig' in none, 'draftChoices' in none], [base.owned, false, false]);
  });

  // The el isn't on the page, so nothing here changes its address.
  test('saved drafts: save a finished draft, open it from the list, and delete it', alone(async () => {
    const request = { type: 'grid', seed: '1' }, result = await run('draftSet', { owned: sample('NSG+NISEI x2'), request });
    let draft = createDraft({ stages: stagesOf(result.packs), first: 0, starter: result.starter });
    while (!isDone(draft)) {
      const t = currentTurn(draft);
      draft = applyPick(draft, { player: t.player, ...(t.type === 'grid' ? t.lines[0] : { slots: packSlots(draft.stages[draft.stage], t.pack).filter(i => draft.owners[i] === null).slice(0, t.count) }) });
    }
    const record = { ...newRecord(result, request, false), rev: 1, names: ['<b>Ann', ''], draft }, el = document.createElement('div'), asked = [];
    let storedYet = true;
    let list = [], toasts = [];
    const ctx = { esc: s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;'), toast: t => toasts.push(t), store: { get() {}, set() {} }, load: async k => k === 'draft' ? record : null, swap: async () => true, saveStatus() {},
      printings: () => printings, ffgSets: FFG_SETS, refreshCards: async () => {}, isEmpty: () => false, imgUrl: () => '', imgLarge: () => '', copiesOf: () => new Map(), draftConfig: () => null, draftChoices: () => null, searchKey: s => s,
      bySet: all => [{ icon: '', name: 'Set', cards: all.map(code => ({ code, number: '', also: [] })) }],
      printTools: ({ title }) => { ctx.printTitle = title; return { chosen: '', options: '', button: '', status: '', busy: false }; },
      savedDrafts: () => list, saveSavedDrafts: v => { list = stored(v); }, isCollectionStored: () => storedYet };
    const open = page => openDraft(el, { ...ctx, page }), $ = sel => el.querySelector(sel), heads = () => [...el.querySelectorAll('.dr-pool h3')].map(h => h.textContent);
    const press = (sel, answer) => { const real = window.confirm; window.confirm = t => { asked.push(t); return answer; }; try { $(sel).click(); } finally { window.confirm = real; } };
    await open('');
    const before = heads(), button = () => { const b = $('[data-do="save-draft"]'); return [b.textContent, b.disabled]; };
    eq([button(), $('[href="#draft/saved"]')], [['Save draft', false], null]);
    press('[data-do="new"]', false);
    press('[data-do="save-draft"]');
    eq([button(), list.length, $('[href="#draft/saved"]').textContent], [['Draft saved', true], 1, 'Saved drafts']);
    press('[data-do="again"]', false);
    storedYet = false;
    press('[data-do="again"]', false);
    storedYet = true;
    eq([/isn't saved, so both players' cards are deleted/.test(asked[0]), /stays under Saved drafts/.test(asked[1]), /hasn't worked yet/.test(asked[2])], [true, true, true]);
    eq(poolsOf(readSaved(list)[0]).map(p => sorted(p.codes)), [0, 1].map(p => sorted(poolOf(draft, p))));
    await open('saved');
    eq([el.querySelectorAll('.dr-saved li').length, $('.dr-saved small').textContent, $('.dr-saved b').textContent], [1, '<b>Ann, Player 2', 'Grid draft']);
    const page = $('.dr-saved a').getAttribute('href').replace('#draft/', '');
    await open(page);
    eq([heads(), $('h1').textContent, $('[data-do="save-draft"]'), $('[data-do="scope"]')], [before, 'Grid draft', null, null]);
    eq(/^Grid draft, /.test(ctx.printTitle), true);
    press('[data-do="delete-saved"]', false);
    eq(list.length, 1, 'not sure');
    // One from a newer version of the app, which this one can't show.
    const newer = { id: 'newer', type: 'sealed', note: 'x' };
    list.push(newer);
    press('[data-do="delete-saved"]', true);
    eq(list, [newer]);
    await open('saved');
    eq([!!$('.dr-saved'), /No saved drafts yet/.test(el.textContent)], [false, true]);
    // When it's full, nothing is replaced.
    list = Array.from({ length: MOST }, (_, i) => ({ ...savedFrom(normal, info()), id: `n${i}` }));
    await open('');
    toasts = [];
    press('[data-do="save-draft"]');
    eq([list.length, list[0].id, button()[0], /Delete one first/.test(toasts[0])], [MOST, 'n0', 'Save draft', true]);

    // An online draft with normal packs: only your own cards, and never the draft code.
    list = [newer];
    const real = globalThis.WebSocket, stores = {};
    let socket;
    globalThis.WebSocket = class { constructor() { socket = this; } send() {} close() {} };
    ctx.load = async k => k === 'draft' ? null : stores[k];
    ctx.swap = async (k, ok, v) => { stores[k] = v; return true; };
    try {
      await open('');
      await joinDraft('k7mf2xqp', 'Ben');
      const player = (no, name) => ({ no, name, connected: true, random: false, away: false, saved: true });
      const done = { type: 'normal', phase: 'finished', you: 2, host: 1, players: [player(1, 'Ann'), player(2, 'Ben')], game: { rounds: 8, round: 8, kinds: ['corp', 'corp', 'corp', 'agenda', 'runner', 'runner', 'runner', 'runner'], pack: null, picks: codes, waiting: [0, 0] } };
      socket.onopen();
      socket.onmessage({ data: JSON.stringify({ heard: 1, view: done, starter: [corp[1]] }) });
      const red = () => $('[data-do="close-draft"]').classList.contains('danger');
      eq([heads(), red()], [['You: Corp 5 cards', 'You: Runner 2 cards'], true]);
      asked.length = 0;
      press('[data-do="close-draft"]', false);
      eq([asked.length, /isn't saved, so its cards are deleted/.test(asked[0]), heads().length], [1, true, 2]);
      press('[data-do="save-draft"]');
      eq([button()[1], red(), list.length, list[1], /k7mf/.test(JSON.stringify(list) + ctx.printTitle)], [true, false, 2, newer, false]);
      eq([list[0].players, list[0].you, sorted(poolsOf(readSaved(list)[0])[0].codes)], [['Ann', 'Ben'], 1, sorted([...codes, corp[1]])]);
      // It's safe now, so closing it needs no question.
      press('[data-do="close-draft"]', false);
      for (let i = 0; i < 100 && $('[data-do="close-draft"]'); i++) await new Promise(r => setTimeout(r, 10));
      eq([asked.length, $('[data-do="close-draft"]'), /under Saved drafts/.test(toasts.at(-1)), list.length], [1, null, true, 2]);
    } finally {
      await leave();
      globalThis.WebSocket = real;
    }
  }));
}
