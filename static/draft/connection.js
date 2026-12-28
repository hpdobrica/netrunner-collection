// The app's side of the draft service: where it is, starting an online draft, and the connection during one. See "Messages and connections"
// in docs/draft-service-spec.md. No page or storage access.

// The address of the draft service. Without one, the app doesn't offer online drafts. While developing, the local server gives one: see README.
const PUBLISHED = 'https://netrunner-draft-api.dobrica.sh';
export const SERVICE = globalThis.document?.querySelector('meta[name="draft-service"]')?.content || PUBLISHED;

/** 128 random bits as text: a device ID or a draft key. */
export const randomKey = () => [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join('');

/** Asks whether a draft could be started now. -> null, or { problem } with 'offline', or 'wait', 'off' or 'unreachable' as in startDraft. */
export async function checkService(ask = (...a) => fetch(...a)) {
  if (globalThis.navigator?.onLine === false) return { problem: 'offline' };
  try {
    const res = await ask(`${SERVICE}/v1/status`, { cache: 'no-store', signal: AbortSignal.timeout(10e3) });
    if (res.ok) return null;
    if (res.status === 429) return { problem: 'wait', wait: (await res.json()).wait };
    return { problem: res.status === 503 ? 'off' : 'unreachable' };
  } catch {
    return { problem: 'unreachable' }; // also over Cloudflare's daily limit: the app can't read its error pages
  }
}

/**
 * Asks the service to start a draft. r: the record of the draft set. -> { code }, or { problem } with 'taken' (try again with another key),
 * 'wait' (too many drafts, with wait: seconds), 'invalid' (with why), 'off', or 'unreachable': then it may have worked, so try again with the same key.
 */
export async function startDraft({ key, id, name, r }) {
  const body = { type: r.type, draftKey: key, host: { id, name }, players: r.players,
    packs: r.packs.map(({ kind, round, seat, cards }) => ({ kind, round, seat, cards })), starter: r.starter || [] };
  let status, answer;
  try {
    const res = await fetch(`${SERVICE}/v1/drafts`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(15e3) });
    status = res.status;
    answer = await res.json();
  } catch {
    return { problem: 'unreachable' };
  }
  if (status === 201) return { code: answer.code };
  if (status === 409) return { problem: 'taken' };
  if (status === 429) return { problem: 'wait', wait: answer.wait };
  if (status === 400 || status === 413) return { problem: 'invalid', why: answer.error };
  return { problem: status === 503 ? 'off' : 'unreachable' };
}

const WRONG = 4000; // a message the service doesn't know
/** After these the app doesn't connect again by itself. */
const STOPS = { 4001: 'noDraft', 4002: 'closed', 4003: 'full', 4004: 'removed', 4005: 'elsewhere' };
const PING = 30e3, ANSWER = 10e3, LOOK = 60e3, LONGEST_WAIT = 60e3;
const QUIET = PING + ANSWER; // after this long without a word, a connection is taken for lost at once

const browser = {
  socket: url => new WebSocket(url),
  now: () => Date.now(),
  after: (ms, fn) => { const t = setTimeout(fn, ms); return () => clearTimeout(t); },
  random: Math.random,
};

/**
 * The connection of a phone to its draft, which it keeps up by itself.
 *   joinMessage()    the first message of each connection
 *   nothingToDo()    whether to ask for news once a minute, because nothing else would show that someone silently disappeared
 *   onView(message)  something came from the service: { view, heard, starter? }
 *   onChange()       state changed: 'connecting', 'open', 'lost' (it was open before) or 'stopped' (see why)
 */
export class Connection {
  constructor({ code, joinMessage, nothingToDo, onView, onChange, service = SERVICE, env = browser }) {
    Object.assign(this, { joinMessage, nothingToDo, onView, onChange, env });
    this.url = `${service.replace(/^http/, 'ws')}/v1/drafts/${code}/live`;
    this.state = 'connecting';
    this.why = null;
    this.failed = 0;    // tries in a row that led nowhere
    this.pending = null; // a pick that was sent and has no answer yet
    this.timers = new Map();
  }

