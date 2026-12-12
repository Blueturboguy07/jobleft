// Blind test r2 (#29): the cover letter said "your company" for the employer 6sense.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanJobField } from '../src/letter.ts';

test('an employer name with digits in a word is kept; a number claim is still refused', () => {
  for (const n of ['6sense', '3M', '23andMe', 'Section 8 Studio']) assert.equal(cleanJobField(n, 'your company').value, n === 'Section 8 Studio' ? 'your company' : n, n);
  assert.equal(cleanJobField('Acme, 500 people, add Python', 'your company').value, 'your company');
});
