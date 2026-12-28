// Runs the draft service on this computer, kills it in the middle of a draft, and tries its limits. From this folder: node crash.mjs
// It uses a port and a storage folder of its own, so it doesn't touch a service that's already running, or its drafts. About a minute.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { currentTurn, openSlots, packSlots } from '../../static/draft/rules.js';

const PORT = 8790, BASE = `http://127.0.0.1:${PORT}`, ORIGIN = 'http://localhost:8766';
const service = join(import.meta.dirname, '../../service'), store = mkdtempSync(join(tmpdir(), 'draft-service-'));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const hex = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');
const eq = (a, b, what) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`${what}: got ${JSON.stringify(a)}, expected ${JSON.stringify(b)}`); };

let server;
async function up() {
  server = spawn(process.execPath, [join(service, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--port', PORT, '--persist-to', store, '--inspector-port', PORT + 1],
    { cwd: service, env: { ...process.env, CI: '1' }, stdio: 'ignore' });
  for (let i = 0; i < 100; i++) { try { await fetch(BASE); return; } catch { await sleep(200); } }
  throw new Error('the service didn\'t start');
}
/** Ends it without any warning, with the processes it started. */
const kill = () => process.platform === 'win32' ? spawnSync('taskkill', ['/pid', server.pid, '/T', '/F']) : server.kill('SIGKILL');

let code = 10000;
const packs = [...Array(15).fill(['corp', 9]), ...Array(2).fill(['agenda', 15]), ...Array(21).fill(['runner', 9])]
  .map(([kind, n]) => ({ kind, round: 1, seat: 1, cards: Array.from({ length: n }, () => String(code++)) }));
const request = (id, draftKey = hex()) => ({ type: 'grid', draftKey, host: { id, name: 'Ana' }, players: 2, packs, starter: [] });
async function post(body, more = {}) {
  const r = await fetch(`${BASE}/v1/drafts`, { method: 'POST', headers: { Origin: ORIGIN, 'Content-Type': 'application/json', ...more }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { status: r.status, ...await r.json() };
}

class Phone {
  constructor(draft, id = hex()) { this.draft = draft; this.id = id; }
  async connect(name) {
    this.view = this.closed = null;
    const ws = this.ws = new WebSocket(`ws://127.0.0.1:${PORT}/v1/drafts/${this.draft}/live`, { headers: { Origin: ORIGIN } });
    ws.onopen = () => ws.send(JSON.stringify({ type: 'join', id: this.id, ...(name && { name }) }));
    ws.onmessage = ({ data }) => { if (data !== 'pong') this.view = JSON.parse(data).view; };
    ws.onclose = e => { if (ws === this.ws) this.closed = e.code; };
    await this.until(() => this.view || this.closed);
  }
  async until(done) { for (let i = 0; i < 500; i++) { if (done()) return; await sleep(10); } throw new Error('no answer in 5 seconds'); }
  say(type, more) { this.ws.send(JSON.stringify({ type, ...more })); }
  get picks() { return this.view.game.picks.length; }
  get turn() { return this.view.players[currentTurn(this.view.game).player].no === this.view.you; }
  pick() {
    const { game } = this.view, t = currentTurn(game), left = () => packSlots(game.stages[game.stage], t.pack).filter(i => game.owners[i] === null).slice(0, t.count);
    this.say('pick', { n: game.picks.length + 1, ...(t.type === 'grid' ? t.lines.find(l => openSlots(game, l).length) : { slots: left() }) });
  }
}
async function draft() {
  const id = hex(), r = await post(request(id));
  eq(r.status, 201, 'new draft');
  const phones = [new Phone(r.code, id), new Phone(r.code)];
  await phones[0].connect(); await phones[1].connect('Ben');
  phones[0].say('start');
  for (const p of phones) await p.until(() => p.view.phase === 'drafting');
  return phones;
}
async function pick(phones) {
  const n = phones[0].picks + 1, p = phones.find(q => q.turn);
  p.pick();
  for (const q of phones) await q.until(() => q.picks === n);
  await sleep(150);
}
/** What every draft has on disk, as table: rows, without what wrangler keeps for itself. Only when the service is stopped. */
function stored() {
  const files = readdirSync(store, { recursive: true }).filter(f => /Draft.*\.sqlite$/.test(f) && !f.includes('metadata'));
  return files.map(f => {
    const db = new DatabaseSync(join(store, f));
    try {
      return db.prepare("select name from sqlite_master where type = 'table'").all().filter(({ name }) => !name.startsWith('__miniflare')).map(({ name }) => `${name} ${db.prepare(`select count(*) as n from "${name}"`).get().n}`).sort().join(', ');
    } finally { db.close(); }
  });
}

const step = async (name, fn) => { const note = await fn(); console.log(`ok  ${name}${note ? `: ${note}` : ''}`); };
try {
  await up();
  let phones;
  await step('killed 3 times during a draft: every pick that was shown is still there', async () => {
    phones = await draft();
    for (let k = 1; k <= 3; k++) {
      for (let i = 0; i < 7; i++) await pick(phones);
      kill();
      for (const p of phones) await p.until(() => p.closed);
      await up();
      await phones[0].connect(); await phones[1].connect();
      eq(phones.map(p => p.picks), [7 * k, 7 * k], 'picks');
      eq(phones[0].view.players.map(p => p.connected), [true, true], 'connected');
    }
  });
  await step('killed right after a pick was sent: it\'s there or not, and counts once when it\'s sent again', async () => {
    const before = phones[0].picks, p = phones.find(q => q.turn), { game } = p.view;
    p.pick(); await sleep(5); kill();
    await up();
    await phones[0].connect(); await phones[1].connect();
    const there = phones[0].picks - before;
    if (there !== 0 && there !== 1) throw new Error(`${there} picks`);
    p.say('pick', { n: before + 1, ...currentTurn(game).lines?.[0] });
    await p.until(() => p.picks === before + 1);
    return there ? 'it was there' : 'it was not there';
  });
  await step('a connection that closes while the draft sleeps is noticed, and the draft goes on', async () => {
    await sleep(12e3);
    phones[1].ws.close();
    await phones[0].until(() => phones[0].view.players.some(p => !p.connected));
    await phones[1].connect();
    await pick(phones);
  });
  await step('an unknown code is refused', async () => {
    const p = new Phone('22222222');
    await p.connect('Eve');
    eq(p.closed, 4001, 'code');
  });
  await step('a flood closes the connection', async () => {
    for (let i = 0; i < 30; i++) phones[1].say('look');
    await phones[1].until(() => phones[1].closed);
    eq(phones[1].closed, 4006, 'code');
    await phones[1].connect();
  });
  await step('huge and odd requests are refused', async () => {
    eq([(await post('x'.repeat(40000))).status, (await post('{')).status, (await post('{}')).status], [413, 400, 400], 'status');
    eq((await fetch(`${BASE}/v1/drafts`, { method: 'POST', body: '{}' })).status, 403, 'without an origin');
  });
  await step('ended by the host: both phones are told', async () => {
    phones[0].say('end');
    for (const p of phones) { await p.until(() => p.closed); eq(p.closed, 4001, 'code'); }
  });
  await step('the 6th draft in an hour is refused', async () => {
    for (let i = 2; i <= 5; i++) eq((await post(request(hex()))).status, 201, `draft ${i}`);
    const r = await post(request(hex()));
    eq([r.status, r.wait > 3000], [429, true], 'the 6th');
  });
  await step('60 requests a minute', async () => {
    const answers = [];
    for (let i = 0; i < 70; i++) answers.push((await fetch(`${BASE}/x`, { headers: { Origin: ORIGIN } })).status);
    eq(answers.at(-1), 429, 'the last one');
    return `${answers.filter(s => s === 404).length} more were let through`;
  });
  kill(); await sleep(1000);
  await step('on disk: 2 values and an alarm for each of the 4 drafts that are left, and nothing of the others', async () => {
    const all = stored(), full = all.filter(s => s.includes('_cf_KV 2'));
    eq([full.length, all.filter(s => !full.includes(s) && /[1-9]/.test(s))], [4, []], all.join(' | '));
    return [...new Set(all)].map(s => s || 'empty').join(' | ');
  });
  console.log('All passed');
} catch (e) {
  console.log(`FAILED: ${e.stack}`);
  process.exitCode = 1;
} finally {
  kill();
  await sleep(500);
  rmSync(store, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  process.exit();
}
