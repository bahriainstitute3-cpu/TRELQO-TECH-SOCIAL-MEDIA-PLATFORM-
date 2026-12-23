import test from 'node:test';
import assert from 'node:assert/strict';
import { describeGeolocationError } from './location.ts';

test('geolocation permission denial explains how to re-enable browser access', () => {
  const message = describeGeolocationError({ code: 1 });
  assert.match(message, /Site settings/);
  assert.match(message, /enter your city manually/);
});

test('geolocation timeout offers retry guidance', () => {
  const message = describeGeolocationError({ code: 3 });
  assert.match(message, /timed out/);
  assert.match(message, /retry/);
});

test('unavailable device location gives a distinct recovery message', () => {
  assert.match(describeGeolocationError({ code: 2 }), /device could not determine/);
});
