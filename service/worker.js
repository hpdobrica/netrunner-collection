// The draft service: its addresses, who may use it, and how much. See docs/draft-service-spec.md.
import { CODE_LETTERS } from '../static/draft/names.js';
import { checkRequest, Invalid } from './table.js';

export { Draft } from './draft.js';
export { Gate } from './gate.js';

const MAX_BYTES = 32 * 1024;

/** Only the app and a computer of our own. It stops other websites, not scripts, so nothing depends on it. */
const allowed = (origin, env) => origin === env.APP || /^http:\/\/(localhost|127\.0\.0\.1)(:\d{1,5})?$/.test(origin || '');

/** The address that's counted. A home connection has all IPv6 addresses with the same first half, so only that counts. */
export function counted(ip) {
  if (!ip.includes(':')) return ip;
  const [start, end] = ip.toLowerCase().split('::').map(part => part.split(':').filter(Boolean));
  const groups = end ? [...start, ...Array(Math.max(0, 8 - start.length - end.length)).fill('0'), ...end] : start;
  return groups.slice(0, 4).map(g => g.replace(/^0+(?=.)/, '')).join(':');
}

const hashOf = async text => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)))];
const hex = bytes => bytes.map(b => b.toString(16).padStart(2, '0')).join('');

/** The draft code: 8 letters and digits from the hash of the draft key, so the same key always has the same code. */
const codeOf = hash => hash.slice(0, 8).map(b => CODE_LETTERS[b % CODE_LETTERS.length]).join('');

/** The body, or null if it's too large. The length that's announced can be wrong or missing, so it's counted. */
async function bodyOf(request) {
  if (Number(request.headers.get('Content-Length')) > MAX_BYTES) return null;
  const parts = [];
  let size = 0;
  for await (const part of request.body ?? []) {
    size += part.length;
    if (size > MAX_BYTES) return null;
    parts.push(part);
  }
  return new TextDecoder().decode(await new Blob(parts).arrayBuffer());
}

async function start(request, env, address, answer) {
  if (env.NEW_DRAFTS !== 'on') return answer(503, { error: 'New drafts are switched off.' });
  const text = await bodyOf(request);
  if (text === null) return answer(413, { error: 'Too large.' });
  let body;
  try {
    body = JSON.parse(text);
    checkRequest(body);
  } catch (e) {
    if (!(e instanceof Invalid || e instanceof SyntaxError)) throw e;
    return answer(400, { error: e instanceof Invalid ? e.message : 'Not JSON.' });
  }
  const hash = await hashOf(body.draftKey), key = hex(hash), code = codeOf(hash), draft = env.DRAFTS.getByName(code);
  let there = await draft.holds(key);
  if (there === 'none') {
    const wait = await env.GATE.getByName('gate').count(address, code);
    if (wait) return answer(429, { error: 'Too many new drafts.', wait }, { 'Retry-After': String(wait) });
    there = await draft.make(body, key);
  }
  return there === 'other' ? answer(409, { error: 'Try again with a new key.' }) : answer(201, { code });
}

/** Whether a draft could be started now. It asks the gate, because over a daily limit this script can still answer when drafts can't. */
async function status(env, address, answer) {
  if (env.NEW_DRAFTS !== 'on') return answer(503, { error: 'New drafts are switched off.' });
  const wait = await env.GATE.getByName('gate').wait(address);
  return wait ? answer(429, { error: 'Too many new drafts.', wait }, { 'Retry-After': String(wait) }) : answer(200, {});
}

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url), origin = request.headers.get('Origin'), ok = allowed(origin, env);
    const cors = ok ? { 'Access-Control-Allow-Origin': origin, 'Access-Control-Expose-Headers': 'Retry-After', Vary: 'Origin' } : {};
    const answer = (status, body, more = {}) => new Response(body && JSON.stringify(body), { status, headers: { ...cors, 'Content-Type': 'application/json', 'Cache-Control': 'no-store', ...more } });
    try {
      if (!ok) return answer(403, { error: 'Not allowed from here.' });
      if (request.method === 'OPTIONS') return answer(204, null, { 'Access-Control-Allow-Methods': 'POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' });
      const address = counted(request.headers.get('CF-Connecting-IP') || 'unknown');
      if (!(await env.REQUESTS.limit({ key: address })).success) return answer(429, { error: 'Too many requests.', wait: 60 }, { 'Retry-After': '60' });
      if (pathname === '/v1/drafts') return request.method === 'POST' ? await start(request, env, address, answer) : answer(405, { error: 'POST only.' });
      if (pathname === '/v1/status') return request.method === 'GET' ? await status(env, address, answer) : answer(405, { error: 'GET only.' });
      const code = pathname.match(/^\/v1\/drafts\/([2-9a-z]{8})\/live$/)?.[1];
      if (!code) return answer(404, { error: 'Nothing here.' });
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return answer(426, { error: 'WebSocket only.' });
      return await env.DRAFTS.getByName(code).fetch(request);
    } catch {
      return answer(500, { error: 'Something went wrong.' });
    }
  },
};
