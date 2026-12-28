import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('../run.mjs', import.meta.url));

/** Runs the command as the workflow does. -> { code, out, log }: its exit code, what it printed, and what's in its log. */
async function command(args, env = {}) {
  const logs = await mkdtemp(join(tmpdir(), 'netrunner-logs-'));
  try {
    const child = spawn(process.execPath, [script, ...args], { env: { ...process.env, TEST_LOGS: logs, ...env } });
    let out = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { out += d; });
    const code = await new Promise(done => { child.on('close', done); });
    const [name] = await readdir(logs);
    return { code, out, name, log: name ? await readFile(join(logs, name), 'utf8') : '' };
  } finally { await rm(logs, { recursive: true }); }
}

test('it succeeds if all pages pass, and keeps a dated log', async () => {
  const { code, out, name, log } = await command(['tests/runner/pages/pass.html']);
  assert.equal(code, 0, out);
  assert.match(out, /All 2 tests passed/);
  assert.match(name, /^tests-\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d.*\.log$/);
  assert.match(log, /^\d{4}-\d\d-\d\dT\S+ .*All 2 tests passed/m);
});
test('one page with a failed test is enough to fail, and the test is named', async () => {
  const { code, out } = await command(['tests/runner/pages/pass.html', 'tests/runner/pages/fail.html']);
  assert.equal(code, 1);
  assert.match(out, /✗ two: got 1, expected 2/);
});
test('it fails if Chrome cannot be started', async () => {
  const { code, out } = await command(['tests/runner/pages/pass.html'], { CHROME: '/not/there' });
  assert.equal(code, 1);
  assert.match(out, /not\/there/);
});
