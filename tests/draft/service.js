// Tests of the draft service's objects: service/draft.js, gate.js and worker.js, with the stand-in for Cloudflare in fake-cloudflare.js.
import { CLOSED, Draft, LIMITS } from '../../service/draft.js';
import { Gate, MOST } from '../../service/gate.js';
import worker, { counted } from '../../service/worker.js';
import { AWAY, IDLE } from '../../service/table.js';
import { currentTurn } from '../../static/draft/rules.js';
import { Fake } from './fake-cloudflare.js';
import { gridRequest, key } from './online.js';

const SECOND = 1e3, MINUTE = 60e3, HOUR = 60 * MINUTE, DAY = 24 * HOUR;

/** A draft in its object, with a clock. phones: number -> connection. */
class Service {
  constructor() { this.now = 20000 * DAY; this.fake = new Fake(Draft, () => this.now); this.phones = {}; }
  make(k = 'hash') { return this.fake.object.make(gridRequest(), k); }
  async connect(phone, name) {
    const ws = await this.fake.open();
    await this.fake.say(ws, { type: 'join', id: key(phone), ...(name && { name }) });
    return this.phones[phone] = ws;
  }
  say(phone, type, more) { return this.fake.say(this.phones[phone], { type, ...more }); }
  view(phone) { return this.phones[phone].got.findLast(m => m.view).view; }
  no(phone) { return this.view(phone).you; }
  /** Phones that are there send pings. */
  wait(time, silent = []) { this.now += time; for (const [p, ws] of Object.entries(this.phones)) if (!ws.lost && !silent.includes(+p)) ws.pong = this.now; }
  get turn() { const v = this.view(1); return Object.keys(this.phones).find(p => this.no(p) === v.players[currentTurn(v.game).player].no); }
  async pick() {
    this.now += SECOND;
    const phone = this.turn, { game } = this.view(phone), turn = currentTurn(game), n = game.picks.length + 1;
    const slots = () => game.stages[game.stage].cards.flatMap((c, i) => c && game.owners[i] === null ? [i] : []).slice(0, turn.count);
    const msg = { n, ...(turn.type === 'grid' ? turn.lines[0] : { slots: slots() }) };
    await this.say(phone, 'pick', msg);
    return msg;
  }
}
async function started() {
  const s = new Service();
  await s.make();
  await s.connect(1);
  await s.connect(2, 'Ben');
  await s.say(1, 'start');
  return s;
}

