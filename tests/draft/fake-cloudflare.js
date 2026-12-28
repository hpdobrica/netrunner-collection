// A small stand-in for what service/draft.js and gate.js need from Cloudflare, so they can be tested here, with a clock that the test sets.
// It behaves as their documentation says. What Cloudflare really does is tested with the service itself, see tests/service/.
export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }

class Socket {
  constructor() { this.got = []; this.closed = null; this.attached = null; this.pong = null; }
  serializeAttachment(value) { this.attached = structuredClone(value); }
  deserializeAttachment() { return structuredClone(this.attached); }
  send(text) { if (this.closed) throw new TypeError('closed'); this.got.push(JSON.parse(text)); }
  close(code, reason) { this.closed ??= { code, reason }; }
}

/** One object with its storage. restart(): it's removed from memory and started again, crash(): the connections are lost too. */
export class Fake {
  constructor(Class, clock) { this.Class = Class; this.clock = clock; this.data = new Map(); this.alarmAt = null; this.sockets = []; this.writes = 0; this.restart(); }
  restart() {
    const fake = this;
    globalThis.WebSocketRequestResponsePair ??= class {};
    globalThis.WebSocketPair = class { constructor() { this[0] = {}; this[1] = new Socket(); } };
    const storage = {
      kv: { get: k => structuredClone(fake.data.get(k)), put: (k, v) => { fake.failing?.(); fake.writes++; fake.data.set(k, structuredClone(v)); } },
      setAlarm: t => { fake.writes++; fake.alarmAt = t; },
      deleteAll: async () => { fake.data.clear(); fake.alarmAt = null; },
    };
    this.object = new this.Class({ storage, setWebSocketAutoResponse() {}, acceptWebSocket: ws => fake.sockets.push(ws),
      getWebSockets: () => fake.sockets.filter(ws => !ws.lost), getWebSocketAutoResponseTimestamp: ws => ws.pong && new Date(ws.pong) }, {});
    this.object.time = this.clock;
  }
  crash() { for (const ws of this.sockets) { ws.lost = true; ws.closed ??= { code: 1006 }; } this.restart(); }
  /** A phone opens a connection. */
  async open() { await this.object.fetch().catch(e => { if (!(e instanceof RangeError)) throw e; }); return this.sockets.at(-1); }
  say(ws, msg) { return this.object.webSocketMessage(ws, typeof msg === 'string' ? msg : JSON.stringify(msg)); }
  /** The connection ends, and Cloudflare notices. */
  async hangUp(ws) { ws.lost = true; ws.closed ??= { code: 1006 }; await this.object.webSocketClose(ws); }
}
