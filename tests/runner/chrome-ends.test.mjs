// What happens if Chrome itself fails. In a file of its own, as it ends the only Chrome that this process has started.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { chmod, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';
import { openBrowser } from './browser.mjs';
import { serve } from './server.mjs';

test('if Chrome ends during a run, the run fails instead of waiting', { timeout: 20e3 }, async () => {
  const server = await serve(fileURLToPath(new URL('.', import.meta.url))), browser = await openBrowser();
  try {
    const run = browser.run(`${server.url}/pages/hang.html`, { timeout: 15e3, retryAfter: 100 }), failed = assert.rejects(run, /Chrome stopped/);
    await sleep(1000);
    const [chrome] = execFileSync('pgrep', ['-P', String(process.pid)], { encoding: 'utf8' }).trim().split('\n');
    process.kill(Number(chrome), 'SIGKILL');
    await failed;
    await assert.rejects(browser.run(`${server.url}/pages/pass.html`, { timeout: 5e3, retryAfter: 100 }), /Chrome stopped/);
  } finally { await browser.close(); await server.close(); }
});
/** Runs fn with a shell script in place of Chrome. */
async function withChrome(script, fn) {
  const folder = await mkdtemp(join(tmpdir(), 'netrunner-chrome-')), before = process.env.CHROME;
  await writeFile(join(folder, 'chrome'), `#!/bin/sh\n${script}\n`);
  await chmod(join(folder, 'chrome'), 0o755);
  process.env.CHROME = join(folder, 'chrome');
  try { return await fn(); } finally {
    if (before === undefined) delete process.env.CHROME; else process.env.CHROME = before;
    await rm(folder, { recursive: true });
  }
}

test('a Chrome that starts but never answers fails at the time limit', { timeout: 15e3 }, () => withChrome('exec sleep 10', async () => {
  const browser = await openBrowser();
  try {
    const r = await browser.run('http://127.0.0.1:1/', { timeout: 1000, retryAfter: 100 });
    assert.equal(r.ok, false);
    assert.match(r.summary, /Chrome did not answer/);
  } finally { await browser.close(); }
}));

// Chrome's crash handler and updater keep its error output open after it has ended.
test('if Chrome ends but a program it started goes on, that is noticed at once, with what Chrome said', { timeout: 15e3 }, () => withChrome('echo "No usable sandbox" >&2\nsleep 8 &\nexit 1', async () => {
  const from = Date.now(), browser = await openBrowser();
  try {
    await assert.rejects(browser.run('http://127.0.0.1:1/', { timeout: 6e3, retryAfter: 100 }), /Chrome stopped[^]*No usable sandbox/);
    assert.ok(Date.now() - from < 4e3);
  } finally { await browser.close(); }
}));
test('the runner ends, also if a program that Chrome started goes on', { timeout: 15e3 }, () => withChrome('sleep 8 &\nexec sleep 8', async () => {
  const code = `import { openBrowser } from ${JSON.stringify(new URL('browser.mjs', import.meta.url).href)};
    const browser = await openBrowser(); await new Promise(r => setTimeout(r, 500)); await browser.close();`;
  const from = Date.now();
  execFileSync(process.execPath, ['--input-type=module', '-e', code]);
  assert.ok(Date.now() - from < 5e3, `it took ${Date.now() - from} ms`);
}));