export default function serviceTests(test, eq) {
  const service = (name, fn) => test(`service: ${name}`, fn);

  service('a whole draft, started again after every pick, and one write for each', async () => {
    const s = await started();
    while (s.view(1).phase === 'drafting') {
      s.fake.restart(); // as after 10 quiet seconds
      const before = s.fake.writes;
      await s.pick();
      eq(s.fake.writes, before + 1);
    }
    eq([s.view(2).game.picks.length, s.view(1).phase], [88, 'finished']);
    await s.say(1, 'saved');
    eq([s.fake.data.size, s.phones[1].closed], [2, null]);
    await s.say(2, 'saved');
    eq([s.fake.data.size, s.fake.alarmAt, s.phones[1].closed.code, s.phones[2].closed.code], [0, null, CLOSED.noDraft, CLOSED.noDraft]);
    // Nothing that happens afterwards writes to it.
    const { writes } = s.fake;
    for (const p of [1, 2]) { await s.say(p, 'saved'); await s.fake.hangUp(s.phones[p]); }
    await s.connect(1);
    eq([s.fake.writes, s.fake.data.size, s.phones[1].closed.code], [writes, 0, CLOSED.noDraft]);
  });
  service('the starter pack comes once, after joining, and an unknown code writes nothing', async () => {
    const s = await started();
    eq(s.phones[2].got.filter(m => m.starter).length, 1);
    const u = new Service();
    await u.connect(1, 'Ana');
    eq([u.phones[1].closed.code, u.fake.writes], [CLOSED.noDraft, 0]);
  });
  service('making a draft twice changes nothing, and another key gets nothing', async () => {
    const s = await started();
    await s.pick();
    const { writes } = s.fake;
    eq([await s.make(), await s.make('other'), s.fake.writes, s.view(1).game.picks.length], ['same', 'other', writes, 1]);
  });
  service('a crash in the middle: the picks are there, and a phone that doesn\'t come back is away after 5 minutes', async () => {
    const s = await started();
    for (let i = 0; i < 20 || +s.turn !== 2; i++) await s.pick();
    const picks = s.view(1).game.picks.length;
    s.fake.crash();
    await s.connect(1);
    eq([s.view(1).game.picks.length, s.view(1).players.map(p => p.connected).sort()], [picks, [false, true]]);
    const two = s.view(1).players.find(p => p.no !== 1).no;
    s.wait(AWAY - SECOND); await s.say(1, 'random', { player: two });
    eq(s.view(1).players.some(p => p.random), false);
    s.wait(SECOND); await s.say(1, 'random', { player: two });
    eq(s.view(1).players.some(p => p.random), true);
    await s.connect(2); await s.say(2, 'continue');
    eq(s.view(1).players.some(p => p.random), false);
  });
  service('a pick that can\'t be stored isn\'t shown, and counts once when it\'s sent again', async () => {
    const s = await started();
    s.fake.failing = () => { throw new Error('over the limit'); };
    const phone = s.turn, seen = [1, 2].map(p => s.phones[p].got.length);
    let failed = false;
    await s.pick().catch(() => { failed = true; });
    eq([failed, [1, 2].map(p => s.phones[p].got.length)], [true, seen]);
    s.fake.failing = null;
    await s.connect(phone);
    eq(s.view(phone).game.picks.length, 0);
    const msg = await s.pick();
    await s.say(phone, 'pick', msg);
    eq(s.view(phone).game.picks.length, 1);
  });
  service('a newer connection takes the seat, and the old one\'s end and messages don\'t count', async () => {
    const s = await started(), old = s.phones[2], count = s.fake.writes;
    await s.connect(2);
    eq(old.closed.code, CLOSED.elsewhere);
    await s.fake.say(old, { type: 'pick', n: 1, line: 'row', index: 0 });
    await s.fake.hangUp(old);
    eq([s.fake.writes, s.view(1).players.every(p => p.connected), s.view(1).game.picks.length], [count, true, 0]);
  });
  service('the last ping counts, also if the end of the connection is what starts the object again', async () => {
    for (const again of [false, true]) {
      const s = await started();
      while (+s.turn !== 1) await s.pick();
      s.wait(MINUTE); s.wait(AWAY - MINUTE, [2]);
      if (again) s.fake.restart();
      await s.fake.hangUp(s.phones[2]);
      s.wait(MINUTE - SECOND); await s.pick();
      const two = s.view(1).players.find(p => p.no !== 1);
      eq([s.now - s.fake.data.get('state').players.find(p => p.no === two.no).gone, two.connected], [AWAY, false]);
      await s.say(1, 'random', { player: two.no });
      eq(s.view(1).players.find(p => p.no === two.no).random, true);
    }
  });
  service('removed players and refused ones are told why', async () => {
    const s = new Service();
    await s.make(); await s.connect(1); await s.connect(2, 'Ben');
    await s.connect(3, 'Cleo');
    eq(s.phones[3].closed.code, CLOSED.full);
    await s.say(1, 'remove', { player: s.no(2) });
    eq(s.phones[2].closed.code, CLOSED.removed);
    await s.connect(2);
    eq(s.phones[2].closed.code, CLOSED.removed);
    await s.connect(3, 'Cleo');
    eq([s.phones[3].closed.code, s.view(1).players[1].name], [CLOSED.closed, null]);
  });
  service('odd messages and floods close the connection, and its player counts as disconnected', async () => {
    for (const bad of ['no json', '[]', '{"type":"x"}', '{"type":"join","id":"' + key(1) + '"}', `"${'x'.repeat(LIMITS.bytes)}"`]) {
      const s = await started();
      await s.fake.say(s.phones[2], bad);
      eq([s.phones[2].closed.code, s.view(1).players.filter(p => p.connected).length], [CLOSED.wrong, 1], bad.slice(0, 30));
    }
    const s = await started();
    s.now += LIMITS.burstTime;
    for (let i = 0; i < LIMITS.burst; i++) await s.say(2, 'look');
    eq(s.phones[2].closed, null);
    await s.say(2, 'look');
    eq(s.phones[2].closed.code, CLOSED.tooMany);
    const slow = await started();
    let n = 0;
    while (!slow.phones[1].closed) { slow.wait(SECOND); await slow.say(1, 'look'); n++; }
    eq(n, LIMITS.messages - 1); // join and start came before, and the last one is refused
    const first = await slow.fake.open();
    await slow.fake.say(first, { type: 'look' }); // not joined
    eq(first.closed.code, CLOSED.wrong);
  });
  service('only 10 connections can wait without joining, and the players keep theirs', async () => {
    const s = await started(), list = [];
    for (let i = 0; i < 15; i++) { s.now++; list.push(await s.fake.open()); }
    eq([list.map(ws => !!ws.closed), s.phones[1].closed], [[...Array(5).fill(true), ...Array(10).fill(false)], null]);
  });
  service('an expired draft is deleted by its alarm, or by whoever comes first', async () => {
    const s = await started();
    s.now += DAY; await s.pick();
    s.now = s.fake.alarmAt; await s.fake.object.alarm(); // a day too early, because of the pick
    eq([s.fake.data.size, s.fake.alarmAt > s.now], [2, true]);
    s.now = s.fake.alarmAt; await s.fake.object.alarm();
    eq([s.fake.data.size, s.phones[1].closed.code], [0, CLOSED.noDraft]);
    const u = await started();
    u.now += IDLE;
    await u.connect(1);
    eq([u.fake.data.size, u.phones[1].closed.code, await u.make('new')], [0, CLOSED.noDraft, 'none']);
  });
  service('device IDs never leave the service', async () => {
    const s = await started();
    await s.pick();
    const text = JSON.stringify([s.phones[1].got, s.phones[2].got]);
    eq([1, 2, 999].some(n => text.includes(key(n))), false);
  });

  service('the gate: 5 an hour, 15 a day and 50 for all, and nothing is written for those it refuses', async () => {
    let now = 20000 * DAY + HOUR;
    const gate = new Fake(Gate, () => now), count = (address, code) => gate.object.count(address, code);
    let code = 0;
    for (let i = 0; i < MOST.hour; i++) eq(await count('a', `c${code++}`), 0);
    const { writes } = gate;
    eq([await count('a', 'x'), await count('a', 'c0'), gate.writes], [3600, 0, writes]);
    gate.restart(); // it isn't only in memory
    for (let h = 0; h < 2; h++) { now += HOUR; for (let i = 0; i < MOST.hour; i++) eq(await count('a', `c${code++}`), 0); }
    now += HOUR;
    eq(await count('a', 'x'), 20 * HOUR / SECOND, 'the 16th');
    for (let i = 0; code < MOST.all; i++) eq(await count(`b${i}`, `c${code++}`), 0);
    eq([await count('new', 'x') > 0, await count('constructor', 'y') > 0], [true, true]);
    now = gate.alarmAt;
    eq(await count('a', 'x'), 0, 'a new day, also if the alarm is late');
    await gate.object.alarm();
    eq(gate.data.size, 0);
  });
  service('addresses: IPv6 counts by its first half', () => {
    eq(['1.2.3.4', '2001:db8:1:2:3:4:5:6', '2001:0db8:1:2::9', '2001:DB8::1', '::1', '2001:db8:0:0:1::'].map(counted),
      ['1.2.3.4', '2001:db8:1:2', '2001:db8:1:2', '2001:db8:0:0', '0:0:0:0', '2001:db8:0:0']);
  });
  service('the worker: every answer to the app can be read, and only allowed requests get through', async () => {
    const drafts = new Map(), gate = new Fake(Gate, () => 20000 * DAY + HOUR);
    const env = { APP: 'https://app.example', NEW_DRAFTS: 'on', REQUESTS: { limit: async () => ({ success: true }) }, GATE: { getByName: () => gate.object },
      DRAFTS: { getByName: code => { if (!drafts.has(code)) drafts.set(code, new Fake(Draft, () => 20000 * DAY)); return drafts.get(code).object; } } };
    // A page may not set Origin on a real Request, so this is only what the worker reads.
    const ask = async (method, path, body, origin = env.APP, more = {}) => {
      const headers = new Map(Object.entries({ origin, 'cf-connecting-ip': '1.2.3.4', ...more }));
      const real = body === undefined ? null : new Response(body);
      const r = await worker.fetch({ method, url: `https://draft.example${path}`, headers: { get: n => headers.get(n.toLowerCase()) ?? null }, body: real?.body && chunks(real.body) }, env);
      return [r.status, r.status === 204 ? null : await r.json(), r.headers.get('Access-Control-Allow-Origin')];
    };
    const body = JSON.stringify(gridRequest()), post = (b = body, ...more) => ask('POST', '/v1/drafts', b, ...more);
    const [status, { code }, cors] = await post();
    eq([status, /^[2-9a-km-np-z]{8}$/.test(code), cors], [201, true, env.APP]);
    eq([await post(), drafts.size, gate.data.get('today').codes.length], [[201, { code }, env.APP], 1, 1]);
    eq([(await post('{'))[0], (await post('{}'))[0], (await post(' '.repeat(32 * 1024 + 1)))[0], (await post(body, env.APP, { 'content-length': '99999' }))[0]], [400, 400, 413, 413]);
    eq([(await post(body, 'https://evil.example'))[0], (await post(body, 'http://localhost.evil.example'))[0], (await post(body, 'http://localhost:8766'))[0]], [403, 403, 201]);
    eq([(await ask('OPTIONS', '/v1/drafts'))[0], (await ask('GET', '/v1/drafts'))[0], (await ask('GET', '/'))[0], (await ask('GET', `/v1/drafts/${code}/live`))[0]], [204, 405, 404, 426]);
    for (let i = 1; i < MOST.hour; i++) eq((await post(JSON.stringify({ ...gridRequest(), draftKey: key(i) })))[0], 201);
    eq(await post(JSON.stringify({ ...gridRequest(), draftKey: key(50) })), [429, { error: 'Too many new drafts.', wait: 3600 }, env.APP]);
    env.NEW_DRAFTS = 'off';
    eq((await post())[0], 503);
    env.REQUESTS.limit = async () => ({ success: false });
    eq((await post())[0], 429);
    env.REQUESTS.limit = async () => { throw new Error('secret'); };
    eq(await post(), [500, { error: 'Something went wrong.' }, env.APP]);
    // Whether a draft can be started: nothing is written, and it fails when drafts would.
    const check = async (...more) => (await ask('GET', '/v1/status', undefined, ...more)).slice(0, 2);
    Object.assign(env, { NEW_DRAFTS: 'on', REQUESTS: { limit: async () => ({ success: true }) } });
    const { writes } = gate;
    eq([await check(), await check(env.APP, { 'cf-connecting-ip': '5.6.7.8' }), await check('https://evil.example'), gate.writes],
      [[429, { error: 'Too many new drafts.', wait: 3600 }], [200, {}], [403, { error: 'Not allowed from here.' }], writes]);
    eq((await ask('POST', '/v1/status', '{}'))[0], 405);
    env.NEW_DRAFTS = 'off';
    eq((await check())[0], 503);
    Object.assign(env, { NEW_DRAFTS: 'on', GATE: { getByName: () => ({ wait: async () => { throw new Error('over the daily limit'); } }) } });
    eq((await check())[0], 500);
  });
}

/** A body that can be read with for await in every browser. */
async function* chunks(body) { const r = body.getReader(); for (;;) { const { done, value } = await r.read(); if (done) return; yield value; } }
