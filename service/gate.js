// The Durable Object that counts new drafts, so one flood can't use up the free plan. There is only one, for everybody.
import { DurableObject } from 'cloudflare:workers';

export const MOST = { hour: 5, day: 15, all: 50 };
const HOUR = 3600e3, DAY = 24 * HOUR;

export class Gate extends DurableObject {
  time() { return Date.now(); } // the tests set another clock

  /** The counts of today, which start again at midnight UTC. mine: when this address started its drafts. */
  counts(address) {
    const now = this.time(), day = Math.floor(now / DAY), stored = this.ctx.storage.kv.get('today');
    const today = stored?.day === day ? stored : { day, codes: [], by: {} };
    return { now, day, midnight: (day + 1) * DAY, stored, today, mine: Object.hasOwn(today.by, address) ? today.by[address] : [] };
  }

  /** -> 0 if this address may start a draft now, or after how many seconds to try again. Writes nothing. */
  async wait(address) { return this.waitIn(this.counts(address)); }

  waitIn({ now, midnight, today, mine }) {
    const seconds = until => Math.ceil((until - now) / 1000);
    if (today.codes.length >= MOST.all || mine.length >= MOST.day) return seconds(midnight);
    const hour = mine.filter(t => now - t < HOUR);
    return hour.length >= MOST.hour ? seconds(Math.min(hour[0] + HOUR, midnight)) : 0;
  }

  /** Counts a new draft for an address. The same code counts once. -> as wait(). If it isn't 0, nothing is written. */
  async count(address, code) {
    const counts = this.counts(address), { now, day, midnight, stored, today, mine } = counts;
    if (today.codes.includes(code)) return 0;
    const wait = this.waitIn(counts);
    if (wait) return wait;
    this.ctx.storage.kv.put('today', { day, codes: [...today.codes, code], by: { ...today.by, [address]: [...mine, now] } });
    if (today !== stored) this.ctx.storage.setAlarm(midnight);
    return 0;
  }

  /** At midnight: deletes the addresses. */
  async alarm() { await this.ctx.storage.deleteAll(); }
}
