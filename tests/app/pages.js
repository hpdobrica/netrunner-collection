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
  for (const [hash, selector, text] of [['#collection', '#items tr[data-code="30075"]', 'Hedge Fund'], ['#sets', '.prod-row[data-pack="gw"]', 'Gateway'], ['#decks', '.deck-card', 'Test <deck>'],
    ['#deck/test-deck', '.deck-page', 'Hedge Fund'], ['#stats', '.sx-tiles', 'Titles'], ['#find', '#find h2', 'Find decks'], ['#proxies/test-deck', '.proxy-page', 'Test <deck>'],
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
withApp('a pasted list is checked against the collection', async ({ $, go, act }) => {
  (await go('#decks', '#check-in')).value = 'Pasted\n3x Hedge Fund\n1x Sure Gamble\n1x Hedge Fnud';
  await act('check');
  const text = (await until(() => $('#check-out .banner'), 'the result')).textContent;
  eq([text.startsWith('Pasted: 4 cards'), text.includes('print 1'), $('#check-out pre').textContent], [true, true, '1x Hedge Fnud']);
});
withApp('checking a list takes built decks and the print queue into account', async ({ $, go, act }) => {
  (await go('#decks', '#check-in')).value = '1x Zahya Sadeghi: Versatile Smuggler\n1x Palé Ayla';
  await act('check');
  const text = (await until(() => $('#check-out .banner'), 'the result')).textContent;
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
  (await go('#decks', '#check-in')).value = 'Pasted\n3x Hedge Fund';
  await act('check');
  await act('check-save');
  await until(() => $('.deck-page'), 'its page');
  const deck = await until(async () => (await stored()).decks[2], 'the save');
  eq([deck.name, deck.cards, deck.built, win.location.hash], ['Pasted', { 30075: 3 }, false, `#deck/${deck.id}`]);
});
withApp('a deck link is read, without the cards the app does not know', async ({ $, go, act }) => {
  (await go('#decks', '#check-in')).value = 'https://netrunnerdb.com/en/decklist/7/linked';
  await act('check');
  eq([(await until(() => $('#check-out .banner'), 'the result')).textContent.startsWith('Linked: 3 cards'), $('#check-out pre').textContent], [true, '99999']);
}, [[`${API}decklist/7`, json([{ name: 'Linked', cards: { 30075: 3, 99999: 1 } }])]]);
withApp('published decks are found and can be saved', async ({ $, go, act }) => {
  await go('#find', '[data-act="find-fetch"]');
  await act('find-fetch');
  await until(() => $('.find-row'), 'the results');
  eq($('.find-row b').textContent, 'Published');
  await act('find-save');
  const deck = await until(async () => (await stored()).decks[2], 'the save');
  eq([deck.name, deck.cards, deck.source], ['Published', { 30075: 2 }, 'https://netrunnerdb.com/en/decklist/5']);
}, [[`${API}decklists/by_date/`, url => json([{ id: 5, name: 'Published', date_creation: new Date().toISOString(), user_name: 'Ann', cards: { 30075: 2 } }])(url)],
  [`${API}mwl`, json([{ code: 'standard-1', name: 'Standard', date_start: '2026-01-01', active: true, cards: {} }])],
  [`${V3}formats/startup`, json({ attributes: { active_card_pool_id: 'pool' } })], [`${V3}card_pools/pool`, json({ attributes: { card_cycle_ids: ['gateway'] } })]]);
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
