// Checks the app before it's deployed: the list of files for offline use, and the tests that run in a browser. The Pages workflow runs this too.
//
//   node tests/run.mjs                    everything
//   node tests/run.mjs tests/draft/       only this page. It can have the page's options: "tests/draft/?only=copy limits"
//
// It needs Chrome (see runner/browser.mjs) and the internet, for NetrunnerDB's card data. Every run keeps a log in logs/, or in the folder in the
// TEST_LOGS environment variable.
import { appendFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checkAll } from './runner/check.mjs';
import { PAGES } from './runner/pages.mjs';

const LIMITS = { timeout: 15 * 60e3, retryAfter: 10e3 };

const root = fileURLToPath(new URL('..', import.meta.url)), logs = process.env.TEST_LOGS || join(root, 'logs');
mkdirSync(logs, { recursive: true });
const file = join(logs, `tests-${new Date().toISOString().replace(/[:.]/g, '-')}.log`);
function log(text) {
  const line = `${new Date().toISOString()} ${text}`;
  console.log(line);
  appendFileSync(file, `${line}\n`);
}

let ok = false;
try {
  ok = await checkAll({ root, pages: PAGES, only: process.argv.slice(2), limits: LIMITS, log });
} catch (e) {
  log(`FAILED the tests could not run: ${e.stack}`);
}
process.exitCode = ok ? 0 : 1;
