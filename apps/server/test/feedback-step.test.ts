// The step "Found a bug? Have an idea?" shows one time. The mark is in the data folder: the window's port, and with
// it localStorage, can be another at the next start.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cleanup, raw, startTest } from './helpers.ts';

test('the mark of the feedback step survives a restart, and needs the launch token', async () => {
  const first = await startTest('step');
  const ask = (s: typeof first, method: string, token = s.token) => raw(s.port, { method, path: '/publik-step', headers: { 'x-jobleft-token': token } });
  assert.equal((await ask(first, 'GET')).json.seen, false);
  assert.equal((await ask(first, 'POST', 'wrong')).status, 401);
  assert.equal((await ask(first, 'POST')).status, 200);
  await first.stop();
  const second = await startTest('step', { home: first.home });
  assert.equal((await ask(second, 'GET')).json.seen, true);
  await second.stop();
  cleanup(first.home);
});
