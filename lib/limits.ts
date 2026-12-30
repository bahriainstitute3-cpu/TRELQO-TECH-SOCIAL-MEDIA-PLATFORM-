'use client';

import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

export type PlatformSetting = {
  key: string; section: 'account' | 'content' | 'marketplace' | 'security'; label: string; unit: string;
  value: number; enabled: boolean; default_value: number; default_enabled: boolean;
  min_value: number; max_value: number; toggle_only: boolean; sort: number;
};
/** key -> limit; a missing key means "no limit" (switched off, or settings not loaded yet). */
export type Limits = Record<string, number | undefined>;

export async function fetchLimits(db: SupabaseClient): Promise<Limits> {
  const { data } = await db.from('platform_settings').select('key,value,enabled');
  return Object.fromEntries((data ?? []).filter(row => row.enabled).map(row => [row.key as string, row.value as number]));
}

export function usePlatformLimits(db: SupabaseClient | null): Limits {
  const [limits, setLimits] = useState<Limits>({});
  useEffect(() => {
    if (!db) return;
    let active = true;
    const load = () => void fetchLimits(db).then(next => { if (active) setLimits(next); });
    load();
    const channel = db.channel(`platform-settings-${crypto.randomUUID()}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'platform_settings' }, load)
      .subscribe();
    return () => { active = false; void db.removeChannel(channel); };
  }, [db]);
  return limits;
}

export function tooBig(file: File, limitMb: number | undefined) {
  return limitMb !== undefined && file.size > limitMb * 1024 * 1024;
}

export function deviceId() {
  try {
    let id = localStorage.getItem('trelqo-device-id');
    if (!id) { id = crypto.randomUUID(); localStorage.setItem('trelqo-device-id', id); }
    return id;
  } catch { return ''; }
}

// The function is optional until it is deployed; a missing function must not stop sign-in.
async function secureAuth(db: SupabaseClient, body: Record<string, unknown>) {
  const { data, error } = await db.functions.invoke('secure-auth', { body });
  if (error && (error.name === 'FunctionsFetchError' || (error.context as Response | undefined)?.status === 404)) return null;
  if (error) return { error: 'Sign-in protection is unavailable. Please try again.' };
  return data as { error?: string; session?: { access_token: string; refresh_token: string } };
}

export async function secureSignIn(db: SupabaseClient, email: string, password: string) {
  const result = await secureAuth(db, { action: 'login', email, password });
  if (!result) return db.auth.signInWithPassword({ email, password });
  if (!result.session) return { data: { user: null, session: null }, error: { message: result.error ?? 'Sign-in failed.' } };
  return db.auth.setSession(result.session);
}

export async function securePasswordReset(db: SupabaseClient, email: string, redirectTo: string) {
  const result = await secureAuth(db, { action: 'reset', email, redirectTo });
  if (!result) return db.auth.resetPasswordForEmail(email, { redirectTo });
  return { data: {}, error: result.error ? { message: result.error } : null };
}

export async function verifyCloudUpload(db: SupabaseClient, url: string) {
  const { data, error } = await db.functions.invoke('verify-upload', { body: { url } });
  if (error) throw new Error('The server could not verify this upload.');
  if (data?.error) throw new Error(data.error);
}
