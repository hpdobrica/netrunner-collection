// Runs test pages in Chrome without a window, with a profile of its own that's deleted afterwards. It talks to Chrome over a pipe, so there's
// nothing to install and no open port.
//
// A test page has #sum, which begins with "Running" until it's done and is "All 5 tests passed" if they did, and a list #out with an item for
// each test, which begins with "…" while it runs and has the class "fail" if it failed. An error outside of the tests fails the page too.
import { spawn } from 'node:child_process';
import { accessSync } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { delimiter, join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';

const NAMES = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser'];
const PLACES = ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium',
  join(process.env.PROGRAMFILES || '', 'Google/Chrome/Application/chrome.exe')];
const TRIES = 3; // to start a page
const LAST_WORDS = 2000; // characters of what Chrome said, for when it stops
const LAST_WORDS_WAIT = 200; // milliseconds for them to arrive

/** Where Chrome is: the CHROME environment variable, or the usual places. */
function findChrome() {
  if (process.env.CHROME) return process.env.CHROME;
  const inPath = (process.env.PATH || '').split(delimiter).flatMap(folder => NAMES.map(name => join(folder, name)));
  const found = [...inPath, ...PLACES].find(file => { try { accessSync(file); return true; } catch { return false; } });
  if (!found) throw new Error('Chrome was not found. Set the CHROME environment variable to its program file.');
  return found;
}

/** Chrome's messages: JSON, each followed by a zero byte. */
function connect(chrome) {
  const [, , errors, toChrome, fromChrome] = chrome.stdio, waiting = new Map(), listeners = new Set();
  let last = 0, rest = Buffer.alloc(0), said = '', ended = null;
  const end = why => {
    ended ??= new Error(`Chrome stopped. ${why}\n${said}`.trim());
    for (const { reject } of waiting.values()) reject(ended);
    waiting.clear();
  };
  errors.on('data', data => { said = (said + data).slice(-LAST_WORDS); });
  chrome.on('error', e => end(e.message));
  chrome.on('exit', () => setTimeout(end, LAST_WORDS_WAIT, '')); // not 'close', which waits for the programs that Chrome started, like its updater
  for (const pipe of [toChrome, fromChrome]) pipe.on('error', () => {}); // Chrome has ended, which 'exit' tells
  fromChrome.on('data', data => {
    rest = Buffer.concat([rest, data]);
    for (let at; (at = rest.indexOf(0)) >= 0; rest = rest.subarray(at + 1)) {
      const message = JSON.parse(rest.subarray(0, at).toString());
      if (!message.id) { for (const listen of listeners) listen(message); continue; }
      const { resolve, reject } = waiting.get(message.id) || {};
      waiting.delete(message.id);
      if (message.error) reject?.(new Error(message.error.message)); else resolve?.(message.result);
    }
  });
  return {
    listeners,
    send: (method, params = {}, sessionId) => new Promise((resolve, reject) => {
      if (ended) return reject(ended);
      waiting.set(++last, { resolve, reject });
      toChrome.write(`${JSON.stringify({ id: last, method, params, sessionId })}\0`);
    }),
  };
}

/** What the promise gives, or null if that takes too long. until: a time in milliseconds. */
function inTime(promise, until) {
  let timer;
  return Promise.race([promise, new Promise(resolve => { timer = setTimeout(() => resolve(null), until - Date.now()); })]).finally(() => clearTimeout(timer));
}

const STATE = `JSON.stringify({ sum: document.querySelector('#sum')?.textContent ?? null, loaded: document.readyState === 'complete',
  tests: [...document.querySelectorAll('#out li')].map(x => ({ text: x.textContent, failed: x.classList.contains('fail') })) })`;

