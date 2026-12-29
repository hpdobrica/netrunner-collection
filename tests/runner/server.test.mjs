import assert from 'node:assert/strict';
import { request } from 'node:http';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { networkInterfaces, tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { after, before } from 'node:test';
import { fileURLToPath } from 'node:url';
import { serve } from './server.mjs';

let server;
before(async () => { server = await serve(fileURLToPath(new URL('.', import.meta.url))); });
after(() => server.close());

/** Asks for a path as it is: fetch() would tidy up the dots. */
const status = (path, { url } = server) => new Promise((resolve, reject) => {
  const { hostname, port } = new URL(url);
  request({ hostname, port, path }, res => { res.resume(); resolve(res.statusCode); }).on('error', reject).end();
});

test('modules are sent as JavaScript, or the browser refuses them', async () => {
  const res = await fetch(`${server.url}/server.mjs`);
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /^text\/javascript/);
});
test('a folder shows its index.html', async () => {
  const res = await fetch(`${server.url}/pages/`);
  assert.match(res.headers.get('content-type'), /^text\/html/);
  assert.match(await res.text(), /A folder/);
});
test('a file that does not exist is not found', async () => assert.equal(await status('/not-there.js'), 404));
test('files outside the folder are never sent', async () => {
  for (const path of ['/../run.mjs', '/%2e%2e/run.mjs', '/..%2frun.mjs']) assert.notEqual(await status(path), 200, path);
});
test('a path that cannot be decoded is refused, and the server goes on', async () => {
  assert.equal(await status('/%E0'), 400);
  assert.equal(await status('/server.mjs'), 200);
});
test('a folder beside it, with a name that begins the same, is outside too', async () => {
  const both = await mkdtemp(join(tmpdir(), 'netrunner-server-'));
  for (const name of ['app', 'app-secret']) { await mkdir(join(both, name)); await writeFile(join(both, name, 'file.json'), '1'); }
  const other = await serve(join(both, 'app'));
  try {
    assert.equal(await status('/file.json', other), 200);
    assert.notEqual(await status('/../app-secret/file.json', other), 200);
  } finally { await other.close(); await rm(both, { recursive: true }); }
});
test('nothing is kept by the browser, so every run gets the files as they are', async () => {
  assert.equal((await fetch(`${server.url}/server.mjs`)).headers.get('cache-control'), 'no-store');
});
test('the icon that browsers ask for by themselves is no error', async () => assert.equal(await status('/favicon.ico'), 204));
test('other computers cannot reach it', async t => {
  const address = Object.values(networkInterfaces()).flat().find(a => a.family === 'IPv4' && !a.internal)?.address;
  if (!address) return t.skip('no network');
  await assert.rejects(status('/server.mjs', { url: `http://${address}:${new URL(server.url).port}` }));
});
