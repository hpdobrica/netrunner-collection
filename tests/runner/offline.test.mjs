import assert from 'node:assert/strict';
import test from 'node:test';
import { offlineProblems } from './offline.mjs';

const sw = files => `const FILES = ${JSON.stringify(files)};\nself.addEventListener('install', () => {});`;

test('a complete list has no problems', () => {
  assert.deepEqual(offlineProblems(sw(['./', 'app.js']), ['index.html', 'sw.js', 'app.js']), []);
});
test('a file that is not in the list would be missing offline', () => {
  assert.deepEqual(offlineProblems(sw(['./', 'app.js']), ['index.html', 'sw.js', 'app.js', 'draft/new.js']),
    ['static/draft/new.js is not in FILES in sw.js, so the app would not work offline']);
});
test('a file in the list that does not exist would stop every install', () => {
  assert.deepEqual(offlineProblems(sw(['./', 'app.js', 'gone.js']), ['index.html', 'sw.js', 'app.js']),
    ['gone.js is in FILES in sw.js, but not in static/, so the new version could not be installed']);
});
test('a file that is in the list twice would stop nothing, but is a mistake', () => {
  assert.deepEqual(offlineProblems(sw(['./', 'app.js', 'app.js']), ['index.html', 'sw.js', 'app.js']), ['app.js is in FILES in sw.js twice']);
});
test('without the page itself the app does not open offline', () => {
  assert.deepEqual(offlineProblems(sw(['app.js']), ['index.html', 'sw.js', 'app.js']), ['./ (the page) is not in FILES in sw.js']);
});
test('licences need not be cached', () => {
  assert.deepEqual(offlineProblems(sw(['./']), ['index.html', 'sw.js', 'vendor/jspdf.LICENSE.txt']), []);
});
test('without index.html there is no page', () => {
  assert.deepEqual(offlineProblems(sw(['./']), ['sw.js']), ['./ is in FILES in sw.js, but not in static/, so the new version could not be installed']);
});
test('only licences are exempt, not all text files', () => {
  assert.equal(offlineProblems(sw(['./']), ['index.html', 'sw.js', 'notes.txt']).length, 1);
});
test('an address with a ? is about the file before it', () => {
  assert.deepEqual(offlineProblems(sw(['./', 'app.js?x=1']), ['index.html', 'sw.js', 'app.js']), []);
});
