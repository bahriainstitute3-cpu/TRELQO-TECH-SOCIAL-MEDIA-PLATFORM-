import test from 'node:test';
import assert from 'node:assert/strict';
import { whatsappChatUrl, whatsappNumber } from './whatsapp.ts';

test('normalizes Pakistan local and international WhatsApp numbers', () => {
  assert.equal(whatsappNumber('+92 300 1234567'), '923001234567');
  assert.equal(whatsappNumber('0300-1234567'), '923001234567');
  assert.equal(whatsappNumber('3001234567'), '923001234567');
});

test('creates a wa.me URL with an encoded prefilled message', () => {
  const url = whatsappChatUrl('03001234567', 'Hi, I want this item.');
  assert.ok(url);
  assert.match(url, /^https:\/\/wa\.me\/923001234567\?/);
  assert.match(url, /text=Hi%2C%20I%20want%20this%20item\./);
  assert.equal(whatsappChatUrl('123', 'Hello'), null);
});
