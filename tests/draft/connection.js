// Tests of the app's side of an online draft: static/draft/connection.js and names.js, with a pretended network and clock.
import { alone } from './data.js';
import { checkService, Connection } from '../../static/draft/connection.js';
import { neighbours, roundName, showPack } from '../../static/draft/pack.js';
import { codeFrom, codeText, isName, nameFrom } from '../../static/draft/names.js';
import { current, joinDraft, leave, openOnline, poolsIn, refusal, start } from '../../static/draft/online.js';
import { joinScreen, onlineScreen } from '../../static/draft/online-screens.js';

const SECOND = 1e3;

/** A phone whose connections are all in sockets. random: 1 gives the longest waits. */
class Phone {
  constructor({ idle = false } = {}) {
    this.now = 0; this.timers = []; this.sockets = []; this.views = []; this.changes = [];
    const phone = this;
    this.link = new Connection({ code: 'k7mf2xqp', service: 'http://service', joinMessage: () => ({ type: 'join', id: 'me' }), nothingToDo: () => idle,
      onView: m => this.views.push(m.view), onChange: () => this.changes.push(this.link.state),
      env: { now: () => this.now, random: () => 1,
        after(ms, fn) { const t = { at: phone.now + ms, fn }; phone.timers.push(t); return () => { phone.timers = phone.timers.filter(x => x !== t); }; },
        socket(url) { const ws = { url, sent: [], closed: false, send(t) { this.sent.push(t === 'ping' ? t : JSON.parse(t)); }, close() { this.closed = true; } }; phone.sockets.push(ws); return ws; } } });
    this.link.open();
  }
  get ws() { return this.sockets.at(-1); }
  wait(ms) {
    const until = this.now + ms;
    for (;;) {
      const next = this.timers.filter(t => t.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.now = next.at;
      this.timers = this.timers.filter(t => t !== next);
      next.fn();
    }
    this.now = until;
  }
  /** A view arrives. heard: how many messages the service has dealt with, all of them if nothing else is said. */
  get(picks = 0, heard = this.ws.sent.filter(m => m !== 'ping').length) { this.ws.onmessage({ data: JSON.stringify({ heard, view: { phase: 'drafting', game: { picks: Array(picks).fill(0) } } }) }); }
  pong() { this.ws.onmessage({ data: 'pong' }); }
  hangUp(code = 1006) { this.ws.onclose({ code }); }
  connect(picks) { this.ws.onopen(); this.get(picks); return this; }
}
const picks = ws => ws.sent.filter(m => m.type === 'pick');

export default function connectionTests(test, eq) {
  const connection = (name, fn) => test(`online connection: ${name}`, fn);

  connection('a view that someone else caused isn\'t the answer to a pick', () => {
    const p = new Phone().connect(4);
    p.link.pick({ n: 5, card: '10000' });
    p.get(4, 1); // someone else picked a moment before
    eq([!!p.link.pending, p.link.state], [true, 'open']);
    p.wait(9 * SECOND); p.get(4, 1); p.wait(2 * SECOND);
    eq(p.link.state, 'lost', 'still no answer after 10 seconds');
    p.wait(SECOND); p.connect(4);
    eq(picks(p.ws).map(m => m.card), ['10000'], 'sent again');
    p.get(4); // the answer, without the pick
    eq(p.link.pending, null, 'refused');
  });
  connection('the pack screen: a second tap takes, once, and not without a connection or as a double tap', () => {
    const kinds = ['corp', 'corp', 'corp', 'agenda', 'runner', 'runner', 'runner', 'runner'], sent = [], card = title => ({ title, side: 'corp', type: 'ice', roles: [], points: 0 });
    const player = name => ({ name, connected: true, random: false, away: false });
    const view = { type: 'normal', players: [player('Ann'), player('Ben'), player('Cleo')], game: { round: 2, rounds: 8, kinds, left: false, pack: ['1', '2'], picks: Array(15).fill('1'), waiting: [1, 3, 0] } };
    const el = document.createElement('div'), ctx = { esc: t => t, imgUrl: () => 'data:,', imgLarge: () => 'data:,' };
    const s = showPack(el, ctx, { view, seat: 0, codes: view.game.picks, cards: { 1: card('One'), 2: card('Two') } }, p => sent.push(p));
    // Events made here have the time they're made at, so waiting is pretended.
    const tap = (i, time) => { const e = new MouseEvent('click', { bubbles: true }); Object.defineProperty(e, 'timeStamp', { value: time }); el.querySelectorAll('.dr-slot .dr-card')[i].dispatchEvent(e); };
    tap(0, 1000); tap(0, 1100); tap(1, 2000);
    s.pause(true); tap(1, 3000);
    eq(sent, []);
    s.pause(false); tap(1, 4000); tap(1, 5000); tap(0, 6000); tap(0, 7000);
    eq(sent, [{ card: '2' }]);
    eq([el.querySelector('small').textContent, el.querySelector('.dr-table p').textContent], ['Corp pack 2 of 3 · pick 1 of 15', 'You pass to Cleo in this round.']);
    eq([...el.querySelectorAll('.dr-table small')].map(x => x.textContent), ['picking', '3 packs', 'waiting']);
    s.update({ ...view, players: view.players.with(2, { ...player('Cleo'), connected: false }), game: { ...view.game, waiting: [2, 2, 0] } });
    eq([...el.querySelectorAll('.dr-table small')].map(x => x.textContent), ['2 packs', '2 packs', 'waiting, not connected']);
    eq([4, 5, 8].map(round => roundName({ round, kinds })), ['Agenda pack', 'Runner pack 1 of 4', 'Runner pack 4 of 4']);
    eq([true, false].map(left => neighbours({ left, waiting: [0, 0, 0] }, 0)), [{ from: 2, to: 1 }, { from: 1, to: 2 }]);
  });
  // These share the one online draft of this device, so they're one test.
  connection('this device\'s draft: joining, the end, and joining again never lose its cards', alone(async () => {
    const stored = {}, sockets = [], real = globalThis.WebSocket, realConfirm = globalThis.confirm, realFetch = globalThis.fetch, address = location.href, wait = ms => new Promise(r => setTimeout(r, ms));
    const until = async (done, what) => { for (let i = 0; i < 300; i++) { if (done()) return; await wait(10); } throw new Error(`never: ${what}`); };
    let slow = 0, fail = false, asked = 0, screen = null;
    const ctx = { esc: t => t, toast() {}, store: { get() {}, set() {} }, load: async k => stored[k],
      swap: async (k, isSame, v) => { await wait(slow); if (fail) throw new Error('full'); return isSame(stored[k]) && (stored[k] = v, true); } };
    const player = (no, name) => ({ no, name, connected: true, random: false, away: false, saved: false });
    const view = (phase, picks = 0) => ({ type: 'normal', phase, you: 2, host: 1, players: [player(1, 'Ann'), player(2, 'Ben')],
      game: phase === 'open' ? null : { rounds: 8, round: 8, pack: null, picks: Array(picks).fill('30075'), waiting: [1, 0] } });
    const get = (ws, v, more) => ws.onmessage({ data: JSON.stringify({ heard: 1, view: v, ...more }) });
    const show = text => { screen?.node.remove(); screen = joinScreen(ctx, text); document.body.append(screen.node); screen.update(); };
    const press = async () => { screen.node.elements.name.value = 'Ben'; screen.node.requestSubmit(); await wait(100); };
    globalThis.WebSocket = class { constructor() { this.sent = []; sockets.push(this); } send(t) { this.sent.push(JSON.parse(t)); } close() {} };
    globalThis.confirm = () => { asked++; return true; };
    try {
      await openOnline(ctx, () => screen?.update());
      // The page can't tell from its address that a typed code is the draft you're in now.
      history.replaceState(null, '', '#draft/join');
      show('');
      await joinDraft('k7mf2xqp', 'Ben');
      eq([screen.node.querySelector('.primary').textContent, location.hash], ['Joining…', '#draft/join']);
      sockets[0].onopen();
      get(sockets[0], view('open'), { starter: ['30075'] });
      eq(location.hash, '#draft');
      // All 120 cards are here, and the draft ends while Ann still picks.
      get(sockets[0], view('drafting', 120));
      sockets[0].onclose({ code: 4001 });
      await until(() => stored.online.over, 'stored that it is over');
      eq([current().over, stored.online.over, poolsIn(current())[0].codes.length], ['finished', 'finished', 121]);
      eq(onlineScreen(ctx, () => ({ cards: {} }), () => 'done')[0], 'online/k7mf2xqp/done');
      // Joining it again only leads back to it.
      history.replaceState(null, '', '#draft/join');
      show('k7mf2xqp');
      await press();
      eq([location.hash, asked, sockets.length, stored.online.view.game.picks.length], ['#draft', 0, 1, 120]);
      // Another draft takes its place, after a question. If that can't be stored, nothing is lost.
      fail = true;
      show('22222222');
      await press();
      eq([asked, current().code, screen.node.querySelector('.primary').disabled, /could not be saved/.test(screen.node.innerText)], [1, 'k7mf2xqp', false, true]);
      fail = false;
      // A code that doesn't work, or Cancel, brings it back.
      history.replaceState(null, '', '#draft/join');
      await press();
      sockets.at(-1).onclose({ code: 4001 });
      eq([current().code, current().over, poolsIn(current())[0].codes.length, refusal(), location.hash], ['k7mf2xqp', 'finished', 121, { code: '22222222', why: 'noDraft' }, '#draft/join']);
      await until(() => stored.online.code === 'k7mf2xqp', 'stored again');
      await press();
      await leave();
      eq([current().code, stored.online.code, stored.online.over], ['k7mf2xqp', 'k7mf2xqp', 'finished']);
      history.replaceState(null, '', '#draft/join');
      show('22222222');
      sockets.length = 1;
      await press();
      eq([asked, current().code, sockets.length], [4, '22222222', 2]);
      sockets[1].onopen();
      get(sockets[1], view('drafting', 7));
      // On to a third one. The old draft still says something while that's being stored.
      slow = 10;
      const joining = joinDraft('33333333', 'Ben');
      get(sockets[1], view('drafting', 8));
      await joining;
      sockets[2].onopen();
      eq([current().view, sockets[2].sent[0].name], [null, 'Ben']);
      slow = 0;
      get(sockets[2], view('drafting', 9));
      sockets[2].onclose({ code: 4001 });
      eq(current().over, 'ended', 'cards that aren\'t complete');
      // Starting one works again after it couldn't be stored.
      await leave();
      globalThis.fetch = async () => new Response('{"code":"44444444"}', { status: 201 });
      const set = { id: 'set', type: 'grid', players: 2, packs: [] };
      fail = true;
      eq((await start(set, 'Ben')).problem, 'storage');
      fail = false;
      eq([await start(set, 'Ben'), current().code], [null, '44444444']);
    } finally {
      await leave();
      screen?.node.remove();
      globalThis.WebSocket = real;
      globalThis.confirm = realConfirm;
      globalThis.fetch = realFetch;
      history.replaceState(null, '', address);
    }
  }));
  connection('it joins, and is open after the first view', () => {
    const p = new Phone();
    eq([p.link.state, p.ws.url], ['connecting', 'ws://service/v1/drafts/k7mf2xqp/live']);
    p.connect();
    eq([p.ws.sent, p.link.state, p.views.length], [[{ type: 'join', id: 'me' }], 'open', 1]);
  });
  connection('a try without an answer is dropped after 10 seconds, and the wait grows up to a minute', () => {
    const p = new Phone(), starts = [];
    for (let i = 0; i < 9; i++) { const n = p.sockets.length, from = p.now; while (p.sockets.length === n) p.wait(SECOND); starts.push((p.now - from) / SECOND); }
    eq(starts, [11, 12, 14, 18, 26, 42, 70, 70, 70]);
    eq(p.sockets.slice(0, -1).every(ws => ws.closed), true, 'closed');
    eq(p.link.state, 'connecting');
  });
  connection('a ping every 30 seconds, and without an answer it connects again', () => {
    const p = new Phone().connect();
    for (let i = 0; i < 4; i++) { p.wait(30 * SECOND); p.pong(); }
    eq([p.sockets.length, p.ws.sent.filter(m => m === 'ping').length], [1, 4]);
    p.wait(39 * SECOND);
    eq(p.link.state, 'open');
    p.wait(2 * SECOND);
    eq([p.link.state, p.sockets.length], ['lost', 2]);
  });
  connection('a pick without an answer is sent again on the next connection, once', () => {
    const p = new Phone().connect(4);
    p.link.pick({ n: 5, line: 'row', index: 0 });
    p.wait(9 * SECOND);
    eq(p.sockets.length, 1);
    p.wait(3 * SECOND);
    eq([p.sockets.length, !!p.link.pending], [2, true]);
    p.connect(4);
    eq(picks(p.ws), [{ type: 'pick', n: 5, line: 'row', index: 0 }]);
    p.get(5);
    eq(p.link.pending, null);
    p.hangUp(); p.wait(5 * SECOND); p.connect(5);
    eq(picks(p.ws), []);
  });
  connection('a pick that counted before the connection was lost isn\'t sent again', () => {
    const p = new Phone().connect(4);
    p.link.pick({ n: 5, line: 'row', index: 0 });
    p.hangUp(); p.wait(5 * SECOND); p.connect(5);
    eq([picks(p.ws), p.link.pending], [[], null]);
  });
  connection('a refused pick is over, so that you can pick again', () => {
    const p = new Phone().connect(4);
    p.link.pick({ n: 5, line: 'row', index: 0 });
    p.get(4);
    eq([p.link.pending, picks(p.ws).length], [null, 1]);
  });
  connection('a pick that the service calls wrong isn\'t sent again', () => {
    const p = new Phone().connect(4);
    p.link.pick({ n: 5, line: 'row', index: 7 });
    p.hangUp(4000); p.wait(5 * SECOND); p.connect(4);
    eq([picks(p.ws), p.link.pending, p.link.state], [[], null, 'open']);
  });
  connection('when picks are never stored, it waits longer each time', () => {
    const p = new Phone().connect(4), waits = [];
    p.link.pick({ n: 5, line: 'row', index: 0 });
    for (let i = 0; i < 5; i++) { p.wait(10 * SECOND); const from = p.now, n = p.sockets.length; while (p.sockets.length === n) p.wait(SECOND); waits.push((p.now - from) / SECOND); p.connect(4); }
    eq(waits, [1, 2, 4, 8, 16]);
  });
  connection('it stops for good after these reasons, and only by hand goes on', () => {
    for (const [code, why] of [[4001, 'noDraft'], [4002, 'closed'], [4003, 'full'], [4004, 'removed'], [4005, 'elsewhere']]) {
      const p = new Phone().connect();
      p.hangUp(code);
      p.wait(600 * SECOND);
      p.link.back();
      eq([p.link.state, p.link.why, p.sockets.length], ['stopped', why, 1]);
      p.link.open();
      eq([p.link.state, p.sockets.length], ['connecting', 2]);
    }
    for (const code of [1006, 1011, 4000, 4006]) { const p = new Phone().connect(); p.hangUp(code); p.wait(2 * SECOND); eq(p.sockets.length, 2, String(code)); }
  });
  connection('what an old connection still says or does is ignored', () => {
    const p = new Phone().connect(4), old = p.ws;
    p.hangUp(); p.wait(2 * SECOND); p.connect(5);
    old.onmessage({ data: JSON.stringify({ view: { phase: 'drafting', game: { picks: [] } } }) });
    old.onclose({ code: 4001 });
    eq([p.link.state, p.views.at(-1).game.picks.length], ['open', 5]);
  });
  connection('back in front: at once after a long silence, otherwise only a ping', () => {
    const p = new Phone().connect();
    p.now += 20 * SECOND;
    p.link.back();
    eq([p.sockets.length, p.ws.sent.at(-1)], [1, 'ping']);
    p.pong();
    p.now += 300 * SECOND; // the phone was asleep: no timer ran
    p.link.back();
    eq([p.sockets.length, p.link.state], [2, 'lost']);
    p.hangUp(); p.hangUp();
    const n = p.sockets.length;
    p.link.back();
    eq(p.sockets.length, n + 1, 'without waiting for the next try');
  });
  connection('it asks for news once a minute, only with nothing to do', () => {
    for (const idle of [true, false]) {
      const p = new Phone({ idle }).connect();
      for (let i = 0; i < 18; i++) { p.wait(10 * SECOND); p.pong(); p.get(); }
      eq(p.ws.sent.filter(m => m.type === 'look').length, idle ? 3 : 0);
    }
  });
  connection('nothing is left running after the end', () => {
    const p = new Phone().connect();
    p.link.end();
    eq([p.timers.length, p.ws.closed], [0, true]);
  });

  test('online: why no draft can be started now, without waiting for a press on Start', async () => {
    const asked = [], check = answer => checkService(async url => { asked.push(url); return answer(); });
    eq([await check(() => new Response('{}')), await check(() => new Response('{"wait":60}', { status: 429 })), await check(() => new Response('{}', { status: 503 })),
      await check(() => new Response('{}', { status: 500 })), await check(() => new Response('<h1>', { status: 429 })), await check(() => { throw new TypeError('Failed to fetch'); })],
      [null, { problem: 'wait', wait: 60 }, { problem: 'off' }, ...Array(3).fill({ problem: 'unreachable' })]);
    eq(asked.every(url => url.endsWith('/v1/status')), true);
  });

  test('online names and codes: what\'s typed becomes valid, or nothing', () => {
    eq(['K7MF-2XQP', ' k7mf 2xqp ', 'k7mf2xq', 'k7mf2xq0', 'k7mf2xql', '<b>'].map(codeFrom), ['k7mf2xqp', 'k7mf2xqp', '', '', '', '']);
    eq(codeText('k7mf2xqp'), 'k7mf-2xqp');
    eq([' Ana ', 'A\u202eB', '   ', '\u200b', 'x'.repeat(30), '😀'.repeat(21)].map(nameFrom), ['Ana', 'AB', '', '', 'x'.repeat(20), '😀'.repeat(20)]);
    eq(['Ana', ' Ana', '', 'x'.repeat(21), 'a\nb', null].map(isName), [true, false, false, false, false, false]);
  });
}
