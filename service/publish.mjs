// Publishes the draft service to Cloudflare, from your own computer. See docs/publishing-the-draft-service.md. In a terminal, from this folder:
//
//   node publish.mjs            publishes it
//   node publish.mjs --dry-run  builds it and uploads nothing. Needs no key
//
// It asks for the publishing key, which stays in memory: it isn't shown, stored or passed on, except to wrangler.
import { spawnSync } from 'node:child_process';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';

const here = fileURLToPath(new URL('.', import.meta.url)), args = process.argv.slice(2), dry = args[0] === '--dry-run';
const stop = text => { console.error(text); process.exit(1); };

/** Asks for the key without showing it. */
function askKey() {
  if (!process.stdin.isTTY) stop('Run this in a terminal: it asks for the publishing key.');
  process.stdout.write('Publishing key (it isn\'t shown): ');
  const rl = createInterface({ input: process.stdin, output: new Writable({ write(chunk, encoding, done) { done(); } }), terminal: true });
  return new Promise(resolve => rl.question('', key => { rl.close(); console.log(); resolve(key.trim()); }));
}

if (args.length > (dry ? 1 : 0)) stop('Use nothing or --dry-run.');
// What's online should always be a version that can be found again. The service uses files of the app too.
if (!dry) {
  const git = spawnSync('git', ['status', '--porcelain', '.', '../static/draft'], { cwd: here, encoding: 'utf8' });
  if (git.status !== 0 || git.stdout.trim()) stop(`Commit these changes first:\n${git.stdout || git.stderr}`);
}
const key = dry ? '' : await askKey();
if (!dry && !key) stop('No key, so nothing was done.');
const { status } = spawnSync(process.execPath, ['node_modules/wrangler/bin/wrangler.js', 'deploy', ...(dry ? ['--dry-run'] : [])],
  { cwd: here, stdio: 'inherit', env: { ...process.env, WRANGLER_SEND_METRICS: 'false', ...(key && { CLOUDFLARE_API_TOKEN: key }) } });
process.exit(status ?? 1);
