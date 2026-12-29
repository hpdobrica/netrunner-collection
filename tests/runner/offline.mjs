// Compares the app's files with the list in static/sw.js that the service worker keeps for offline use.
import { runInNewContext } from 'node:vm';

/** In static/, but not needed offline: the page is cached as ./, and the service worker is the browser's own business. */
const notCached = file => ['index.html', 'sw.js'].includes(file) || file.endsWith('.LICENSE.txt');

/** sw: the text of sw.js. files: the paths of all files in static/. -> what's wrong, as a list of sentences. */
export function offlineProblems(sw, files) {
  const listed = [...runInNewContext(`${sw}\n;FILES`, { self: { addEventListener() {} } })].map(f => f.split('?')[0]);
  const exists = f => files.includes(f === './' ? 'index.html' : f);
  return [
    ...listed.includes('./') ? [] : ['./ (the page) is not in FILES in sw.js'],
    ...files.filter(f => !notCached(f) && !listed.includes(f)).map(f => `static/${f} is not in FILES in sw.js, so the app would not work offline`),
    ...listed.filter(f => !exists(f)).map(f => `${f} is in FILES in sw.js, but not in static/, so the new version could not be installed`),
    ...listed.filter((f, i) => listed.indexOf(f) !== i).map(f => `${f} is in FILES in sw.js twice`),
  ];
}
