import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';
import { forwardReport } from '../src/http/report-forward.ts';

test('a bug report goes to /api/report as it is, with the key when there is one', async () => {
  const seen: { url?: string; auth?: string; type?: string; body: string }[] = [];
  const srv = createServer((req, res) => {
    const parts: Buffer[] = [];
    req.on('data', (c: Buffer) => parts.push(c));
    req.on('end', () => {
      seen.push({ url: req.url, auth: req.headers.authorization, type: req.headers['content-type'], body: Buffer.concat(parts).toString() });
      res.end('{"ok":true,"statusPath":"/r/1"}');
    });
  });
  await new Promise<void>((done) => srv.listen(0, '127.0.0.1', done));
  const origin = `http://127.0.0.1:${(srv.address() as AddressInfo).port}`;
  assert.deepEqual(await forwardReport(Buffer.from('abc'), 'multipart/form-data; boundary=x', 'pk_test', origin), { ok: true, statusPath: '/r/1' });
  await forwardReport(Buffer.from('abc'), 'multipart/form-data; boundary=x', null, origin);
  srv.close();
  assert.deepEqual(seen.map((s) => [s.url, s.auth, s.type, s.body]), [
    ['/api/report', 'Bearer pk_test', 'multipart/form-data; boundary=x', 'abc'],
    ['/api/report', undefined, 'multipart/form-data; boundary=x', 'abc'],
  ]);
  assert.deepEqual(await forwardReport(Buffer.from('abc'), 'text/plain', null, 'http://127.0.0.1:1'), { ok: false });
});

test('the window keeps no error texts and names the listing', () => {
  const read = (p: string) => readFileSync(new URL(p, import.meta.url), 'utf8');
  assert.match(read('../../ui/public/publik-report-start.js'), /errors: false/);
  assert.match(read('../../ui/public/publik-report.js'), /APP_SLUG = "jobleft"/);
});
