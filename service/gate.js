// The Durable Object that counts new drafts, so one flood can't use up the free plan. There is only one, for everybody.
import { DurableObject } from 'cloudflare:workers';

export const MOST = { hour: 5, day: 15, all: 50 };
const HOUR = 3600e3, DAY = 24 * HOUR;

export class Gate extends DurableObject {
  time() { return Date.now(); } // the tests set another clock

  /**
   * Counts a new draft for an address. The same code counts once. Counts start again at midnight UTC.
   * -> 0 if it may be made, or after how many seconds to try again. Then nothing is written.
   */
  async count(address, code) {
    const now = this.time(), day = Math.floor(now / DAY), midnight = (day + 1) * DAY, { kv } = this.ctx.storage;
    const stored = kv.get('today'), today = stored?.day === day ? stored : { day, codes: [], by: {} };
    if (today.codes.includes(code)) return 0;
    const wait = until => Math.ceil((until - now) / 1000);
    const mine = Object.hasOwn(today.by, address) ? today.by[address] : [];
    if (today.codes.length >= MOST.all || mine.length >= MOST.day) return wait(midnight);
    const hour = mine.filter(t => now - t < HOUR);
    if (hour.length >= MOST.hour) return wait(Math.min(hour[0] + HOUR, midnight));
    kv.put('today', { day, codes: [...today.codes, code], by: { ...today.by, [address]: [...mine, now] } });
    if (today !== stored) this.ctx.storage.setAlarm(midnight);
    return 0;
  }

  /** At midnight: deletes the addresses. */
  async alarm() { await this.ctx.storage.deleteAll(); }
}
