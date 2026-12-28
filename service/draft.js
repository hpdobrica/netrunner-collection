// The Durable Object of one draft: its connections, its storage and when it's deleted. The rules are in table.js.
//
// It's removed from memory after about 10 quiet seconds while its connections stay open, and started again by the next message. So
// everything that counts is in storage, or attached to a connection, and it never uses setTimeout or setInterval.
import { DurableObject } from 'cloudflare:workers';
import { act, checkMessage, expires, Invalid, join, left, newDraft, restarted, view } from './table.js';

/** Why a connection is closed. The app decides by these whether it connects again. */
export const CLOSED = { wrong: 4000, noDraft: 4001, closed: 4002, full: 4003, removed: 4004, elsewhere: 4005, tooMany: 4006 };
export const LIMITS = { bytes: 1024, burst: 20, burstTime: 10e3, messages: 1000, waiting: 10 };

const random = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

export class Draft extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.time = () => Date.now(); // the tests set another clock
    this.kv = ctx.storage.kv;
    this.draft = this.kv.get('packs') ?? null;
    this.state = this.kv.get('state') ?? null;
    this.fresh = true; // nothing happened since it started
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
  }

  // --- Called by the worker

  /** Whether a draft is stored here: 'none', 'same' if it has this key, or 'other'. */
  async holds(key) {
    if (this.draft && this.time() >= expires(this.state)) await this.erase();
    return !this.draft ? 'none' : this.draft.key === key ? 'same' : 'other';
  }

  /** Stores a new draft, unless there is one. The same answers as holds(), 'none' if it was stored. */
  async make(body, key) {
    const there = await this.holds(key);
    if (there !== 'none') return there;
    const { draft, state } = newDraft(body, key, this.time());
    // Without an await in between, so all of it is stored or nothing.
    this.kv.put('packs', draft);
    this.kv.put('state', state);
    this.ctx.storage.setAlarm(expires(state));
    this.draft = draft;
    this.state = state;
    return 'none';
  }

  /**
   * Opens a connection. Browsers don't tell a page why that failed, so it's always opened, also if there's no draft here. Then the first message
   * is answered by closing it with a reason. Closing it at once would leave the phone waiting for seconds until it's really closed.
   */
  async fetch() {
    const { 0: client, 1: server } = new WebSocketPair();
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ no: null, at: this.time(), count: 0, burst: 0, from: 0 });
    // Only so many that haven't joined yet. The oldest makes room.
    const waiting = this.open().filter(([ws, a]) => a.no === null && ws !== server).sort(([, a], [, b]) => a.at - b.at);
    while (waiting.length >= LIMITS.waiting) this.close(waiting.shift()[0], 'tooMany');
    return new Response(null, { status: 101, webSocket: client });
  }

  // --- Called by Cloudflare

  async webSocketMessage(ws, text) {
    const a = ws.deserializeAttachment();
    if (!a || a.out) return; // closed a moment ago
    const now = this.time(), again = now - a.from < LIMITS.burstTime;
    const next = { ...a, at: now, count: a.count + 1, burst: again ? a.burst + 1 : 1, from: again ? a.from : now };
    ws.serializeAttachment(next);
    if (next.count > LIMITS.messages || next.burst > LIMITS.burst) return this.lose(ws, 'tooMany');
    if (await this.isOver()) return this.close(ws, 'noDraft');
    let msg;
    try {
      if (typeof text !== 'string' || text.length > LIMITS.bytes) throw new Invalid('Too large.');
      msg = JSON.parse(text);
      checkMessage(this.draft, msg);
      if ((a.no === null) !== (msg.type === 'join')) throw new Invalid('Join first, and once.');
    } catch (e) {
      if (!(e instanceof Invalid || e instanceof SyntaxError)) throw e;
      return this.lose(ws, 'wrong');
    }
    this.wake();
    if (msg.type === 'join') return this.join(ws, next, msg);

    const r = act(this.draft, this.state, a.no, msg, this.now());
    if (r.end) return this.erase();
    const changed = this.save(r.state);
    if (r.removed !== null) for (const [other, b] of this.open()) if (b.no === r.removed) this.close(other, 'removed');
    this.send(changed ? null : ws);
  }

  async webSocketClose(ws) { this.gone(ws); }
  async webSocketError(ws) { this.gone(ws); }

  /** Comes when the draft could have expired. Picks since then have moved that time, and then it's set again. */
  async alarm() {
    try {
      if (await this.isOver()) return;
      this.ctx.storage.setAlarm(expires(this.state));
    } catch {
      // Cloudflare gives up after a few failures, so this isn't one.
      this.ctx.storage.setAlarm(this.time() + 3600e3);
    }
  }

  // --- The rest

  /** Whether there's no draft here. Deletes it if its time is up. */
  async isOver() {
    if (this.draft && this.time() >= expires(this.state)) await this.erase();
    return !this.draft;
  }

  join(ws, attached, { id, name }) {
    const r = join(this.draft, this.state, name === undefined ? { id } : { id, name }, this.now());
    if (r.refused) return this.close(ws, r.refused);
    for (const [other, b] of this.open()) if (b.no === r.no) this.close(other, 'elsewhere');
    ws.serializeAttachment({ ...attached, no: r.no });
    this.save(r.state);
    this.tell(ws, r.no, { starter: this.draft.starter });
    this.send(null, ws); // the others see who is connected
  }

  /** A connection ended. */
  gone(ws) {
    const a = ws.deserializeAttachment();
    if (!a || a.out) return; // replaced or refused
    this.out(ws, a);
    if (a.no === null || !this.draft) return;
    const last = this.lastSeen(ws, a);
    this.wake([a.no, last]);
    this.save(left(this.state, a.no, last, this.time()));
    this.send(null);
  }

  /** The first thing after a start: players whose connection was lost in a crash are gone from now on. closing: the player and time of a connection that just closed. */
  wake(closing) {
    if (!this.fresh) return;
    this.fresh = false;
    const now = this.now();
    if (closing) now.seen.set(...closing);
    this.save(restarted(this.state, now));
  }

  /** The connections that aren't closed yet: [ws, what's attached]. */
  open() { return this.ctx.getWebSockets().map(ws => [ws, ws.deserializeAttachment()]).filter(([, a]) => a && !a.out); }
  lastSeen(ws, a) { return Math.max(a.at, this.ctx.getWebSocketAutoResponseTimestamp(ws)?.getTime() ?? 0); }
  /** What the rules need to know, see ctx in table.js. */
  now() { return { now: this.time(), random, seen: new Map(this.open().filter(([, a]) => a.no !== null).map(([ws, a]) => [a.no, this.lastSeen(ws, a)])) }; }

  /** Stores a new state, before anyone is told. Cloudflare holds back what's sent until it's really on disk. */
  save(state) {
    if (state === this.state) return false;
    this.kv.put('state', state);
    this.state = state;
    return true;
  }

  /** Sends their view to one connection, or to all but one. */
  send(only, but) {
    for (const [ws, a] of this.open()) if (a.no !== null && ws !== but && (!only || ws === only)) this.tell(ws, a.no);
  }
  tell(ws, no, more = {}) {
    // heard: how many messages of this connection are done, so the phone knows which of them this answers.
    try { ws.send(JSON.stringify({ view: view(this.draft, this.state, no, this.now()), heard: ws.deserializeAttachment().count, ...more })); } catch { /* it's closing */ }
  }

  /** From now on nothing that this connection still says or does counts. */
  out(ws, a) { try { ws.serializeAttachment({ ...a, out: true }); } catch { /* it's closed already */ } }
  close(ws, why) {
    this.out(ws, ws.deserializeAttachment());
    try { ws.close(CLOSED[why], why); } catch { /* it's closed already */ }
  }
  /** Closes a connection that did something wrong. Its player counts as disconnected. */
  lose(ws, why) {
    this.gone(ws);
    this.close(ws, why);
  }

  /** Deletes the draft. First from memory, so nothing that happens meanwhile can write to it again. */
  async erase() {
    this.draft = this.state = null;
    for (const [ws] of this.open()) this.close(ws, 'noDraft');
    await this.ctx.storage.deleteAll(); // the alarm too
  }
}
