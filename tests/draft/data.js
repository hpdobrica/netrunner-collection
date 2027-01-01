// What the tests of the generator share: the card file, NetrunnerDB's current cards, the sample collections, and the app's
// worker. Needs the internet, for NetrunnerDB.
import { DEFAULTS } from '../../static/draft/config.js';
import { withFacts } from '../../static/draft/generate.js';

const nrdb = async name => (await (await fetch(`https://netrunnerdb.com/api/2.0/public/${name}`)).json()).data;
export const [file, printings, packs] = await Promise.all([
  fetch('../../static/draft/cards.json').then(r => r.json()), nrdb('cards'), nrdb('packs')]);
/** Sets by NISEI with FFG's own cards, as in app.js. */
export const FFG_SETS = ['sc19', 'sm'];
export const { cards, unknown } = withFacts(file, printings, FFG_SETS);

// Sample collections only: this repository is public, so never put a real one here.
const NISEI = ['sc19', 'df', 'urbp', 'ur', 'mor', 'sm'], NSG = ['sg', 'su21', 'msbp', 'ms', 'ph', 'tai', 'rwr', 'elev', 'vp'];
export const SAMPLES = {
  'NSG+NISEI x2': [[...NISEI, ...NSG], 2],
  'NSG+NISEI x1': [[...NISEI, ...NSG], 1],
  'NSG only x1': [NSG, 1],
  'SG+SU21+Elevation+Borealis': [['sg', 'su21', 'elev', 'msbp', 'ms', 'ph'], 1],
  'SG+Elevation': [['sg', 'elev'], 1],
  'SG only': [['sg'], 1],
  'empty': [[], 1],
};
/** A sample collection: Map of code in the card file -> copies. */
export function sample(name) {
  const [sets, times] = SAMPLES[name], codeOf = new Map(file.map(c => [c.title, c.code])), owned = new Map();
  for (const p of printings) {
    const code = codeOf.get(p.title);
    if (code && sets.includes(p.pack_code)) owned.set(code, (owned.get(code) || 0) + p.quantity * times);
  }
  return owned;
}

let turn = Promise.resolve();
/** Runs tests that use the page's one online draft, its address or its dialogs one after another. */
export const alone = fn => () => { const mine = turn.then(fn); turn = mine.catch(() => {}); return mine; };

const byTitle = new Map(cards.map(c => [c.title, c]));
/** A starter pack as in the config, from title -> copies. withPack: the default settings with it. */
export const packOf = o => Object.entries(o).map(([title, copies]) => ({ code: byTitle.get(title).code, title, copies }));
export const withPack = o => ({ ...DEFAULTS, starter_pack: packOf(o) });

// Several workers, so many draft sets don't take long. At most 3/4 of the processor, so the computer stays usable.
const idle = [], waiting = [];
let workers = 0;
const MAX = Math.max(1, Math.floor((navigator.hardwareConcurrency || 4) * 0.75));

/** Runs one job in the app's worker. input: without config, and cards if they're the current ones. */
export function run(job, input) {
  return new Promise((resolve, reject) => {
    waiting.push({ job, input: { config: DEFAULTS, cards, ...input }, resolve, reject });
    next();
  });
}

function next() {
  if (!waiting.length) return;
  if (!idle.length && workers < MAX) { workers++; idle.push(new Worker('../../static/draft/worker.js', { type: 'module' })); }
  const worker = idle.pop();
  if (!worker) return;
  const { job, input, resolve, reject } = waiting.shift();
  const done = () => { idle.push(worker); next(); };
  worker.onmessage = ({ data }) => { if (data.error) reject(new Error(data.error)); else resolve(data.result); done(); };
  worker.onerror = e => { reject(new Error(`The worker failed: ${e.message || 'it could not be loaded'}`)); done(); };
  worker.postMessage({ id: 1, job, input });
}
