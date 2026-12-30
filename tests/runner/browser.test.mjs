import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { rm, stat } from 'node:fs/promises';
import { homedir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { openBrowser } from './browser.mjs';
import { serve } from './server.mjs';

let server, browser;
before(async () => { server = await serve(fileURLToPath(new URL('.', import.meta.url))); browser = await openBrowser(); });
after(async () => { await browser.close(); await server.close(); });
const LIMITS = { timeout: 60e3, retryAfter: 100 }; // the first start of Chrome can take over 10 seconds on GitHub
const run = (page, more) => browser.run(`${server.url}/pages/${page}.html`, { ...LIMITS, ...more });

test('a page whose tests pass is ok', async () => {
  assert.deepEqual(await run('pass'), { ok: true, summary: 'All 2 tests passed', count: 2, problems: [] });
});
test('a page with a failed test is not, and says which', async () => {
  assert.deepEqual(await run('fail'), { ok: false, summary: '1 of 2 failed', count: 0, problems: ['✗ two: got 1, expected 2'] });
});
test('a page that ran no tests is not ok', async () => {
  assert.equal((await run('none')).ok, false);
});
test('a page that never finishes is stopped, and says what it was waiting for', async () => {
  const r = await run('hang', { timeout: 1500 });
  assert.equal(r.ok, false);
  assert.match(r.summary, /did not finish/);
  assert.deepEqual(r.problems, ['… two']);
});
test('a page that fails before its tests start says why, without waiting for the time limit', async () => {
  const from = Date.now(), r = await run('throws');
  assert.equal(r.ok, false);
  assert.match(r.summary, /could not start/);
  assert.match(r.problems.join(), /no internet/);
  assert.ok(Date.now() - from < 10e3);
});
test('a page with a module that is missing could not start either', async () => {
  const r = await run('missing');
  assert.equal(r.ok, false);
  assert.match(r.summary, /could not start/);
});
test('a page that could not start is tried again, as NetrunnerDB may not have answered', async () => {
  assert.equal((await run('recovers')).ok, true);
});
test('it is tried three times, and then it has failed', async () => {
  const r = await run('never');
  assert.deepEqual([r.ok, /try 3/.test(r.problems.join()), r.problems.length], [false, true, 1]);
});
test('a failed test is never tried again', async () => assert.equal((await run('flaky')).ok, false));
test('an error outside of the tests fails the page, also if every test passed', async () => {
  const r = await run('late');
  assert.equal(r.ok, false);
  assert.match(r.problems.join(), /in a click handler/);
});
test('a page is only ok if it says that all its tests passed, and they did', async () => {
  for (const page of ['open', 'fewer', 'odd', 'hidden']) assert.equal((await run(page)).ok, false, page);
});
test('a page that is not a test page fails at once', async () => {
  const from = Date.now(), r = await run('nosum');
  assert.equal(r.ok, false);
  assert.ok(Date.now() - from < 10e3);
});
test('a page in an endless loop is stopped at the time limit', { timeout: 15e3 }, async () => {
  const r = await run('loop', { timeout: 2000 });
  assert.equal(r.ok, false);
  assert.match(r.summary, /did not finish/);
});
test('a page that opens a dialog, which nobody would answer, fails at once', { timeout: 15e3 }, async () => {
  const r = await run('dialog');
  assert.equal(r.ok, false);
  assert.match(r.problems.join(), /Sure\?/);
});
// Chrome tells of a crash once the system has saved the memory of the crashed page, which can take over 10 seconds on GitHub.
test('a page that crashes fails as a crash, without waiting for the time limit', { timeout: 90e3 }, async () => {
  const r = await browser.run('chrome://crash', LIMITS);
  assert.equal(r.ok, false);
  assert.match(r.summary, /crashed/);
});
test('several pages can run at the same time', async () => {
  const rs = await Promise.all([run('pass'), run('fail')]);
  assert.deepEqual(rs.map(r => r.ok), [true, false]);
});
test('a file that a page makes is not saved in the Downloads folder', async () => {
  const name = `netrunner-test-${randomUUID()}.txt`, file = join(homedir(), 'Downloads', name);
  const { ok } = await browser.run(`${server.url}/pages/download.html?name=${name}`, LIMITS);
  const saved = await stat(file).then(() => true, () => false);
  await rm(file, { force: true });
  assert.deepEqual([ok, saved], [true, false]);
});
