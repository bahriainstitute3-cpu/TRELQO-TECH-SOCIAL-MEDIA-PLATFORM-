import test from 'node:test';
import assert from 'node:assert/strict';
import { COUNTRIES } from './countries.ts';

test('global location picker lists all 249 ISO alpha-2 country and territory codes once', () => {
  assert.equal(COUNTRIES.length, 249);
  assert.equal(new Set(COUNTRIES.map(country => country.code)).size, 249);
  assert.ok(COUNTRIES.some(country => country.name === 'Pakistan'));
  assert.ok(COUNTRIES.some(country => country.name === 'United States'));
});
