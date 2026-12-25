import assert from 'node:assert/strict';
import test from 'node:test';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getCachedSignedStorageUrls } from './signed-media.ts';

function mockClient(accountId: string, onSign: () => void) {
  return {
    auth: { getSession: async () => ({ data: { session: { user: { id: accountId } } } }) },
    storage: {
      from: () => ({
        createSignedUrls: async (paths: string[]) => {
          onSign();
          return { data: paths.map(path => ({ path, signedUrl: `https://storage.test/sign/${accountId}/${path}` })), error: null };
        },
      }),
    },
  } as unknown as SupabaseClient;
}

test('signed media requests batch paths and reuse in-flight URLs', async () => {
  let signRequests = 0;
  const client = mockClient('user-a', () => { signRequests += 1; });
  const [first, second] = await Promise.all([
    getCachedSignedStorageUrls(client, 'posts', ['post/image.w320.webp', 'post/image.w720.webp']),
    getCachedSignedStorageUrls(client, 'posts', ['post/image.w720.webp']),
  ]);
  assert.equal(signRequests, 1);
  assert.equal(first.size, 2);
  assert.equal(second.get('post/image.w720.webp'), 'https://storage.test/sign/user-a/post/image.w720.webp');
});

test('signed media cache is separated by authenticated account', async () => {
  let signRequests = 0;
  const userA = mockClient('user-a', () => { signRequests += 1; });
  const userB = mockClient('user-b', () => { signRequests += 1; });
  const path = 'private/message/image.webp';
  const first = await getCachedSignedStorageUrls(userA, 'trelqo-dm', [path]);
  const second = await getCachedSignedStorageUrls(userB, 'trelqo-dm', [path]);
  assert.equal(signRequests, 2);
  assert.notEqual(first.get(path), second.get(path));
});
