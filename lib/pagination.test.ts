import test from 'node:test';
import assert from 'node:assert/strict';
import { hasNextPage, mergePageById, pageCursor } from './pagination.ts';

test('pageCursor uses the last row as a stable composite cursor', () => {
  assert.deepEqual(pageCursor([{ id: 'a', created_at: '2026-01-01' }, { id: 'b', created_at: '2026-01-01' }]), {
    id: 'b', created_at: '2026-01-01',
  });
  assert.equal(pageCursor([]), null);
});

test('mergePageById prevents duplicate rows and updates existing rows', () => {
  assert.deepEqual(mergePageById([{ id: 'a', value: 1 }, { id: 'b', value: 2 }], [{ id: 'b', value: 3 }, { id: 'c', value: 4 }]), [
    { id: 'a', value: 1 }, { id: 'b', value: 3 }, { id: 'c', value: 4 },
  ]);
});

test('hasNextPage validates the batch size and exact page boundary', () => {
  assert.equal(hasNextPage([1, 2], 2), true);
  assert.equal(hasNextPage([1], 2), false);
  assert.equal(hasNextPage([1], 0), false);
});
