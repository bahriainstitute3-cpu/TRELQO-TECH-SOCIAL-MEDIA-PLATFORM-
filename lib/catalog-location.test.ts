import test from 'node:test';
import assert from 'node:assert/strict';
import { matchesExactCatalogLocation } from './catalog-location.ts';

test('catalog location matching requires both the exact selected city and country', () => {
  assert.equal(matchesExactCatalogLocation({ city: 'Karachi', country: 'Pakistan' }, ' Karachi ', 'PAKISTAN'), true);
  assert.equal(matchesExactCatalogLocation({ city: 'Karachi', country: 'India' }, 'Karachi', 'Pakistan'), false);
  assert.equal(matchesExactCatalogLocation({ city: 'Lahore', country: 'Pakistan' }, 'Karachi', 'Pakistan'), false);
  assert.equal(matchesExactCatalogLocation({ city: 'Karachi' }, 'Karachi', 'Pakistan'), false);
  assert.equal(matchesExactCatalogLocation({ city: 'Karachi', country: 'Pakistan' }, '', 'Pakistan'), false);
});
