import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { cp, mkdir, mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { checkAll } from './check.mjs';
import { PAGES } from './pages.mjs';

let root;
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'netrunner-check-'));
  await cp(fileURLToPath(new URL('pages', import.meta.url)), join(root, 'pages'), { recursive: true });
  await mkdir(join(root, 'static/draft'), { recursive: true });
  for (const file of ['index.html', 'app.js', 'draft/view.js', '.DS_Store']) await writeFile(join(root, 'static', file), '');
});
after(() => rm(root, { recursive: true }));

/** Checks a small project. timeout: long, as the first start of Chrome can take over 10 seconds on GitHub. -> { ok, text }: the result, and what was logged. */
async function check(pages, { files = ['./', 'app.js', 'draft/view.js'], only, timeout = 60e3 } = {}) {
  await writeFile(join(root, 'static/sw.js'), `const FILES = ${JSON.stringify(files)};`);
  const lines = [], ok = await checkAll({ root, pages, only, limits: { timeout, retryAfter: 100 }, log: x => lines.push(x) });
  return { ok, text: lines.join('\n') };
}
const page = (name, least = 1) => ({ page: `pages/${name}.html`, least });

test('it is ok if the list for offline use is complete and every page passes', async () => {
  const { ok, text } = await check([page('pass', 2)]);
  assert.equal(ok, true, text);
  assert.match(text, /files for offline use/);
});
test('a file that is missing from the list is enough to fail, also in a folder', async () => {
  const { ok, text } = await check([page('pass')], { files: ['./', 'app.js'] });
  assert.equal(ok, false);
  assert.match(text, /draft\/view\.js/);
});
test('a page that fails is enough to fail, whichever comes first or last', async () => {
  for (const pages of [['fail', 'pass'], ['pass', 'fail']]) assert.equal((await check(pages.map(p => page(p)))).ok, false, pages.join());
  assert.equal((await check([page('hang'), page('pass')], { timeout: 5e3 })).ok, false, 'hang,pass');
});
test('fewer tests than there should be is a failure: a file of tests may have been left out', async () => {
  const { ok, text } = await check([page('pass', 3)]);
  assert.equal(ok, false);
  assert.match(text, /at least 3/);
});
test('no pages is a failure', async () => assert.equal((await check([])).ok, false));
test('only some pages: the others and the list for offline use are left out, and any number of tests will do', async () => {
  const { ok, text } = await check([page('fail'), page('pass', 99)], { files: [], only: ['pages/pass.html'] });
  assert.equal(ok, true, text);
  assert.doesNotMatch(text, /offline|fail\.html/);
});
test('pages that run at the same time don\'t share their storage or service workers', async () => {
  const { ok, text } = await check([page('storage'), page('storage')]);
  assert.equal(ok, true, text);
});
test('every folder with a test page is part of a deploy, except the one that needs the service', async () => {
  const tests = fileURLToPath(new URL('..', import.meta.url)), folders = (await readdir(tests, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name);
  const withPage = folders.filter(f => existsSync(join(tests, f, 'index.html')) && f !== 'service');
  assert.deepEqual(PAGES.map(p => p.page).sort(), withPage.map(f => `tests/${f}/`).sort());
});
