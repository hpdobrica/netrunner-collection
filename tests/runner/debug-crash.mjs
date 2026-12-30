// Temporary: records what Chrome says after a page crashes, as notes on the run. Usage: node debug-crash.mjs <variant>...
import { execSync, spawn } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const LIMIT = 8000, sleep = ms => new Promise(r => setTimeout(r, ms));
const sh = c => { try { return execSync(c, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return '?'; } };
const note = (title, text) => console.log(`::notice title=${title}::${text.replace(/%/g, '%25').replace(/\r/g, '').replace(/\n/g, '%0A')}`);
const BIN = process.env.CHROME || 'google-chrome';
const VARIANTS = {
  url: { how: 'url' }, page: { how: 'Page.crash' }, kill: { how: 'kill' },
  'url-noreporter': { how: 'url', flags: ['--disable-breakpad', '--disable-crash-reporter'] },
  'url-nosandbox': { how: 'url', flags: ['--no-sandbox'] },
  'url-nogpu': { how: 'url', flags: ['--disable-gpu'] },
  'url-discover': { how: 'url', discover: true },
};

function tree(root) {
  const all = sh('ps -eo pid,ppid,stat,args').split('\n').slice(1).map(l => l.trim().split(/\s+/));
  const mine = new Set([String(root)]);
  for (let n = 0; n !== mine.size;) { n = mine.size; for (const [p, pp] of all) if (mine.has(pp)) mine.add(p); }
  return all.filter(([p, , , ...a]) => mine.has(p) || /crashpad|coredump|apport/.test(a[0])).map(([p, pp, st, ...a]) => {
    const type = a.join(' ').match(/--type=(\S+)/)?.[1] || a[0].split('/').pop();
    return { pid: p, type, text: `${p}<${pp} ${st} ${type} wchan=${sh(`cat /proc/${p}/wchan`)}` };
  });
}

async function probe(name) {
  const { how, flags = [], discover } = VARIANTS[name];
  const c = spawn(BIN, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${mkdtempSync(join(tmpdir(), 'crash-'))}`, '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', ...flags, 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  const waiting = {}, events = [];
  let err = '', rest = Buffer.alloc(0), n = 0, from = 0;
  c.stderr.on('data', d => { err += d; });
  c.on('exit', (a, b) => events.push(`CHROME-EXIT ${a} ${b}`));
  for (const p of [c.stdio[3], c.stdio[4]]) p.on('error', () => {});
  c.stdio[4].on('data', d => {
    rest = Buffer.concat([rest, d]);
    for (let at; (at = rest.indexOf(0)) >= 0; rest = rest.subarray(at + 1)) {
      const m = JSON.parse(rest.subarray(0, at).toString());
      if (m.id) waiting[m.id]?.(m); else if (from) events.push(`${m.method}@${Date.now() - from}${m.params?.status ? ` ${m.params.status}/${m.params.errorCode}` : ''}`);
    }
  });
  const send = (method, params = {}, sessionId) => Promise.race([sleep(LIMIT).then(() => ({ error: 'NO ANSWER' })),
    new Promise(r => { waiting[++n] = r; c.stdio[3].write(`${JSON.stringify({ id: n, method, params, sessionId })}\0`); })]);
  try {
    if (discover) await send('Target.setDiscoverTargets', { discover: true });
    const { targetId } = (await send('Target.createTarget', { url: 'about:blank' })).result, { sessionId } = (await send('Target.attachToTarget', { targetId, flatten: true })).result;
    for (const d of ['Page', 'Runtime', 'Log']) await send(`${d}.enable`, {}, sessionId);
    let answer = 'none';
    from = Date.now();
    if (how === 'kill') { for (const p of tree(c.pid)) if (p.type === 'renderer') process.kill(+p.pid, 'SIGKILL'); }
    else send(how === 'url' ? 'Page.navigate' : 'Page.crash', how === 'url' ? { url: 'chrome://crash' } : {}, sessionId).then(m => { answer = `@${Date.now() - from} ${JSON.stringify(m.result ?? m.error)}`; });
    const crashed = () => events.some(e => /targetCrashed/.test(e));
    while (!crashed() && Date.now() - from < LIMIT) await sleep(50);
    let text = `noticed: ${crashed()}\nevents: ${events.join(', ') || 'none'}\nanswer: ${answer}`;
    if (!crashed()) {
      const page = await Promise.race([send('Runtime.evaluate', { expression: 'location.href + " " + document.title + " " + document.body?.innerText.slice(0, 200)', returnByValue: true }, sessionId), sleep(2000).then(() => 'no answer')]);
      text += `\npage: ${JSON.stringify(page.result ?? page).slice(0, 500)}\nprocesses:\n${tree(c.pid).map(p => p.text).join('\n')}`;
    }
    note(name, `${text}\nstderr: ${err.split('\n').filter(l => !/dbus/.test(l)).slice(-8).join('\n').slice(-1500)}`);
  } catch (e) { note(name, `could not run: ${e.message}\n${err.slice(-1500)}`); }
  finally { c.kill('SIGKILL'); await sleep(200); }
}

note('system', [sh('uname -srm'), sh(`${BIN} --version`), process.version, ...['kernel/core_pattern', 'kernel/core_pipe_limit', 'fs/suid_dumpable', 'kernel/yama/ptrace_scope', 'kernel/apparmor_restrict_unprivileged_userns']
  .map(f => `${f}: ${sh(`cat /proc/sys/${f}`)}`), `ulimit -c: ${sh('ulimit -c')}`].join('\n'));
for (const name of process.argv.slice(2)) await probe(name);
process.exit(0);