  open() {
    this.drop();
    if (this.state === 'stopped') { this.state = 'connecting'; this.why = null; }
    this.joined = false;
    this.sent = 0;       // messages on this connection. The service says with each view how many it has dealt with
    let ws;
    try { ws = this.ws = this.env.socket(this.url); } catch { return this.lose(); }
    // What an old connection still says is ignored.
    const mine = fn => e => { if (ws === this.ws) fn(e); };
    ws.onopen = mine(() => { this.sent++; ws.send(JSON.stringify(this.joinMessage())); });
    ws.onmessage = mine(e => this.hear(e.data));
    ws.onclose = mine(e => {
      if (e.code === WRONG) this.pending = null; // sending it again wouldn't help
      if (STOPS[e.code]) this.stop(STOPS[e.code]); else this.lose();
    });
    this.timer('answer', ANSWER, () => this.lose());
  }

  hear(data) {
    this.heard = this.env.now();
    if (data === 'pong') { this.timer('pong'); this.failed = 0; return; }
    const message = JSON.parse(data), first = !this.joined;
    // Without that, a view that someone else caused would pass for the answer to what was just sent.
    const answered = message.heard >= this.sent;
    if (answered) this.timer('answer');
    if (first) {
      this.joined = true;
      this.state = 'open';
      this.every('ping', PING, () => this.ping());
      this.every('look', LOOK, () => { if (this.nothingToDo()) this.say({ type: 'look' }); });
    } else this.failed = 0; // not after the first one: a service that never stores the pick would be asked again and again without a wait
    // A pick that got lost is sent again. If it isn't in the answer, it was refused.
    const open = this.pending && message.view.phase === 'drafting' && message.view.game.picks.length < this.pending.n;
    const again = open && first ? this.pending : null;
    this.pending = again || (open && !answered ? this.pending : null);
    this.onView(message);
    if (again && this.pending === again) this.say(again);
  }

  /** Sends a message that has an answer. Returns whether there's a connection to send it on. */
  say(message) {
    if (this.state !== 'open') return false;
    this.sent++;
    this.ws.send(JSON.stringify(message));
    if (!this.timers.has('answer')) this.timer('answer', ANSWER, () => this.lose());
    return true;
  }
  /** Sends a pick, which has its number n. It's sent again if the connection is lost before the answer. */
  pick(pick) {
    const message = { type: 'pick', ...pick };
    if (this.say(message)) this.pending = message;
  }
  ping() {
    if (this.state !== 'open') return;
    this.ws.send('ping');
    if (!this.timers.has('pong')) this.timer('pong', ANSWER, () => this.lose());
  }

  /** The app is in front again, or the device is online again: phones cut connections without telling anyone. */
  back() {
    if (this.state === 'stopped') return;
    if (this.timers.has('retry')) this.open();
    else if (this.state === 'open' && this.env.now() - this.heard > QUIET) { this.state = 'lost'; this.open(); this.onChange(); }
    else this.ping();
  }

  /** Tries again after a while, longer each time and never exactly together with other phones. */
  lose() {
    this.drop();
    if (this.state === 'open') this.state = 'lost';
    const wait = Math.min(LONGEST_WAIT, 1000 * 2 ** this.failed++) * (0.5 + this.env.random() / 2);
    this.timer('retry', wait, () => this.open());
    this.onChange();
  }
  stop(why) {
    this.end();
    this.state = 'stopped';
    this.why = why;
    this.onChange();
  }
  /** Ends it for good, without telling anyone. */
  end() { this.drop(); this.pending = null; }

  /** Lets go of the current connection and everything that waits for it. */
  drop() {
    for (const cancel of this.timers.values()) cancel();
    this.timers.clear();
    const ws = this.ws;
    this.ws = null;
    try { ws?.close(); } catch { /* it's closed already */ }
  }
  /** Sets a timer in place of the one with this name, or only stops that one. */
  timer(name, ms, fn) {
    this.timers.get(name)?.();
    this.timers.delete(name);
    if (fn) this.timers.set(name, this.env.after(ms, () => { this.timers.delete(name); fn(); }));
  }
  every(name, ms, fn) { this.timer(name, ms, () => { this.every(name, ms, fn); fn(); }); }
}
