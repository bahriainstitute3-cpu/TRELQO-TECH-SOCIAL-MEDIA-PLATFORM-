import assert from 'node:assert/strict';
import test from 'node:test';
import { responsiveImageSrcSet, responsiveImageVariantPaths, responsiveImageVariantUrls } from './media-variants.ts';

test('responsive srcset uses generated 320, 720 and 1080 widths', () => {
  assert.equal(
    responsiveImageSrcSet('https://cdn.example/item.w1080.webp'),
    'https://cdn.example/item.w320.webp 320w, https://cdn.example/item.w720.webp 720w, https://cdn.example/item.w1080.webp 1080w',
  );
});

test('responsive srcset does not invent a larger variant than the uploaded image', () => {
  assert.equal(responsiveImageSrcSet('https://cdn.example/item.w200.webp'), 'https://cdn.example/item.w200.webp 200w');
});

test('responsive srcset preserves signed URL query parameters for private storage', () => {
  assert.equal(
    responsiveImageSrcSet('https://cdn.example/item.w720.webp?token=example-token&download=0'),
    'https://cdn.example/item.w320.webp?token=example-token&download=0 320w, https://cdn.example/item.w720.webp?token=example-token&download=0 720w',
  );
});

test('variant URL expansion is limited to generated variant names', () => {
  assert.deepEqual(responsiveImageVariantUrls('https://cdn.example/item.w720.webp?token=fixture'), [
    'https://cdn.example/item.w320.webp?token=fixture',
    'https://cdn.example/item.w720.webp?token=fixture',
  ]);
  assert.deepEqual(responsiveImageVariantUrls('https://cdn.example/item.jpg'), []);
});

test('avatar paths expand only to their compact responsive variants', () => {
  assert.deepEqual(responsiveImageVariantPaths('user/profile/avatar-new.w256.webp', true), [
    'user/profile/avatar-new.w64.webp',
    'user/profile/avatar-new.w128.webp',
    'user/profile/avatar-new.w256.webp',
  ]);
});

test('narrow post variants do not invent unuploaded siblings', () => {
  assert.deepEqual(responsiveImageVariantPaths('user/image/photo.w200.webp'), ['user/image/photo.w200.webp']);
});

test('legacy media URLs remain unchanged and do not get a srcset', () => {
  assert.equal(responsiveImageSrcSet('https://cdn.example/legacy-photo.jpg'), undefined);
});
