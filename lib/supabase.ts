import { createClient, SupabaseClient } from '@supabase/supabase-js';

export const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL ?? '';
export const supabaseKey =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY
  || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
  || '';

/** Auth callbacks stay on the app origin configured for this environment. */
export function getAppRedirectUrl(path = '/') {
  const origin = process.env.NEXT_PUBLIC_APP_URL?.trim() || window.location.origin;
  return new URL(path, origin).toString();
}

export const deviceAccountsStorageKey = 'trelqo-device-accounts-v1';
export const activeDeviceAccountStorageKey = 'trelqo-active-account-id';

export const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
export const PENDING_KEY_PATTERN = /^trelqo-account-pending-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const ALLOWED_IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif'] as const;
export const ALLOWED_POST_MEDIA_TYPES = [...ALLOWED_IMAGE_TYPES, 'video/mp4', 'video/webm'] as const;
export const MAX_PROFILE_IMAGE_BYTES = 10 * 1024 * 1024;
export const MAX_DM_ATTACHMENT_BYTES = 25 * 1024 * 1024;

export type DeviceAccount = {
  id: string;
  name: string;
  username: string;
  avatar_url: string | null;
};

const accountAuthClients = new Map<string, SupabaseClient>();

export function accountStorageKey(userId: string) {
  return `trelqo-account-${userId}`;
}

export function getAccountAuthClient(userId: string): SupabaseClient {
  if (!supabaseUrl || !supabaseKey) {
    throw new Error('Supabase is not configured.');
  }
  const existing = accountAuthClients.get(userId);
  if (existing) return existing;
  const client = createClient(supabaseUrl, supabaseKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: false,
      detectSessionInUrl: false,
      experimental: { recoveryCodes: true },
      storageKey: accountStorageKey(userId),
    },
  });
  accountAuthClients.set(userId, client);
  return client;
}

export function parseDeviceAccounts(value: string | null): DeviceAccount[] {
  if (!value) return [];
  const parsed: unknown = JSON.parse(value);
  if (!Array.isArray(parsed)) {
    throw new Error('Saved account list is invalid. Remove the corrupted browser account list and sign in again.');
  }
  return parsed.filter((account): account is DeviceAccount =>
    Boolean(account && typeof account === 'object'
      && typeof (account as Record<string, unknown>).id === 'string'
      && UUID_PATTERN.test((account as Record<string, unknown>).id as string)
      && typeof (account as Record<string, unknown>).name === 'string'
      && ((account as Record<string, unknown>).name as string).length <= 60
      && typeof (account as Record<string, unknown>).username === 'string'
      && ((account as Record<string, unknown>).username as string).length <= 30
      && ((account as Record<string, unknown>).avatar_url === null
        || typeof (account as Record<string, unknown>).avatar_url === 'string')),
  );
}

export function storeDeviceAccounts(accounts: DeviceAccount[]) {
  localStorage.setItem(deviceAccountsStorageKey, JSON.stringify(accounts));
}

export function getAccountConfirmationUrl(pendingKey: string) {
  return getAppRedirectUrl(`/account-confirmation/?pending_key=${encodeURIComponent(pendingKey)}`);
}

/**
 * Escapes SQL LIKE/ILIKE wildcard characters (\\, %, _) so user input like
 * usernames containing underscores is matched literally.
 */
export function escapeIlikePattern(value: string) {
  return value.replace(/[\\%_]/g, '\\$&');
}

/**
 * Extracts Supabase OAuth / email callback error details from either URL query
 * parameters or hash fragments.
 */
export function extractAuthErrorFromUrl(locationHref: string): string | null {
  try {
    const parsed = new URL(locationHref);
    const hashParams = new URLSearchParams(parsed.hash.replace(/^#/, ''));
    const errorDescription = parsed.searchParams.get('error_description')
      || hashParams.get('error_description');
    const errorCode = parsed.searchParams.get('error')
      || hashParams.get('error');
    if (errorDescription) return errorDescription.replace(/\+/g, ' ');
    if (errorCode) return errorCode;
    return null;
  } catch {
    return null;
  }
}

export function sanitizeFileName(name: string) {
  const cleaned = name.replace(/[^\w.-]+/g, '-').replace(/^-+|-+$/g, '');
  return cleaned || 'file';
}

export function safeFileExtension(fileName: string, mimeType: string) {
  const raw = fileName.includes('.') ? fileName.split('.').pop() ?? '' : mimeType.split('/').pop() ?? '';
  const cleaned = raw.toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
  return cleaned || 'bin';
}
