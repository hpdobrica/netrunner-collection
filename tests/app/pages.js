import { eq, test } from '../harness.js';
import { openApp, stored, until } from './open-app.js';

let turn = Promise.resolve();
/** They share the app's storage, so they run one after another. */
const withApp = (name, fn, answers) => test(`app: ${name}`, () => {
  const mine = turn.then(async () => {
    const app = await openApp(answers);
    try { await fn(app); eq(app.errors, []); } finally { await app.close(); }
  });
  turn = mine.catch(() => {});
  return mine;
});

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
  const files = new win.DataTransfer();
  files.items.add(new win.File([file], 'backup.json'));
  $('#restore-file').files = files.files;
  $('#restore-file').dispatchEvent(new win.Event('change', { bubbles: true }));
  await until(async () => (await stored()).owned[30075].n === 3, 'the restored collection');
  const { owned, decks, printQueue } = await stored();
  eq([owned, decks, printQueue], [before.owned, before.decks, before.printQueue]);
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
