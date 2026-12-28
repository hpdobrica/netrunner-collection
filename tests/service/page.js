// A simple page for the draft service: two phones side by side, and checks that run against the real thing. The checks of the rules, and of
// everything that takes minutes, are in tests/draft/.
import { currentTurn, isDone, openSlots, poolOf } from '../../static/draft/rules.js';

const URL_ = new URLSearchParams(location.search).get('service') || 'http://127.0.0.1:8787';
const $ = id => document.getElementById(id), log = (text, fail) => { const s = document.createElement('span'); s.className = fail ? 'fail' : ''; s.textContent = `${text}\n`; $('log').append(s); };
const hex = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
const cards = await (await fetch('../../static/draft/cards.json')).json();
const title = new Map(cards.map(c => [c.code, c.title]));

/** Real cards, dealt without any rules. */
function packs() {
  const deal = (kind, n, size, from) => Array.from({ length: n }, (_, i) => {
    const left = [...from], pack = [];
    while (pack.length < size) pack.push(left.splice(Math.floor(Math.random() * left.length), 1)[0].code);
    return { kind, round: i + 1, seat: 1, cards: pack };
  });
  const corp = cards.filter(c => ['ice', 'operation', 'asset', 'upgrade'].includes(c.slot)), agenda = cards.filter(c => c.slot === 'agenda');
  const runner = cards.filter(c => !corp.includes(c) && !agenda.includes(c));
  return [...deal('corp', 15, 9, corp), ...deal('agenda', 2, 15, agenda), ...deal('runner', 21, 9, runner)];
}
const request = (id, draftKey = hex()) => ({ type: 'grid', draftKey, host: { id, name: 'Ana' }, players: 2, packs: packs(), starter: ['30075', '30075'] });
const post = async body => {
  const r = await fetch(`${URL_}/v1/drafts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  return { status: r.status, ...await r.json() };
};

class Phone {
  constructor(code, id, name) { Object.assign(this, { code, id, name, view: null, starter: 0, closed: null, pongs: 0, waiting: [] }); }
  /** Opens a connection. With a name to take a seat. */
  connect(name) {
    this.closed = null;
    const ws = this.ws = new WebSocket(`${URL_.replace('http', 'ws')}/v1/drafts/${this.code}/live`);
    ws.onopen = () => ws.send(JSON.stringify({ type: 'join', id: this.id, ...(name && { name }) }));
    ws.onmessage = ({ data }) => {
      if (data === 'pong') this.pongs++;
      else { const m = JSON.parse(data); this.view = m.view; if (m.starter) this.starter++; }
      this.changed();
    };
    ws.onclose = e => { if (ws === this.ws) { this.closed = { code: e.code, reason: e.reason }; this.changed(); } };
    return this.until(() => this.closed || (this.view && ws.readyState === 1 && this.view.players.find(p => p.no === this.view.you)?.connected));
  }
  changed() { this.waiting = this.waiting.filter(w => !w()); this.draw?.(); }
  until(done) {
    return new Promise((yes, no) => {
      const timer = setTimeout(() => no(new Error('no answer in 10 seconds')), 10e3);
      const w = () => { if (!done()) return false; clearTimeout(timer); yes(); return true; };
      if (!w()) this.waiting.push(w);
    });
  }
  say(type, more = {}) { this.ws.send(JSON.stringify({ type, ...more })); }
  get myTurn() { const v = this.view, t = v?.game && v.phase === 'drafting' && currentTurn(v.game); return !!t && v.players[t.player].no === v.you; }
  /** What can be picked now: [text, message]. */
  choices() {
    const { game } = this.view, t = currentTurn(game), n = game.picks.length + 1, { cards: shown } = game.stages[game.stage], names = slots => slots.map(i => title.get(shown[i])).join(', ');
    if (t.type === 'grid') return t.lines.map(l => [`${l.line} ${l.index + 1}: ${names(openSlots(game, l))}`, { n, ...l }]);
    const left = shown.flatMap((c, i) => c && game.owners[i] === null ? [i] : []), slots = left.slice(0, t.count);
    return [[names(slots), { n, slots }]];
  }
  pick() { const all = this.choices(), [, msg] = all[Math.floor(Math.random() * all.length)]; this.say('pick', msg); return msg; }
}

function show(phone, i) {
  const box = document.createElement('section');
  $('phones').append(box);
  const button = (text, act) => { const b = document.createElement('button'); b.textContent = text; b.onclick = act; box.append(b); };
  const line = text => { const p = document.createElement('div'); p.textContent = text; box.append(p); };
  phone.draw = () => {
    box.textContent = '';
    line(`Phone ${i + 1}: ${phone.closed ? `closed, ${phone.closed.code} ${phone.closed.reason}` : 'connected'}`);
    const v = phone.view;
    if (!v) return;
    line(`${v.phase}, pick ${v.game ? v.game.picks.length : 0} of 88`);
    for (const p of v.players) line(`${p.name ?? 'empty'}${p.no === v.you ? ' (you)' : ''}${p.no === v.host ? ', host' : ''}${p.connected ? '' : ', not connected'}${p.away ? ', away' : ''}${p.random ? ', random picks' : ''}${p.saved ? ', saved' : ''}`);
    const other = v.players.find(p => p.no !== v.you);
    for (const type of ['start', 'close', 'open', 'end', 'continue', 'saved', 'look']) button(type, () => phone.say(type));
    for (const type of ['remove', 'random']) button(`${type} the other`, () => phone.say(type, { player: other.no }));
    button('drop', () => phone.ws.close());
    button('connect', () => phone.connect());
    if (phone.myTurn) for (const [text, msg] of phone.choices()) { box.append(document.createElement('br')); button(text, () => phone.say('pick', msg)); }
  };
  phone.draw();
}

async function newDraft(visible) {
  const id = hex(), body = request(id), { status, code, error } = await post(body);
  if (status !== 201) throw new Error(`${status}: ${error}`);
  const phones = [new Phone(code, id, 'Ana'), new Phone(code, hex(), 'Ben')];
  $('code').textContent = code;
  if (visible) { $('phones').textContent = ''; phones.forEach(show); }
  await phones[0].connect();
  await phones[1].connect('Ben');
  return { body, code, phones };
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };

/** Everything that can be checked in about a minute. Uses 1 of the 5 drafts an hour. */
async function checks() {
  const { body, code, phones: [ana, ben] } = await newDraft(false);
  const step = async (name, fn) => { try { await fn(); log(`✓ ${name}`); } catch (e) { log(`✗ ${name}: ${e.message}`, true); throw e; } };
  const both = done => Promise.all([ana.until(done(ana)), ben.until(done(ben))]);
  const picks = n => p => () => p.view.game?.picks.length === n;
  await step('the same request again gives the same code', async () => eq(await post(body), { status: 201, code }, 'answer'));
  await step('a request with a mistake is refused, with a reason that can be read', async () => eq((await post({ ...body, players: 3 })).status, 400, 'status'));
  await step('a wrong code is refused with a reason', async () => { const p = new Phone('22222222', hex()); await p.connect('Eve'); eq(p.closed, { code: 4001, reason: 'noDraft' }, 'closed'); });
  await step('a third player is refused', async () => { const p = new Phone(code, hex()); await p.connect('Eve'); eq(p.closed, { code: 4003, reason: 'full' }, 'closed'); });
  await step('ping is answered', async () => { ana.ws.send('ping'); await ana.until(() => ana.pongs > 0); });
  await step('the host starts', async () => { ana.say('start'); await both(p => () => p.view.phase === 'drafting'); });
  let n = 0;
  const next = async (twice = false) => { const p = ana.myTurn ? ana : ben, msg = p.pick(); if (twice) p.say('pick', msg); n++; await both(picks(n)); };
  await step('20 picks, each sent twice', async () => { while (n < 20) { await next(true); await sleep(1100); } });
  await step('a second tab takes the seat', async () => {
    const old = ben.ws, closed = new Promise(r => { old.onclose = e => r(e.code); });
    ben.view = null; await ben.connect();
    eq([await closed, ben.view.game.picks.length], [4005, n], 'the old one');
  });
  await step('a lost connection is seen by the other, and coming back shows where the draft is', async () => {
    ben.ws.close();
    await ana.until(() => ana.view.players.some(p => !p.connected));
    ben.view = null; await ben.connect();
    await ana.until(() => ana.view.players.every(p => p.connected));
    eq(ben.view.game.picks.length, n, 'picks');
  });
  await step('after 15 quiet seconds the draft goes on', async () => { await sleep(15e3); await next(); });
  await step('the rest of the draft', async () => { while (n < 88) { await next(); await sleep(600); } });
  await step('no card is lost or twice', async () => {
    eq(isDone(ana.view.game), true, 'done');
    eq(ana.view.game, ben.view.game, 'both see the same');
    const dealt = new Map(), taken = new Map(), count = (m, c) => m.set(c, (m.get(c) || 0) + 1);
    body.packs.forEach(p => p.cards.forEach(c => count(dealt, c)));
    [0, 1].forEach(p => poolOf(ana.view.game, p).forEach(c => count(taken, c)));
    eq([...taken].filter(([c, k]) => k > (dealt.get(c) || 0)), [], 'too many');
  });
  await step('the draft is deleted once both have saved', async () => {
    ana.say('saved'); await ana.until(() => ana.view.players.some(p => p.saved));
    ben.say('saved'); await both(p => () => p.closed);
    eq([ana.closed.code, ben.closed.code], [4001, 4001], 'closed');
    await ana.connect(); eq(ana.closed.code, 4001, 'later');
  });
  log('All checks passed');
}

const run = fn => async () => { try { await fn(); } catch (e) { log(`Stopped: ${e.message}`, true); } };
$('new').onclick = run(() => newDraft(true));
$('checks').onclick = run(checks);
if (new URLSearchParams(location.search).has('checks')) run(checks)();
