// A start after a crash: what the dead copy left in the data folder must not stop the new one.
import assert from 'node:assert/strict';
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { createServer, type AddressInfo } from 'node:net';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const MAIN = fileURLToPath(new URL('../src/main.ts', import.meta.url));
const ENV = { ...process.env, DO_NOT_TRACK: '1', JOBLEFT_OFFLINE: '1', JOBLEFT_AUTO_CRAWL: '0', JOBLEFT_SEED_BOARDS: 'none', JOBLEFT_SECRET_STORE: 'memory' };
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function runPid(home: string, pid: number, ms: number): Promise<boolean> {
  for (const end = Date.now() + ms; Date.now() < end; await sleep(100)) {
    try { if (JSON.parse(readFileSync(join(home, 'run', 'server.json'), 'utf8')).pid === pid) return true; } catch { /* not yet */ }
  }
  return false;
}

test('a server started by the shell waits for the service a crash left behind', async () => {
  const home = mkdtempSync(join(tmpdir(), 'jobleft-orphan-'));
  const children: ChildProcess[] = [];
  const start = (env: Record<string, string>) => {
    const c = spawn(process.execPath, [MAIN, '--home', home], { env: { ...ENV, ...env }, stdio: 'ignore' });
    children.push(c);
    return c;
  };
  try {
    const old = start({});
    assert.ok(await runPid(home, old.pid!, 30_000), 'the first server started');
    const next = start({ JOBLEFT_PARENT_PID: String(process.pid) });
    await sleep(2500);
    old.kill();
    assert.ok(await runPid(home, next.pid!, 30_000), `the second server took over (exit ${next.exitCode})`);
  } finally {
    for (const c of children) c.kill();
    await sleep(500);
    rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  }
});

test('a left lock whose process number now belongs to another program does not block a start by the shell', async () => {
  const home = mkdtempSync(join(tmpdir(), 'jobleft-pid-'));
  const other = spawn(process.execPath, ['-e', 'setInterval(() => {}, 1000)'], { stdio: 'ignore' });
  let next: ChildProcess | null = null;
  try {
    const free = createServer();
    const port = await new Promise<number>((r) => free.listen(0, '127.0.0.1', () => r((free.address() as AddressInfo).port)));
    await new Promise((r) => free.close(r)); // nothing answers on this port
    mkdirSync(join(home, 'run'));
    writeFileSync(join(home, 'run', 'server.lock'), JSON.stringify({ pid: other.pid, procStart: 1000, lockedAt: '2026-01-01T00:00:00Z', nonce: 'x' }));
    writeFileSync(join(home, 'run', 'server.json'), JSON.stringify({ pid: other.pid, port, token: 'old' }));
    next = spawn(process.execPath, [MAIN, '--home', home], { env: { ...ENV, JOBLEFT_PARENT_PID: String(process.pid) }, stdio: 'ignore' });
    assert.ok(await runPid(home, next.pid!, 40_000), `the server started (exit ${next.exitCode})`);
  } finally {
    next?.kill();
    other.kill();
    await sleep(500);
    rmSync(home, { recursive: true, force: true, maxRetries: 5 });
  }
});
