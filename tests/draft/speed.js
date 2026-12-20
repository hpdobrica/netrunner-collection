// Measures how long making a draft set takes on this device, one at a time in the app's worker. Sample collections only.
import { run, sample } from './data.js';

const $ = id => document.getElementById(id);
const normal = (players, more) => ({ type: 'normal', players, ...more }), grid = more => ({ type: 'grid', ...more });
const JOBS = [
  ['Grid draft', 'NSG+NISEI x2', grid(), 5],
  ['Normal packs, 6 players', 'NSG+NISEI x2', normal(6, { fallback: true }), 5],
  ['Normal packs, 10 players, ignoring collection limits', 'empty', normal(10, { ignoreLimits: true }), 3],
  ['System Gateway only, 2 players: plans prints', 'SG only', normal(2), 1],
  ['The same, only the staple fallback tip', 'SG only', normal(2), 1, 'fallbackPrints'],
  ['System Gateway only, grid draft with staple fallback: plans prints', 'SG only', grid({ fallback: true }), 1],
];

const button = $('start');
button.textContent = 'Start';
button.disabled = false;
button.onclick = async () => {
  button.disabled = true;
  $('out').replaceChildren();
  const awake = await navigator.wakeLock?.request('screen').catch(() => null);
  let hidden = document.hidden;
  document.addEventListener('visibilitychange', () => { hidden ||= document.hidden; });
  try {
    await run('draftSet', { owned: sample('NSG+NISEI x2'), request: grid({ seed: 'start' }) }); // so loading the worker isn't measured
    for (const [i, [name, owned, request, times, job = 'draftSet']] of JOBS.entries()) {
      $('status').textContent = `${i + 1} of ${JOBS.length}: ${name}…`;
      const took = [];
      let result;
      for (let seed = 1; seed <= times; seed++) {
        const input = { owned: sample(owned), request: { ...request, seed: String(seed) } }, from = performance.now();
        result = await run(job, input);
        took.push(((performance.now() - from) / 1000).toFixed(2));
      }
      const what = job === 'fallbackPrints' ? `${result} to print` : result.result !== 'packs' ? 'no packs'
        : `${result.packs.length} packs${result.planned ? `, ${result.planned.reduce((n, p) => n + p.n, 0)} to print` : ''}`;
      const row = document.createElement('tr');
      row.append(...[name, took.join(', '), what].map(text => Object.assign(document.createElement('td'), { textContent: text })));
      $('out').append(row);
    }
    $('status').textContent = hidden ? 'Done, but the page was in the background for a while. Please run it again.' : 'Done.';
  } catch (e) {
    $('status').textContent = `Failed: ${e.message}`;
  }
  $('device').textContent = navigator.userAgent;
  awake?.release();
  button.textContent = 'Run again';
  button.disabled = false;
};
