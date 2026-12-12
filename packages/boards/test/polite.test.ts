import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { USER_AGENT } from '@jobleft/crawler';
import { SqlitePacer, createBoardHttp } from '../src/index.ts';
import { startMockHosts } from '../scripts/mock-hosts.ts';
import { tmpdir } from 'node:os';
// Scratch folders: /private/tmp on macOS (short paths, no symlink games), the system temp folder elsewhere (Windows).
const TMP = process.platform === 'darwin' ? '/private/tmp' : tmpdir();

test('two clients with separate pacers on one database still space requests to a host', async () => {
  const mock = await startMockHosts({ boards: { 'greenhouse:acme': { name: 'Acme', jobs: 1 } } });
  const dir = mkdtempSync(join(TMP, 'jl-boards-pacer-'));
  const db = join(dir, 'p.db');
  const p1 = new SqlitePacer(db, 300), p2 = new SqlitePacer(db, 300);
  try {
    const a = createBoardHttp({ pacer: p1, hostMap: mock.hostMap });
    const b = createBoardHttp({ pacer: p2, hostMap: mock.hostMap });
    const url = 'https://boards-api.greenhouse.io/v1/boards/acme/jobs?content=true';
    // Warm up the HTTP client outside the measured part. This is the first test of its file, so the first request of a
    // new process: fetch loads and compiles its parts then (once per process). On a loaded Windows runner that one-time
    // stall held the first paced request back after its slot until the next slot came, and the two arrived together
    // ("gap 2 ms", "gap 1 ms"; 2 of 40 CI runs, Windows only). It is process start-up, not the shared schedule that
    // this test checks; two pacers that do not share the schedule still send pairs 0-2 ms apart and fail.
    const host = mock.hostMap['boards-api.greenhouse.io']!;
    await fetch(`${host}/robots.txt`, { headers: { 'user-agent': USER_AGENT } }).then((r) => r.arrayBuffer());
    const from = mock.log.length;
    await Promise.all([...Array(4)].flatMap(() => [a.getJson(url), b.getJson(url)]));
    const log = mock.log.slice(from);
    const times = log.filter((e) => e.host === 'boards-api.greenhouse.io').map((e) => e.at).sort((x, y) => x - y);
    // Windows timers can wake a few ms before Date.now() says so (15.6 ms clock granularity); a little slack there.
    const slack = process.platform === 'win32' ? 200 : 0; // shared runners: the first waiter wakes late, the gap measures wake times
    const gaps = times.slice(1).map((t, i) => t - times[i]!);
    for (const g of gaps) assert.ok(g >= 250 - slack, `gaps ${gaps.join(', ')} ms`);
    for (const e of mock.log) assert.equal(e.headers['user-agent'], USER_AGENT);
  } finally { p1.close(); p2.close(); await mock.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a stalled event loop never bunches requests of two pacers on one database', async () => {
  const dir = mkdtempSync(join(TMP, 'jl-boards-pacer-'));
  const db = join(dir, 'p.db');
  const p1 = new SqlitePacer(db, 300), p2 = new SqlitePacer(db, 300);
  try {
    const times: number[] = [];
    const all = Promise.all([p1, p2, p1].map(async (p) => { await p.wait('stall.example'); times.push(Date.now()); }));
    const end = Date.now() + 800; while (Date.now() < end) { /* the computer is busy: every slot is over */ }
    await all;
    times.sort((x, y) => x - y);
    // Measured with Date.now() while timers run on another clock: a loaded Windows runner showed one gap of 202 ms
    // here (the old pacers: 1 ms). The point is that the requests no longer leave together. A late request's start
    // is written before its commit, so a measured gap is short by one commit time (a macOS runner: "gaps 330, 271").
    // The app books 1100 ms for a 1-second rule (100 ms of jitter); with this 300 ms interval the same 100 ms gives
    // a floor of 200 ms. Bunched requests (1-2 ms apart) still fail by far.
    const floor = process.platform === 'win32' ? 300 - 150 : 300 - 100;
    const gaps = times.slice(1).map((t, i) => t - times[i]!);
    for (const g of gaps) assert.ok(g >= floor, `gaps ${gaps.join(', ')} ms`);
  } finally { p1.close(); p2.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a host that answers 429 with Retry-After gets no request before that time; robots.txt blocks a path', async () => {
  const mock = await startMockHosts({
    boards: { 'greenhouse:busy': { name: 'Busy', jobs: 1, script: ['429:2', 'ok'] } },
    robots: { 'careers.mock.example': 'User-agent: *\nDisallow: /private' },
    pages: { '/private/jobs.html': '<a href="https://boards.greenhouse.io/x">x</a>' },
  });
  const dir = mkdtempSync(join(TMP, 'jl-boards-pacer-'));
  const pacer = new SqlitePacer(join(dir, 'p.db'), 100);
  try {
    const http = createBoardHttp({ pacer, hostMap: mock.hostMap });
    await assert.rejects(http.getJson('https://boards-api.greenhouse.io/v1/boards/busy/jobs'));
    const http2 = createBoardHttp({ pacer, hostMap: mock.hostMap }); // a new client: same shared schedule
    await http2.getJson('https://boards-api.greenhouse.io/v1/boards/busy/jobs');
    const t = mock.log.filter((e) => e.path.startsWith('/v1/boards/busy')).map((e) => e.at);
    assert.equal(t.length, 2);
    assert.ok(t[1]! - t[0]! >= 1900, `waited ${t[1]! - t[0]!} ms after Retry-After: 2`);
    await assert.rejects(http.getText('https://careers.mock.example/private/jobs.html'), /robots/);
    assert.equal(mock.log.filter((e) => e.path.startsWith('/private')).length, 0, 'the blocked path got no request');
  } finally { pacer.close(); await mock.close(); rmSync(dir, { recursive: true, force: true }); }
});

test('a reply larger than the cap is refused without reading it all', async () => {
  const { createServer } = await import('node:http');
  const server = createServer((req, res) => {
    if (req.url === '/robots.txt') { res.writeHead(404); res.end(); return; }
    res.writeHead(200, { 'content-type': 'text/html' }); // no content-length: a stream
    let n = 0;
    const tick = () => { if (n++ > 400 || res.destroyed) { res.end(); return; } res.write('x'.repeat(64 * 1024), tick); };
    tick();
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
  const { BusyPacer } = await import('../src/index.ts');
  try {
    const port = (server.address() as import('node:net').AddressInfo).port;
    const http = createBoardHttp({ pacer: new BusyPacer(0), maxBodyBytes: 1024 * 1024, retries: 0 });
    await assert.rejects(http.getText(`http://127.0.0.1:${port}/big.html`, 'text/html'));
  } finally { server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); }
});

test('robots.txt is read once for several clients sharing one database, and its rules still apply', async () => {
  const mock = await startMockHosts({
    boards: { 'greenhouse:acme': { name: 'Acme', jobs: 1 } },
    robots: { 'boards-api.greenhouse.io': 'User-agent: *\nDisallow: /v1/boards/secret' },
  });
  const dir = mkdtempSync(join(TMP, 'jl-boards-pacer-'));
  const pacer = new SqlitePacer(join(dir, 'p.db'), 50);
  try {
    for (let i = 0; i < 3; i++) {
      const http = createBoardHttp({ pacer, hostMap: mock.hostMap });
      await http.getJson('https://boards-api.greenhouse.io/v1/boards/acme/jobs');
      await assert.rejects(http.getJson('https://boards-api.greenhouse.io/v1/boards/secret/jobs'), /robots/);
    }
    assert.equal(mock.log.filter((e) => e.path === '/robots.txt').length, 1);
    assert.equal(mock.log.filter((e) => e.path.includes('secret')).length, 0);
  } finally { pacer.close(); await mock.close(); rmSync(dir, { recursive: true, force: true }); }
});
