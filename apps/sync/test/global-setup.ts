import { spawn, type ChildProcess } from 'node:child_process';
import { fileURLToPath } from 'node:url';

/**
 * Runs the real Worker + Durable Object locally (workerd via `wrangler dev`) unless
 * SYNC_URL points at an already running server (for example the deployed one).
 */
let child: ChildProcess | undefined;

/** Backups come due this often on the test server (an hour in production). */
const BACKUP_EVERY_MS = 4_000;

async function waitForHealth(url: string, timeoutMs: number) {
  const until = Date.now() + timeoutMs;
  while (Date.now() < until) {
    try {
      const res = await fetch(`${url}/health`);
      if (res.ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`sync server did not start at ${url}`);
}

export async function setup() {
  if (process.env.SYNC_URL) return;
  const port = 8799;
  process.env.SYNC_URL = `http://127.0.0.1:${port}`;
  process.env.SYNC_BACKUP_EVERY_MS = String(BACKUP_EVERY_MS);
  child = spawn('npx', ['wrangler', 'dev', '--port', String(port), '--ip', '127.0.0.1', '--log-level', 'warn', '--var', `BACKUP_EVERY_MS:${BACKUP_EVERY_MS}`], {
    cwd: fileURLToPath(new URL('..', import.meta.url)),
    shell: process.platform === 'win32',
    stdio: ['ignore', 'inherit', 'inherit'],
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
  });
  await waitForHealth(process.env.SYNC_URL, 80_000);
}

export async function teardown() {
  if (!child?.pid) return;
  if (process.platform === 'win32') spawn('taskkill', ['/pid', String(child.pid), '/T', '/F']);
  else child.kill('SIGTERM');
}
