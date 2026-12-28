// Runs the draft service on this computer, kills it in the middle of a draft, and tries its limits. From this folder: node crash.mjs
// With "whole" behind it, the draft with 10 players is played to the end, which takes about a minute more.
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

const WINDOWS = process.platform === 'win32';
let server;
async function up() {
  server = spawn(process.execPath, [join(service, 'node_modules/wrangler/bin/wrangler.js'), 'dev', '--port', PORT, '--persist-to', store, '--inspector-port', PORT + 1],
    { cwd: service, env: { ...process.env, CI: '1' }, stdio: 'ignore', detached: !WINDOWS });
  for (let i = 0; i < 100; i++) { try { await fetch(BASE); return; } catch { await sleep(200); } }
  throw new Error('the service didn\'t start');
}
/** Ends it without any warning, with the processes it started. */
function kill() {
  if (WINDOWS) return spawnSync('taskkill', ['/pid', server.pid, '/T', '/F']);
  try { process.kill(-server.pid, 'SIGKILL'); } catch (e) { if (e.code !== 'ESRCH') throw e; } // it has ended already
}
process.on('SIGINT', () => { kill(); process.exit(1); });

let code = 10000;
const packs = [...Array(15).fill(['corp', 9]), ...Array(2).fill(['agenda', 15]), ...Array(21).fill(['runner', 9])]
  .map(([kind, n]) => ({ kind, round: 1, seat: 1, cards: Array.from({ length: n }, () => String(code++)) }));
const request = (id, draftKey = hex()) => ({ type: 'grid', draftKey, host: { id, name: 'Ana' }, players: 2, packs, starter: [] });
/** Normal packs for 10 players, every card different. */
const normalRequest = id => ({ ...request(id), type: 'normal', players: 10, packs: [['corp', 3], ['agenda', 1], ['runner', 4]].flatMap(([kind, rounds]) => Array.from({ length: rounds * 10 },
  (_, i) => ({ kind, round: Math.floor(i / 10) + 1, seat: i % 10 + 1, cards: Array.from({ length: 15 }, () => String(code++)) }))) });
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
  async until(done, tries = 500) { for (let i = 0; i < tries; i++) { if (done()) return; await sleep(10); } throw new Error(`no answer in ${tries / 100} seconds`); }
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
  await step('normal packs with 10 connections, killed in the middle: every pick counts once', async () => {
    const id = hex(), { status, code: at } = await post(normalRequest(id)), rounds = process.argv.includes('whole') ? 8 : 2, table = [new Phone(at, id)];
    eq(status, 201, 'new draft');
    await table[0].connect();
    for (let i = 1; i < 10; i++) { table.push(new Phone(at)); await table[i].connect(`P${i}`); }
    table[0].say('start');
    for (const p of table) await p.until(() => p.view.phase === 'drafting');
    let slowest = 0;
    // Everyone picks as soon as they can, but not faster than the service allows.
    const play = until => Promise.all(table.map(async p => {
      while (p.picks < until) {
        await p.until(() => p.view.game.pack, 6000);
        const n = p.picks + 1, from = Date.now();
        p.say('pick', { n, card: p.view.game.pack[n % p.view.game.pack.length] });
        await p.until(() => p.picks === n);
        slowest = Math.max(slowest, Date.now() - from);
        await sleep(550);
      }
    }));
    await play(8);
    const before = table.map(p => p.view.game.picks);
    kill();
    for (const p of table) await p.until(() => p.closed);
    await up();
    await Promise.all(table.map(p => p.connect())); // all at once
    eq(table.map(p => p.view.game.picks), before, 'picks');
    await play(15 * rounds);
    const all = table.flatMap(p => p.view.game.picks);
    eq([all.length, new Set(all).size], [150 * rounds, 150 * rounds], 'cards');
    if (rounds === 8) eq(table.map(p => p.view.phase), Array(10).fill('finished'), 'phase');
    table[0].say('end');
    for (const p of table) await p.until(() => p.closed);
    return `${all.length} picks, the slowest answer took ${slowest} ms`;
  });
  await step('the 6th draft in an hour is refused', async () => {
    for (let i = 3; i <= 5; i++) eq((await post(request(hex()))).status, 201, `draft ${i}`);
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
  await step('on disk: 2 values and an alarm for each of the 3 drafts that are left, and nothing of the others', async () => {
    const all = stored(), full = all.filter(s => s.includes('_cf_KV 2'));
    eq([full.length, all.filter(s => !full.includes(s) && /[1-9]/.test(s))], [3, []], all.join(' | '));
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
