import assert from 'node:assert/strict';
import test from 'node:test';
import { getCountdownParts } from './new-year-countdown.ts';

test('uses the absolute ISO timestamp for all users', () => {
  const target = Date.parse('2027-01-01T08:00:00.000Z');
  assert.deepEqual(getCountdownParts('2027-01-01T08:00:00.000Z', target - 86_400_000 - 3_661_000), {
    complete: false,
    days: 1,
    hours: 1,
    minutes: 1,
    seconds: 1,
  });
});

test('marks the exact target instant as complete', () => {
  const target = Date.parse('2027-01-01T08:00:00.000Z');
  assert.deepEqual(getCountdownParts(target, target), { complete: true, days: 0, hours: 0, minutes: 0, seconds: 0 });
});

test('clamps a past target to zero without negative values', () => {
  const parts = getCountdownParts('2027-01-01T08:00:00.000Z', Date.parse('2027-01-01T08:00:05.000Z'));
  assert.deepEqual(parts, { complete: true, days: 0, hours: 0, minutes: 0, seconds: 0 });
});
