import { eq, test } from '../harness.js';
import { raw } from './cards.js';
import { openApp, stored, until } from './open-app.js';

let turn = Promise.resolve();
/** They share the app's storage, so they run one after another. */
const withApp = (name, fn, answers, start) => test(`app: ${name}`, () => {
  const mine = turn.then(async () => {
    const app = await openApp(answers, start);
    try { await fn(app); eq(app.errors, []); } finally { await app.close(); }
    eq(await stored(), undefined, 'closing the app deletes its collection');
  });
  turn = mine.catch(() => {});
  return mine;
});

/** Chooses a file for the app's Restore. */
function chooseBackup({ win, $ }, content) {
  const files = new win.DataTransfer();
  files.items.add(new win.File([content], 'backup.json'));
  $('#restore-file').files = files.files;
  $('#restore-file').dispatchEvent(new win.Event('change', { bubbles: true }));
}
/** Changes a count, which saves everything, and then checks that nothing else is different. */
async function unchanged({ $ }, before) {
  if (!before.locked) {
    $('#items tr[data-code="30075"] [data-act="print-n"][data-d="1"]').click();
    await until(async () => (await stored()).owned[30075].n === before.owned[30075].n + 1, 'the save');
  }
  const now = await stored();
  eq([Object.keys(now.owned), now.owned[26001], now.decks, now.printQueue], [Object.keys(before.owned), before.owned[26001], before.decks, before.printQueue]);
}
/** Keeps what the app says and asks. -> { alerts, questions } */
function listen(win, answer) {
  const alerts = [], questions = [];
  win.alert = text => alerts.push(text);
  win.confirm = text => { questions.push(text); return answer; };
  return { alerts, questions };
}

