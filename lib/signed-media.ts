import type { SupabaseClient } from '@supabase/supabase-js';

type SignedUrlEntry = { expiresAt: number; request: Promise<string | null> };
const clientCaches = new WeakMap<SupabaseClient, Map<string, SignedUrlEntry>>();
const SIGNING_BATCH_SIZE = 100;
const MAX_CACHE_ENTRIES = 2000;

function cacheFor(client: SupabaseClient) {
  let cache = clientCaches.get(client);
  if (!cache) {
    cache = new Map();
    clientCaches.set(client, cache);
  }
  return cache;
}

/** Reuse signed URLs, coalesce concurrent requests, and keep account sessions isolated. */
export async function getCachedSignedStorageUrls(
  client: SupabaseClient,
  bucket: string,
  paths: Iterable<string>,
  expiresIn = 3600,
): Promise<Map<string, string>> {
  const uniquePaths = [...new Set(Array.from(paths).filter(path => Boolean(path)))];
  if (!uniquePaths.length) return new Map();

  const { data: sessionData } = await client.auth.getSession();
  const accountId = sessionData.session?.user.id ?? 'anonymous';
  const cache = cacheFor(client);
  const now = Date.now();
  const safetyWindow = Math.min(5 * 60, Math.max(15, Math.floor(expiresIn / 10))) * 1000;
  const ttl = Math.max(1000, expiresIn * 1000 - safetyWindow);
  const pending: Array<{ path: string; resolve: (url: string | null) => void }> = [];
  const entries = new Map<string, SignedUrlEntry>();

  for (const path of uniquePaths) {
    const key = `${accountId}:${bucket}:${expiresIn}:${path}`;
    const cached = cache.get(key);
    if (cached && cached.expiresAt > now) {
      entries.set(path, cached);
      continue;
    }

    let resolveRequest!: (url: string | null) => void;
    const request = new Promise<string | null>(resolve => { resolveRequest = resolve; });
    const entry = { expiresAt: now + ttl, request };
    cache.set(key, entry);
    entries.set(path, entry);
    pending.push({ path, resolve: resolveRequest });
  }

  if (cache.size > MAX_CACHE_ENTRIES) {
    const excess = cache.size - MAX_CACHE_ENTRIES;
    for (let index = 0; index < excess; index += 1) cache.delete(cache.keys().next().value!);
  }

  for (let offset = 0; offset < pending.length; offset += SIGNING_BATCH_SIZE) {
    const batch = pending.slice(offset, offset + SIGNING_BATCH_SIZE);
    void client.storage.from(bucket).createSignedUrls(batch.map(item => item.path), expiresIn)
      .then(({ data, error }) => {
        const signed = new Map<string, string>();
        if (!error) {
          for (const item of data ?? []) {
            if (typeof item.path === 'string' && typeof item.signedUrl === 'string') signed.set(item.path, item.signedUrl);
          }
        } else {
          const storageFailure = error as typeof error & { code?: string; error?: string };
          console.error('[TRELQO] Supabase Storage signed URL request failed', {
            bucket,
            paths: batch.map(item => item.path),
            code: storageFailure.code ?? error.statusCode,
            status: error.status,
            message: error.message,
            details: storageFailure.error,
          });
        }
        for (const item of batch) {
          const url = signed.get(item.path) ?? null;
          item.resolve(url);
          if (!url) cache.delete(`${accountId}:${bucket}:${expiresIn}:${item.path}`);
        }
      })
      .catch((error: unknown) => {
        const failure = error && typeof error === 'object'
          ? error as { code?: string; status?: number; statusCode?: number; message?: string; details?: string; hint?: string }
          : null;
        console.error('[TRELQO] Supabase Storage signed URL request rejected', {
          bucket,
          paths: batch.map(item => item.path),
          code: failure?.code,
          status: failure?.status ?? failure?.statusCode,
          message: failure?.message ?? String(error),
          details: failure?.details,
          hint: failure?.hint,
        });
        for (const item of batch) {
          item.resolve(null);
          cache.delete(`${accountId}:${bucket}:${expiresIn}:${item.path}`);
        }
      });
  }

  const resolved = await Promise.all(uniquePaths.map(async path => [path, await entries.get(path)!.request] as const));
  return new Map(resolved.flatMap(([path, url]) => url ? [[path, url] as const] : []));
}

export async function getCachedSignedStorageUrl(
  client: SupabaseClient,
  bucket: string,
  path: string,
  expiresIn = 3600,
) {
  return (await getCachedSignedStorageUrls(client, bucket, [path], expiresIn)).get(path) ?? null;
}
