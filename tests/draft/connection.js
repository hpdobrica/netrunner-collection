// Tests of the app's side of an online draft: static/draft/connection.js and names.js, with a pretended network and clock.
import { Connection } from '../../static/draft/connection.js';
import { codeFrom, codeText, isName, nameFrom } from '../../static/draft/names.js';
import { joinDraft, leave, openOnline } from '../../static/draft/online.js';
import { joinScreen } from '../../static/draft/online-screens.js';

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
  get(picks = 0) { this.ws.onmessage({ data: JSON.stringify({ view: { phase: 'drafting', game: { picks: Array(picks).fill(0) } } }) }); }
  pong() { this.ws.onmessage({ data: 'pong' }); }
  hangUp(code = 1006) { this.ws.onclose({ code }); }
  connect(picks) { this.ws.onopen(); this.get(picks); return this; }
}
const picks = ws => ws.sent.filter(m => m.type === 'pick');

export default function connectionTests(test, eq) {
  const connection = (name, fn) => test(`online connection: ${name}`, fn);

  // The page can't tell from its address that a typed code is the draft you're in now.
  connection('after joining with a typed code, the join page goes on to the draft', async () => {
    const stored = {}, sockets = [], real = globalThis.WebSocket, address = location.href;
    const ctx = { esc: t => t, toast() {}, store: { get() {}, set() {} }, load: async k => stored[k], swap: async (k, isSame, v) => isSame(stored[k]) && (stored[k] = v, true) };
    let screen = null;
    globalThis.WebSocket = class { constructor() { sockets.push(this); } send() {} close() {} };
    try {
      await openOnline(ctx, () => screen?.update());
      history.replaceState(null, '', '#draft/join');
      screen = joinScreen(ctx, '');
      document.body.append(screen.node);
      screen.update();
      await joinDraft('k7mf2xqp', 'Ben');
      eq([screen.node.querySelector('.primary').textContent, location.hash], ['Joining…', '#draft/join']);
      sockets[0].onopen();
      sockets[0].onmessage({ data: JSON.stringify({ view: { phase: 'open', you: 2, host: 1, players: [{ no: 1, name: 'Ann' }, { no: 2, name: 'Ben' }] } }) });
      eq(location.hash, '#draft');
    } finally {
      await leave();
      screen?.node.remove();
      globalThis.WebSocket = real;
      history.replaceState(null, '', address);
    }
  });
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

  test('online names and codes: what\'s typed becomes valid, or nothing', () => {
    eq(['K7MF-2XQP', ' k7mf 2xqp ', 'k7mf2xq', 'k7mf2xq0', 'k7mf2xql', '<b>'].map(codeFrom), ['k7mf2xqp', 'k7mf2xqp', '', '', '', '']);
    eq(codeText('k7mf2xqp'), 'k7mf-2xqp');
    eq([' Ana ', 'A\u202eB', '   ', '\u200b', 'x'.repeat(30), '😀'.repeat(21)].map(nameFrom), ['Ana', 'AB', '', '', 'x'.repeat(20), '😀'.repeat(20)]);
    eq(['Ana', ' Ana', '', 'x'.repeat(21), 'a\nb', null].map(isName), [true, false, false, false, false, false]);
  });
}