withApp('every page opens', async ({ go }) => {
  for (const [hash, selector, text] of [['#collection', '#items tr[data-code="30075"]', 'Hedge Fund'], ['#sets', '.prod-row[data-pack="gw"]', 'Gateway'], ['#decks', '.deck-group:last-child', 'Test <deck>'],
    ['#deck/test-deck', '.deck-page', 'Hedge Fund'], ['#stats', '.sx-tiles', 'Titles'], ['#import', '.import-page', 'Paste a deck'], ['#find', '#find h2', 'Find decks'], ['#proxies/test-deck', '.proxy-page', 'Test <deck>'],
    ['#print', '.print-picker', 'Other'], ['#draft', '#draft-page h1', 'raft']]) {
    const el = await go(hash, selector);
    eq(el.textContent.includes(text), true, `${hash}: ${el.textContent.slice(0, 200)}`);
  }
});
withApp('a change of a count is saved', async ({ $ }) => {
  $('#items tr[data-code="30075"] [data-act="print-n"][data-d="1"]').click();
  await until(async () => (await stored()).owned[30075].n === 4, 'the save');
  eq((await stored()).meta.changesSinceBackup, 1);
});
withApp('a pasted list is checked against the collection', async ({ $, win, go, act }) => {
  (await go('#import', '#check-in')).value = 'Pasted\n3x Hedge Fund\n1x Sure Gamble\n1x Hedge Fnud';
  await act('check');
  await until(() => $('.import-result'), 'the result');
  eq([win.location.hash, $('.import-result h1').textContent, $('.import-result .muted').textContent.includes('4 cards · not saved'),
    $('.banner').textContent.includes('print 1'), $('.import-result pre').textContent], ['#import/result', 'Pasted', true, true, '1x Hedge Fnud']);
});
withApp('checking a list takes built decks and the print queue into account', async ({ $, go, act }) => {
  (await go('#import', '#check-in')).value = '1x Zahya Sadeghi: Versatile Smuggler\n1x Palé Ayla';
  await act('check');
  const text = (await until(() => $('.import-result .banner'), 'the result')).textContent;
  eq([text.includes('take 1 from Other'), text.includes('wait for 1 being printed')], [true, true], text);
});
withApp('several lists are added to the collection', async ({ $, act }) => {
  await act('add-list-open');
  $('#add-list-in').value = 'One\n2x Ice Wall\n\nTwo\n1x Sure Gamble';
  await act('add-list');
  await until(async () => { const { owned } = await stored(); return owned[26001].n === 4 && owned[30030]?.n === 1; }, 'the save');
});
withApp('building a deck holds its cards', async ({ $, go, act }) => {
  await go('#deck/test-deck', '[data-act="deck-build"]');
  await act('deck-build');
  await until(async () => (await stored()).decks[0].built, 'the save');
  eq($('.banner').textContent, 'Built: 5 cards borrowed from your collection.');
});
withApp('a backup restores what was in it', async ({ win, $, act }) => {
  let file = null;
  const { createObjectURL } = win.URL;
  win.URL.createObjectURL = blob => { file = blob; return createObjectURL.call(win.URL, blob); };
  win.confirm = () => true;
  await act('backup');
  const before = JSON.parse(await file.text()).collection;
  $('#items tr[data-code="30075"] [data-act="print-n"][data-d="1"]').click();
  await until(async () => (await stored()).owned[30075].n === 4, 'the save');
  chooseBackup({ win, $ }, file);
  await until(async () => (await stored()).owned[30075].n === 3, 'the restored collection');
  const { owned, decks, printQueue } = await stored();
  eq([owned, decks, printQueue], [before.owned, before.decks, before.printQueue]);
});
withApp('the arrow keys choose a card to add to a deck', async ({ $, win, go, act }) => {
  await go('#deck/test-deck', '[data-act="deck-edit"]');
  await act('deck-edit');
  const field = await until(() => $('#deck-add'), 'the field');
  const press = key => $('#deck-add').dispatchEvent(new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  press('ArrowDown');
  field.value = 'e';
  field.dispatchEvent(new win.Event('input', { bubbles: true }));
  const names = [...win.document.querySelectorAll('#deck-add-results button')].map(b => b.dataset.key), on = () => $('#deck-add-results .on').dataset.key;
  eq([names.length > 2, on()], [true, names[0]]);
  press('ArrowDown');
  eq(on(), names[1]);
  press('ArrowUp'); press('ArrowUp');
  eq([on(), win.document.querySelectorAll('#deck-add-results .on').length], [names.at(-1), 1]);
  eq(press('ArrowDown'), false, 'the cursor in the field stays where it is');
  eq(on(), names[0]);
  press('ArrowDown');
  const before = (await stored()).decks[0].cards;
  press('Enter');
  const { cards } = await until(async () => { const d = (await stored()).decks[0]; return JSON.stringify(d.cards) !== JSON.stringify(before) && d; }, 'the save');
  const added = Object.keys(cards).filter(c => cards[c] !== before[c]);
  eq(added.map(c => raw.cards.find(x => x.code === c).title.toLowerCase()), [names[1]]);
});
withApp('on a phone, the previous and next buttons of card details stay in place', async ({ $, win, act }) => {
  Object.assign(win.frameElement.style, { width: '390px', height: '700px' });
  await until(() => win.innerWidth === 390, 'the size');
  $('#items [data-act="card"]').click();
  const at = () => { const { top, bottom } = $('.modal-box').getBoundingClientRect(); return [top, bottom, $('.modal-img').getBoundingClientRect().top].map(Math.round); };
  const from = await until(() => $('.modal-box') && at(), 'the card'), heights = new Set();
  for (;;) {
    eq(at(), from, $('.modal-box h2').textContent);
    heights.add($('.modal-body').scrollHeight);
    if (!$('.mnav.in.next')) break;
    $('.mnav.in.next').click();
  }
  eq([heights.size > 1, $('.modal-box').scrollHeight >= $('.modal-box').clientHeight], [true, true]);
});
withApp('card details show the whole image, centered beside a longer text', async ({ $ }) => {
  $('#items tr[data-code="30030"] [data-act="card"]').click();
  const { width, height, top, bottom } = (await until(() => $('.modal-img'), 'the card')).getBoundingClientRect(), box = $('.modal-box').getBoundingClientRect();
  eq([$('.modal-body').getBoundingClientRect().height > height, (width / height).toFixed(2)], [true, (300 / 419).toFixed(2)]);
  eq(Math.abs((top - box.top) - (box.bottom - bottom)) < 1, true, 'the space above and below the image');
});

const shown = ({ win }) => win.document.querySelector('#menu-publisher .on').textContent;
withApp('someone new can add a collection, with only Null Signal products shown', async app => {
  const { win, $, act } = app;
  eq([win.location.hash, shown(app)], ['#welcome', 'NSG only']);
  const hint = () => $('#app .pub-hint')?.textContent.includes('Null Signal Games');
  eq(hint(), true);
  await act('w-setup');
  await until(() => $('.w-pack'), 'setup');
  eq(hint(), true);
  eq([...win.document.querySelectorAll('.w-pack')].map(x => x.querySelector('.w-name').firstChild.textContent.trim()).sort(), ['Downfall', 'Gateway', 'Uprising']);
  $('[data-act="w-complete"][data-pack="df"][data-d="1"]').click();
  await act('w-finish');
  const c = await until(stored, 'the save');
  eq([c.onboarded, c.publisher, c.owned, win.location.hash], [true, 'nsg', { 26001: { n: 3, custom: 0 } }, '#collection']);
}, [], null);
withApp('the welcome screen tells what the app is for', async ({ $ }) => {
  await until(() => $('.first-run'), 'the welcome screen');
  eq([$('.first-list').children.length, $('.first-free').textContent], [5, 'Free, works offline, no account needed.']);
}, [], null);
withApp('search engines and link previews get the same title, description and address', async ({ win, $ }) => {
  const content = key => $(`meta[name="${key}"], meta[property="${key}"]`).content;
  eq([content('og:title'), content('og:description'), content('og:url')], [win.document.title, content('description'), $('link[rel="canonical"]').href]);
  eq(content('description').length <= 160, true, 'search results cut off a longer description');
});
withApp('someone new can skip setup, and change which products are shown', async app => {
  const { win, $, go, act } = app;
  win.location.hash = '#decks';
  await until(() => win.location.hash === '#welcome' && $('.first-run'), 'the welcome screen');
  $('#app [data-act="publisher"][data-v="all"]').click();
  await act('w-skip');
  await until(() => $('#items tr'), 'the Cards list');
  const c = await until(async () => { const c = await stored(); return c?.onboarded && c; }, 'the save');
  eq([c.publisher, c.owned, shown(app)], ['all', {}, 'All']);
  win.location.hash = '#setup';
  await until(() => win.location.hash === '#sets', 'Add by set');
}, [], null);
withApp('a collection from before still shows all products', async app => eq([shown(app), (await stored()).publisher], ['All', undefined]));

// What reading a backup makes of its fields is tested in collection.js. These are about what the app does with it.
const date = '2026-11-14T10:00:00.000Z';
const backup = collection => JSON.stringify({ app: 'netrunner-collection', exportedAt: date, collection: { version: 2, owned: { 26001: { n: 7, custom: 0 } }, decks: [{ id: 'test-deck', name: 'Restored' }], ...collection } });

withApp('restoring stores every part of the backup, and downloads the collection from before', async app => {
  const { win } = app, before = await stored(), made = [], { createObjectURL } = win.URL;
  win.URL.createObjectURL = blob => { made.push(blob); return createObjectURL.call(win.URL, blob); };
  const { questions } = listen(win, true);
  const more = { packStatus: { gw: 'done' }, onboarded: true, locked: true, publisher: 'nsg', draftConfig: { version: 1 }, draftChoices: { players: 4 }, savedDrafts: [{ id: 's1', date, type: 'grid' }],
    printQueue: [{ id: 'job1', created: date, title: 'Job', cards: { 30075: 2 }, decks: ['test-deck'] }] };
  chooseBackup(app, backup(more));
  const now = await until(async () => { const c = await stored(); return c.decks[0].name === 'Restored' && c; }, 'the restored collection');
  eq([now.owned, now.decks.length, now.meta.changesSinceBackup ?? 0, now.meta.lastBackup], [{ 26001: { n: 7, custom: 0 } }, 1, 0, date]);
  for (const [key, value] of Object.entries(more)) eq(now[key], value, key);
  eq([questions.length, made.length], [1, 1]);
  const copy = JSON.parse(await made[0].text()).collection;
  eq([copy.owned, copy.decks, copy.printQueue], [before.owned, before.decks, before.printQueue]);
});
withApp('a backup is not restored if you cancel', async app => {
  const before = await stored(), { questions } = listen(app.win, false);
  chooseBackup(app, backup());
  await until(() => questions.length, 'the question');
  await unchanged(app, before);
});
withApp('a file that is not a backup is refused', async app => {
  const before = await stored(), { alerts, questions } = listen(app.win, true);
  for (const [content, why] of [['{ "app": "other" }', /not a Netrunner Collection backup/], ['not JSON', /JSON/], [backup({ decks: 'x' }), /no collection in it/]]) {
    chooseBackup(app, content);
    const said = await until(() => alerts.shift(), 'the message');
    eq(why.test(said), true, said);
  }
  eq(questions, []);
  await unchanged(app, before);
});
withApp('a locked collection is not replaced by a backup', async app => {
  const { alerts, questions } = listen(app.win, true);
  await app.act('lock');
  const before = await until(async () => { const c = await stored(); return c.locked && c; }, 'the lock');
  chooseBackup(app, backup());
  eq([(await until(() => alerts[0], 'the message')).startsWith('The collection is locked.'), questions], [true, []]);
  await unchanged(app, before);
});
withApp('an installed copy starts from its own files', async ({ restartInstalled }) => eq(await restartInstalled(), { page: true, app: true }));

const json = data => () => new Response(JSON.stringify({ data }));
const API = 'https://netrunnerdb.com/api/2.0/public/', V3 = 'https://api.netrunnerdb.com/api/v3/public/';

withApp('a checked list is saved as a deck', async ({ $, win, go, act }) => {
  (await go('#import', '#check-in')).value = 'Pasted\n3x Hedge Fund';
  await act('check');
  await act('check-save');
  await until(() => $('.deck-page'), 'its page');
  const deck = await until(async () => (await stored()).decks[2], 'the save');
  eq([deck.name, deck.cards, deck.built, win.location.hash], ['Pasted', { 30075: 3 }, false, `#deck/${deck.id}`]);
});
withApp('a checked list can be edited, or closed without saving', async ({ $, win, go, act }) => {
  const before = (await stored()).decks;
  (await go('#import', '#check-in')).value = 'Pasted\n3x Hedge Fund';
  await act('check');
  await until(() => $('.import-result'), 'the result');
  eq((await go('#import', '#check-in')).value, 'Pasted\n3x Hedge Fund');
  await act('check');
  await until(() => $('.import-result'), 'the result');
  await act('check-close');
  await until(() => $('.deck-card'), 'the decks');
  eq([win.location.hash, (await stored()).decks], ['#decks', before]);
  eq((await go('#import', '#check-in')).value, '');
});
withApp('a list without known cards says so, and an edited list has no result', async ({ $, win, go, act }) => {
  const box = await go('#import', '#check-in');
  const type = (el, text) => { el.value = text; el.dispatchEvent(new Event('input', { bubbles: true })); };
  type(box, 'nothing known');
  await act('check');
  eq([(await until(() => $('#app .error'), 'the error')).textContent, win.location.hash, $('#check-in').value], ['No cards recognised in that list.', '#import', 'nothing known']);
  type($('#check-in'), '3x Hedge Fund');
  eq($('#app .error'), null);
  await act('check');
  await until(() => $('.import-result'), 'the result');
  type(await go('#import', '#check-in'), '2x Hedge Fund');
  win.location.hash = '#import/result';
  await until(() => win.location.hash === '#import' && $('#check-in'), 'the list again');
});
withApp('a result without a checked list leads to the paste tab', async ({ $, win }) => {
  win.location.hash = '#import/result';
  await until(() => win.location.hash === '#import' && $('#check-in'), 'the paste tab');
});
withApp('Import deck opens the tab used last', async ({ $, go, act }) => {
  await go('#decks', '.deck-card');
  await act('import-open');
  await until(() => $('#check-in'), 'the paste tab');
  await go('#find', '#find h2');
  await go('#decks', '.deck-card');
  await act('import-open');
  await until(() => $('#find h2'), 'the Find tab');
});
withApp('a deck from scratch is saved with its first card', async ({ $, go, act }) => {
  await go('#decks', '.deck-card');
  await act('deck-new');
  const field = await until(() => $('#deck-add'), 'the field');
  eq([(await stored()).decks.length, $('[data-act="deck-build"]'), $('[data-act="deck-delete"]')], [2, null, null]);
  field.value = 'Hedge';
  field.dispatchEvent(new Event('input', { bubbles: true }));
  $('#deck-add-results button').click();
  const deck = await until(async () => (await stored()).decks[2], 'the save');
  eq([deck.name, deck.cards, !!$('[data-act="deck-delete"]')], ['', { 30075: 1 }, true]);
});
withApp('a deck from scratch is saved with its name, while typing', async ({ $, win, go, act }) => {
  await go('#decks', '.deck-card');
  await act('deck-new');
  const name = await until(() => $('.deck-name'), 'the name');
  name.focus();
  const type = text => { name.value = text; name.dispatchEvent(new Event('input', { bubbles: true })); };
  type(' ');
  type('M'); type('My deck');
  const deck = await until(async () => (await stored()).decks.find(d => d.name === 'My deck'), 'the save');
  eq([(await stored()).decks.length, $('.deck-name') === name, win.document.activeElement === name, win.location.hash],
    [3, true, true, `#deck/${deck.id}`]);
});
withApp('a deck from scratch that stays empty is not kept', async ({ $, go, act }) => {
  await go('#decks', '.deck-card');
  await act('deck-new');
  await until(() => $('#deck-add'), 'the field');
  await go('#decks', '.deck-card');
  eq([(await stored()).decks.length, $('#app').querySelectorAll('.deck-card').length], [2, 2]);
});
const deckButtons = $ => [...$('#app').querySelectorAll('.decks-head button')].map(b => b.textContent);
const groups = $ => [...$('#app').querySelectorAll('.deck-group')].map(g => [g.querySelector('h3').textContent, g.querySelectorAll('.deck-card').length]);
withApp('decks are grouped into built and not built', async ({ $, go, act }) => {
  await go('#decks', '.deck-card');
  eq(groups($), [['Built 1 · holding 3 cards', 1], ['Not built 1', 1]]);
  eq([$('.deck-group .pill').textContent, deckButtons($), $('#app .empty')], ['Built', ['Import deck', 'Create from scratch', 'Print cards'], null]);
  await go('#deck/other', '[data-act="deck-unbuild"]');
  await act('deck-unbuild');
  await go('#decks', '.deck-card');
  eq(groups($), [['Not built 2', 2]]);
});
withApp('without decks, the Decks page offers two ways to add one', async ({ $, go, act }) => {
  await go('#decks', '.deck-tiles');
  eq([[...$('#app').querySelectorAll('.tile')].map(b => [b.querySelector('b').textContent, b.querySelector('span').textContent]), $('.deck-tiles + .empty').textContent, $('.decks-head')],
    [[['Import deck', 'Paste a deck, or find one on NetrunnerDB you can build'], ['Create from scratch', 'Start empty and add cards by name']], 'No decks yet.', null]);
  await act('deck-new');
  await until(() => $('#deck-add'), 'the new deck');
}, [], { version: 2, onboarded: true, owned: {}, packStatus: {}, printQueue: [], decks: [], meta: { updated: '2026-12-01T10:00:00.000Z' } });
withApp('the result follows a count changed in the card details', async ({ $, go, act }) => {
  (await go('#import', '#check-in')).value = '3x Ice Wall';
  await act('check');
  eq((await until(() => $('.import-result .banner'), 'the result')).textContent, 'To build: print 1.');
  await act('card');
  (await until(() => $('#modal [data-act="print-n"][data-d="1"]'), 'the count')).click();
  await until(async () => (await stored()).owned[26001].n === 3, 'the save');
  eq($('.import-result .banner').textContent, 'Ready to build from free cards.');
});
for (const [name, button, page] of [['saving', 'check-save', '.deck-page:not(.import-result)'], ['closing', 'check-close', '.deck-card']]) {
  withApp(`Back after ${name} an import leads to the paste tab, and then to Decks`, async ({ $, win, go, act }) => {
    await go('#decks', '.deck-card');
    await act('import-open');
    (await until(() => $('#check-in'), 'the paste tab')).value = '3x Hedge Fund';
    await act('check');
    await act(button);
    await until(() => $(page), 'the next page');
    win.history.back();
    await until(() => win.location.hash === '#import' && $('#check-in'), 'the paste tab again');
    win.history.back();
    await until(() => win.location.hash === '#decks' && $('.deck-card'), 'the decks');
  });
}
let answerLink;
withApp('a deck link that answers after you left the page does not bring you back', async ({ $, win, go, act }) => {
  (await go('#import', '#check-in')).value = 'https://netrunnerdb.com/en/decklist/7/linked';
  await act('check');
  await until(() => answerLink, 'the request');
  await go('#decks', '.deck-card');
  answerLink(new Response(JSON.stringify({ data: [{ name: 'Linked', cards: { 30075: 3 } }] })));
  await new Promise(r => setTimeout(r, 200));
  eq([win.location.hash, $('.import-result')], ['#decks', null]);
}, [[`${API}decklist/7`, () => new Promise(r => { answerLink = r; })]]);
withApp('a deck link is read, without the cards the app does not know', async ({ $, go, act }) => {
  (await go('#import', '#check-in')).value = 'https://netrunnerdb.com/en/decklist/7/linked';
  await act('check');
  await until(() => $('.import-result'), 'the result');
  eq([$('.import-result h1').textContent, $('.import-result .muted').textContent.includes('3 cards'), $('.import-result pre').textContent], ['Linked', true, '99999']);
}, [[`${API}decklist/7`, json([{ name: 'Linked', cards: { 30075: 3, 99999: 1 } }])]]);
const publishedDecks = [[`${API}decklists/by_date/`, url => json([{ id: 5, name: 'Published', date_creation: new Date().toISOString(), user_name: 'Ann', cards: { 30075: 2 } }])(url)],
  [`${API}mwl`, json([{ code: 'standard-1', name: 'Standard', date_start: '2026-01-01', active: true, cards: {} }])],
  [`${V3}formats/startup`, json({ attributes: { active_card_pool_id: 'pool' } })], [`${V3}card_pools/pool`, json({ attributes: { card_cycle_ids: ['gateway'] } })]];
withApp('published decks are found and can be saved', async ({ $, go, act }) => {
  await go('#find', '[data-act="find-fetch"]');
  await act('find-fetch');
  await until(() => $('.find-row'), 'the results');
  eq($('.find-row b').textContent, 'Published');
  await act('find-save');
  const deck = await until(async () => (await stored()).decks[2], 'the save');
  eq([deck.name, deck.cards, deck.source], ['Published', { 30075: 2 }, 'https://netrunnerdb.com/en/decklist/5']);
}, publishedDecks);
withApp('a published deck opens without being saved', async ({ $, win, go, act }) => {
  await go('#find', '[data-act="find-fetch"]');
  await act('find-fetch');
  (await until(() => $('.find-row b a'), 'the results')).click();
  await until(() => $('.import-result'), 'the deck');
  eq([win.location.hash, $('.import-result h1').textContent, $('.import-result .muted').textContent.includes('not saved'), $('.banner').textContent,
    $('.import-result td [data-act="card"]').textContent, $('.import-result a[target]').href, (await stored()).decks.length],
    ['#find/5', 'Published', true, 'Ready to build from free cards.', 'Hedge Fund', 'https://netrunnerdb.com/en/decklist/5', 2]);
  win.history.back();
  await until(() => win.location.hash === '#find' && $('.find-row'), 'the results again');
  await go('#find/5', '.import-result');
  await act('find-save');
  const deck = await until(async () => (await stored()).decks[2], 'the save');
  eq([deck.name, deck.cards, deck.source, win.location.hash], ['Published', { 30075: 2 }, 'https://netrunnerdb.com/en/decklist/5', `#deck/${deck.id}`]);
}, publishedDecks);
const published = decks => [[`${API}decklists/by_date/`, url => json(decks.map((d, i) => ({ id: i + 1, name: `Deck ${i + 1}`, date_creation: new Date().toISOString(), user_name: 'Ann', ...d })))(url)], ...publishedDecks.slice(1)];
withApp('going back from a published deck leads to the same place in the results', async ({ $, win, go, act }) => {
  win.history.scrollRestoration = 'manual'; // the browser itself restores it in a frame like this one, but not in a window
  await go('#find', '[data-act="find-fetch"]');
  await act('find-fetch');
  await until(() => $('.find-row:nth-child(40)'), 'the results');
  const open = async () => { $('.find-row:nth-child(20) b a').click(); await until(() => $('.import-result') && win.scrollY === 0, 'the deck at its top'); };
  const sameplace = () => until(() => win.location.hash === '#find' && $('.find-row') && win.scrollY === 1500, 'the same place');
  win.scrollTo(0, 1500);
  await open();
  win.history.back();
  await sameplace();
  await open();
  $('.import-result .back').click();
  await sameplace();
  await go('#decks', '.deck-card');
  win.scrollTo(0, 0);
  await go('#find', '.find-row');
  eq(win.scrollY, 0, 'only from a published deck');
}, published(Array.from({ length: 40 }, () => ({ cards: { 30075: 2 } }))));
withApp('a published deck with unknown cards is not ready to build', async ({ $, go, act }) => {
  await go('#find', '[data-act="find-fetch"]');
  await act('find-fetch');
  await until(() => $('.find-row'), 'the results');
  await go('#find/1', '.import-result');
  eq([$('.banner').textContent, $('.banner').classList.contains('ok'), $('.unknown summary').textContent, $('.unknown pre').textContent],
    ["The other cards are free, but 2 cards weren't recognised.", false, '2 cards not recognised', '2x 99999']);
}, published([{ cards: { 30075: 2, 99999: 2 } }]));
withApp('a pasted list with a line that is not recognised is not ready to build', async ({ $, go, act }) => {
  (await go('#import', '#check-in')).value = '3x Hedge Fund\n1x Hedge Fnud';
  await act('check');
  eq((await until(() => $('.import-result .banner'), 'the result')).textContent, "The other cards are free, but 1 line wasn't recognised.");
  (await go('#import', '#check-in')).value = '1x Sure Gamble\n1x Hedge Fnud';
  await act('check');
  eq((await until(() => $('.import-result .banner'), 'the result')).textContent.endsWith(" 1 line wasn't recognised."), true);
});
withApp('a published deck that is not known leads to the search', async ({ $, win }) => {
  win.location.hash = '#find/99';
  await until(() => win.location.hash === '#find' && $('#find h2'), 'the search');
});
withApp('a PDF goes into the print queue, and printed cards into the collection', async ({ $, go, act }) => {
  await go('#deck/other', '.deck-page');
  await act('proxy-open');
  await act('proxy-pdf');
  const jobs = await until(async () => { const q = (await stored()).printQueue; return q.length === 2 && q; }, 'the print job');
  eq([jobs[1].title, jobs[1].cards, jobs[1].decks, $('.pdf-done b').textContent], ['Other', { 30030: 2 }, ['other'], 'Other cards.pdf']);
  $(`[data-act="pq-done"][data-id="${jobs[1].id}"]`).click();
  await until(async () => (await stored()).owned[30030]?.n === 2, 'the save');
}, [['https://card-images.netrunnerdb.com/', async () => { const image = new OffscreenCanvas(75, 105); image.getContext('2d'); return new Response(await image.convertToBlob()); }]]);

// System Core 2019 and Salvaged Memories are NISEI's releases of FFG's own cards.
const nsgOnly = (owned, cards) => ({ version: 2, onboarded: true, publisher: 'nsg', owned, packStatus: {}, printQueue: [], meta: { updated: date },
  decks: [{ id: 'test-deck', name: 'Test', built: false, cards, source: '', notes: '' }] });
const codes = ({ win }) => [...win.document.querySelectorAll('#items tr[data-code]')].map(r => r.dataset.code);
withApp("NSG only hides the sets with FFG's own cards", async app => {
  const { $, go } = app;
  eq(codes(app).filter(c => /^(01|25|29)/.test(c)), []);
  await go('#sets', '.prod-row[data-pack="gw"]');
  eq([$('.prod-row[data-pack="sc19"]'), $('.prod-row[data-pack="sm"]')], [null, null]);
  $('[data-act="publisher"][data-v="ffg"]').click();
  await until(() => $('.prod-row[data-pack="sc19"]'), 'the FFG products');
  eq([!!$('.prod-row[data-pack="sm"]'), $('.prod-row[data-pack="gw"]')], [true, null]);
}, [], nsgOnly({}, {}));
withApp('NSG only shows the Null Signal printing of a card, also if you own FFG ones', async app => {
  const { $, go } = app;
  eq(codes(app).filter(c => ['01110', '25146', '30075'].includes(c)).sort(), ['01110', '25146', '30075'], 'copies you own keep their row');
  await go('#deck/test-deck', '.deck-page [data-act="card"]');
  $('.deck-page [data-act="card"]').click();
  eq((await until(() => $('.modal-img img'), 'the card')).src.includes('/30075.'), true, $('.modal-img img').src);
}, [], nsgOnly({ 25146: { n: 3, custom: 0 }, '01110': { n: 1, custom: 0 } }, { 30075: 3 }));
const asked = [];
withApp("a PDF has FFG's own design only for cards without another Null Signal printing", async ({ $, go, act }) => {
  await go('#deck/test-deck', '.deck-page');
  await act('proxy-open');
  await act('proxy-pdf');
  const [job] = await until(async () => { const q = (await stored()).printQueue; return q.length && q; }, 'the print job');
  eq(job.cards, { 25070: 1, 29001: 1, 30075: 1 });
  eq([...new Set(asked.map(a => a.match(/(\d+)\.\w+$/)[1]))].sort(), ['25070', '29001', '30075']);
}, [['https://card-images.netrunnerdb.com/', async href => {
  asked.push(href);
  if (href.includes('/xlarge/')) return new Response('', { status: 404 });
  const image = new OffscreenCanvas(75, 105); image.getContext('2d'); return new Response(await image.convertToBlob());
}]], nsgOnly({}, { 30075: 1, 25070: 1, 29001: 1 }));
