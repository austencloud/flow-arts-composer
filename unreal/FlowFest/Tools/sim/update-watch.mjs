// pm2 app "flowfest-sim-update": runs update.ps1 for each game in games.json once every
// 10 minutes, one game after another, never two passes at once,
// with no window (it must not steal Austen's typing). update.ps1 decides whether anything
// needs doing; most passes find nothing and exit in a second or two. Its log is
// E:\FlowFestSim\update.log; this wrapper only prints what the pass printed.
import { spawn } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const script = join(here, 'update.ps1');
const everyMs = 10 * 60 * 1000;
const longestMs = 60 * 60 * 1000; // a pass that copies a build home takes a few minutes, never an hour
let running = false;

function games() {
  // Read each time, so a game added to games.json is picked up without a pm2 restart.
  return Object.keys(JSON.parse(readFileSync(join(here, 'games.json'), 'utf8')));
}

function pass() {
  if (running) return;
  let queue;
  try { queue = games(); } catch (err) { console.error(`${new Date().toISOString()} games.json: ${err.message}`); return; }
  running = true;
  const next = () => {
    const game = queue.shift();
    if (!game) { running = false; return; }
    run(game, next);
  };
  next();
}

function run(game, done) {
  const child = spawn('pwsh', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', script, '-Game', game], {
    cwd: here,
    stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  const stop = setTimeout(() => child.kill(), longestMs);
  child.stdout.on('data', (d) => process.stdout.write(d));
  child.stderr.on('data', (d) => process.stderr.write(d));
  let finished = false;
  const end = (message) => {
    if (finished) return;
    finished = true;
    clearTimeout(stop);
    if (message) console.error(`${new Date().toISOString()} ${game}: ${message}`);
    done();
  };
  child.on('close', (code) => end(code ? `update pass exited ${code}` : ''));
  child.on('error', (err) => end(`could not start update pass: ${err.message}`));
}

setTimeout(pass, 60 * 1000);
setInterval(pass, everyMs);