/** -> { run, close } */
export async function openBrowser() {
  const program = findChrome(), profile = await mkdtemp(join(tmpdir(), 'netrunner-tests-'));
  const chrome = spawn(program, ['--headless=new', '--remote-debugging-pipe', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', 'about:blank'],
  { stdio: ['ignore', 'ignore', 'pipe', 'pipe', 'pipe'] });
  const stopped = new Promise(done => { chrome.once('exit', done).once('error', done); });
  const { send, listeners } = connect(chrome);

  async function openTab() {
    // Pages may make files, such as a backup. Chrome would save them in the real Downloads folder, whatever its profile.
    await send('Browser.setDownloadBehavior', { behavior: 'deny' });
    const { targetId } = await send('Target.createTarget', { url: 'about:blank' });
    const { sessionId } = await send('Target.attachToTarget', { targetId, flatten: true });
    const call = (method, params) => send(method, params, sessionId);
    for (const domain of ['Page', 'Runtime', 'Log']) await call(`${domain}.enable`);
    return { targetId, sessionId, call };
  }

  /** Loads the page once. -> { ok, summary, problems }, with started: false if its tests never began. */
  async function load(call, url, session, until) {
    const uncaught = [], logged = [];
    let state = { sum: null, loaded: false, tests: [] }, stuck = null, giveUp;
    // Chrome may never answer again if the page is stuck.
    const stop = new Promise(resolve => { giveUp = () => resolve(null); });
    const timer = setTimeout(giveUp, until - Date.now());
    const listen = ({ method, params, sessionId }) => {
      if (sessionId !== session) return;
      if (method === 'Runtime.exceptionThrown') uncaught.push(params.exceptionDetails.exception?.description || params.exceptionDetails.text);
      if (method === 'Log.entryAdded' && params.entry.level === 'error') logged.push(`${params.entry.text} ${params.entry.url || ''}`);
      if (method === 'Inspector.targetCrashed') stuck = { summary: 'The page crashed', problems: [] };
      if (method === 'Page.javascriptDialogOpening') stuck = { summary: 'The page opened a dialog, which nobody answers here', problems: [params.message] };
      if (stuck) giveUp();
    };
    const known = () => state.tests.filter(t => t.failed || t.text.startsWith('…')).map(t => t.text);
    const failed = (summary, problems, more) => ({ ok: false, summary, problems, ...more });
    listeners.add(listen);
    try {
      let answer = call('Page.navigate', { url });
      for (;;) {
        const reply = await Promise.race([answer, stop]);
        if (stuck) return failed(stuck.summary, [...stuck.problems, ...known()]);
        if (!reply) return failed('The page did not finish in time', [...known(), ...uncaught, ...logged]);
        if (reply.result) state = JSON.parse(reply.result.value);
        const { sum, loaded, tests } = state;
        if (uncaught.length && tests.length) return failed('There was an error outside of the tests', [...uncaught, ...known()]);
        if (!tests.length && (uncaught.length || logged.length)) return failed('The page could not start', [...uncaught, ...logged], { started: false });
        if (loaded && sum === null) return failed('This is not a test page', []);
        if (sum !== null && !sum.startsWith('Running')) {
          const count = Number(sum.match(/^All (\d+) tests passed$/)?.[1] ?? 0);
          return { ok: count > 0 && count === tests.length && !known().length, summary: sum, count, problems: known() };
        }
        await sleep(200);
        answer = call('Runtime.evaluate', { expression: STATE, returnByValue: true });
      }
    } finally { clearTimeout(timer); listeners.delete(listen); }
  }

  return {
    /** Runs a test page. retryAfter: how long to wait before trying again when it couldn't start. -> { ok, summary, problems }, and count if all tests passed */
    async run(url, { timeout, retryAfter }) {
      const until = Date.now() + timeout, tab = await inTime(openTab(), until);
      if (!tab) return { ok: false, summary: 'Chrome did not answer', problems: [] };
      try {
        for (let tries = 1; ; tries++) {
          const { started = true, ...result } = await load(tab.call, url, tab.sessionId, until);
          if (started || tries === TRIES) return result;
          await sleep(retryAfter);
        }
      } finally { send('Target.closeTarget', { targetId: tab.targetId }).catch(() => {}); } // the result counts, also if a stuck page can't be closed
    },
    async close() {
      chrome.kill('SIGKILL'); // its profile goes too, so it has nothing to save
      await stopped;
      for (const pipe of chrome.stdio) pipe?.destroy(); // a program that Chrome started may hold on to them
      await rm(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}
