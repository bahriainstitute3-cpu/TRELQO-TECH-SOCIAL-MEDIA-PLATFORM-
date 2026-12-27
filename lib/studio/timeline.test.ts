import assert from 'node:assert/strict';
import test from 'node:test';
import { applyPixels } from './render.ts';
import { canMerge, mergeWithNext, moveClip, sourceAt, splitAt, totalDuration, trimClip, videoBitrate, type Clip } from './timeline.ts';

const clips: Clip[] = [{ id: 'a', assetId: 'x', in: 0, out: 4, volume: 1 }, { id: 'b', assetId: 'y', in: 1, out: 3, volume: 1 }];

test('trim clamps to the source and keeps a minimum length', () => {
  assert.deepEqual(trimClip(clips, 'a', -5, 99, 4)[0], clips[0]);
  const tiny = trimClip(clips, 'a', 3.99, 1, 4)[0];
  assert.ok(tiny.out - tiny.in >= 0.099 && tiny.out <= 4);
});
test('split then merge restores the original', () => {
  const split = splitAt(clips, 1.5, () => 'n');
  assert.deepEqual(split.map(c => [c.id, c.in, c.out]), [['a', 0, 1.5], ['n', 1.5, 4], ['b', 1, 3]]);
  assert.equal(totalDuration(split), totalDuration(clips));
  assert.deepEqual(mergeWithNext(split, 'a'), clips);
});
test('split at an edge does nothing; different files do not merge', () => {
  assert.equal(splitAt(clips, 4, () => 'n'), clips);
  assert.equal(canMerge(clips[0], clips[1]), false);
  assert.equal(mergeWithNext(clips, 'a'), clips);
});
test('timeline time maps to source time, also after reordering', () => {
  assert.deepEqual([sourceAt(clips, 5)?.clip.id, sourceAt(clips, 5)?.sourceTime], ['b', 2]);
  assert.equal(sourceAt(moveClip(clips, 'b', -1), 0)?.sourceTime, 1);
});
test('bitrate keeps a three minute video under 50 MB', () => {
  assert.ok((videoBitrate(180) + 128_000) * 180 / 8 < 50 * 1024 * 1024);
});
test('filters change pixels', () => {
  const pixel = new Uint8ClampedArray([200, 50, 50, 255]);
  applyPixels(pixel, { filter: 'mono', brightness: 0, contrast: 1, saturation: 1 });
  assert.equal(pixel[0], pixel[1]); assert.equal(pixel[1], pixel[2]);
});
