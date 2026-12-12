// Blind test r2: a tailored resume was charged about $0.016 with a hold of about $0.0997; the toast said "$0.111".
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { chargeBetween } from '../src/integ/engine.ts';

const day = '2026-12-13T00:00:00.000Z';

test('a step costs what publik settled for this computer, never the hold or other computers\' spending', () => {
  const before = { balance: 7_000_000, usedToday: 30_000, resetsAt: day };
  // While the hold is on, the balance dropped by the hold but nothing is settled: unknown yet, read again.
  assert.deepEqual(chargeBetween(before, { balance: 7_000_000 - 99_700, usedToday: 30_000, resetsAt: day }), { cost: null, pending: true });
  // Settled: the hold is gone, $0.016 charged, and another computer spent $0.08 meanwhile.
  assert.deepEqual(chargeBetween(before, { balance: 7_000_000 - 16_000 - 80_000, usedToday: 46_000, resetsAt: day }), { cost: 16_000, pending: false });
  // Nothing spent at all.
  assert.deepEqual(chargeBetween(before, before), { cost: null, pending: false });
  // publik reports no daily spending: the balance drop is the only measure.
  assert.deepEqual(chargeBetween({ balance: 500_000, usedToday: null, resetsAt: null }, { balance: 498_626, usedToday: null, resetsAt: null }), { cost: 1_374, pending: false });
  // A new day between the reads: the daily counts cannot be compared.
  assert.deepEqual(chargeBetween(before, { balance: 6_980_000, usedToday: 5_000, resetsAt: '2026-12-14T00:00:00.000Z' }), { cost: null, pending: false });
});
