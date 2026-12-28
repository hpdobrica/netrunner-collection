// Serves a folder to the browser that runs the tests, on this computer only.
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { extname, join, resolve, sep } from 'node:path';

const TYPES = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css', '.json': 'application/json',
  '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.woff': 'font/woff' };

/** -> { url, close }. It takes any free port. */
export async function serve(folder) {
  const root = resolve(folder);
  const server = createServer(async (req, res) => {
    const answer = (status, type, body) => res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store' }).end(body);
    let path;
    try { path = decodeURIComponent(req.url.split('?')[0]); } catch { return answer(400, 'text/plain', 'Bad address'); }
    if (path === '/favicon.ico') return res.writeHead(204).end(); // browsers ask for it by themselves
    const file = join(root, path.endsWith('/') ? `${path}index.html` : path);
    if (!file.startsWith(root + sep)) return answer(403, 'text/plain', 'Outside the folder');
    try { answer(200, TYPES[extname(file)] || 'application/octet-stream', await readFile(file)); } catch { answer(404, 'text/plain', 'Not found'); }
  });
  await new Promise((done, fail) => { server.once('error', fail).listen(0, '127.0.0.1', done); });
  return { url: `http://127.0.0.1:${server.address().port}`, close: () => new Promise(done => { server.close(done); server.closeAllConnections(); }) };
}
