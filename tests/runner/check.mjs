// All checks before a deploy: the list of files for offline use, and the test pages.
import { readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { openBrowser } from './browser.mjs';
import { offlineProblems } from './offline.mjs';
import { serve } from './server.mjs';

async function checkOffline(folder) {
  const entries = await readdir(folder, { recursive: true, withFileTypes: true });
  const files = entries.filter(e => e.isFile() && !e.name.startsWith('.')).map(e => relative(folder, join(e.parentPath, e.name)).split(sep).join('/'));
  const problems = offlineProblems(await readFile(join(folder, 'sw.js'), 'utf8'), files);
  return { name: 'files for offline use', ok: !problems.length, summary: `the list in static/sw.js is ${problems.length ? 'wrong' : 'complete'}`, problems };
}

async function checkPage(browser, root, { page, least }, limits) {
  // Another port is another address to the browser, so the pages don't share their storage or service workers.
  const server = await serve(root);
  try {
    const { ok, summary, count, problems } = await browser.run(`${server.url}/${page}`, limits);
    if (ok && count < least) return { name: page, ok: false, summary: `${summary}, but there should be at least ${least}`, problems: ['Is a file with tests left out? If they were removed on purpose, change the number in tests/runner/pages.mjs.'] };
    return { name: page, ok, summary, problems };
  } finally { await server.close(); }
}

/**
 * root: the project's folder. pages: [{ page, least }], with the least number of tests each should have. only: the addresses of pages to check instead,
 * without the list for offline use. limits: see run() in browser.mjs. log: takes a line of text. -> whether everything is all right
 */
export async function checkAll({ root, pages, only = [], limits, log }) {
  const results = [], chosen = only.length ? only.map(page => ({ page, least: 1 })) : pages;
  const report = r => {
    results.push(r.ok);
    log(`${r.ok ? 'ok    ' : 'FAILED'} ${r.name}: ${r.summary}`);
    for (const p of r.problems) log(`       ${p}`);
  };
  if (!only.length) report(await checkOffline(join(root, 'static')));
  const browser = await openBrowser();
  try {
    await Promise.all(chosen.map(async p => report(await checkPage(browser, root, p, limits))));
  } finally { await browser.close(); }
  return chosen.length > 0 && results.every(Boolean);
}
