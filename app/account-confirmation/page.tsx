'use client';

import { useEffect, useState } from 'react';
import { createClient } from '@supabase/supabase-js';
import {
  DeviceAccount,
  PENDING_KEY_PATTERN,
  deviceAccountsStorageKey,
  getAccountAuthClient,
  extractAuthErrorFromUrl,
  parseDeviceAccounts,
  storeDeviceAccounts,
  supabaseKey,
  supabaseUrl,
} from '../../lib/supabase';

export default function AccountConfirmationPage() {
  const [status, setStatus] = useState('Verifying your account…');
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    void (async () => {
      if (!supabaseUrl || !supabaseKey) {
        throw new Error('Supabase is not configured.');
      }

      const callbackError = extractAuthErrorFromUrl(window.location.href);
      if (callbackError) {
        throw new Error(`Sign-in could not be completed: ${callbackError}`);
      }

      const searchParams = new URLSearchParams(window.location.search);
      const pendingKey = searchParams.get('pending_key') ?? '';
      if (!PENDING_KEY_PATTERN.test(pendingKey)) {
        throw new Error('This account verification link is invalid or expired.');
      }

      const pendingClient = createClient(supabaseUrl, supabaseKey, {
        auth: {
          persistSession: true,
          autoRefreshToken: false,
          detectSessionInUrl: true,
          storageKey: pendingKey,
        },
      });

      const { data: pendingResult, error: pendingError } = await pendingClient.auth.getSession();
      if (pendingError) throw pendingError;
      if (!pendingResult.session) {
        throw new Error(
          'Account verification did not return a sign-in session. Open the link in the same browser where you started, or log in directly to add the account.',
        );
      }

      const userId = pendingResult.session.user.id;
      const accountClient = getAccountAuthClient(userId);
      const { data: currentResult, error: currentError } = await accountClient.auth.getSession();
      if (currentError) throw currentError;
      if (currentResult.session?.access_token !== pendingResult.session.access_token) {
        const { error } = await accountClient.auth.setSession({
          access_token: pendingResult.session.access_token,
          refresh_token: pendingResult.session.refresh_token,
        });
        if (error) throw error;
      }

      const { data: profile, error: profileError } = await accountClient
        .from('profiles')
        .select('id,name,username,avatar_url')
        .eq('id', userId)
        .maybeSingle();
      if (profileError) throw profileError;
      if (!profile) {
        throw new Error('The account profile was not created. Apply the latest platform.sql, then retry the verification link.');
      }

      const existingAccounts = parseDeviceAccounts(localStorage.getItem(deviceAccountsStorageKey));
      const account: DeviceAccount = {
        id: userId,
        name: profile.name ?? 'Member',
        username: profile.username ?? '',
        avatar_url: profile.avatar_url ?? null,
      };
      storeDeviceAccounts([
        ...existingAccounts.filter(item => item.id !== userId),
        account,
      ]);

      const { error: cleanupError } = await pendingClient.auth.signOut({ scope: 'local' });
      if (cleanupError) {
        throw new Error(`Account added, but temporary sign-in cleanup failed: ${cleanupError.message}`);
      }

      if (!active) return;
      setStatus('Account added. Returning to TRELQO…');
      window.location.replace('/?account_added=1');
    })().catch(error => {
      if (!active) return;
      setFailed(true);
      setStatus(error instanceof Error ? error.message : 'Could not complete account verification.');
    });

    return () => {
      active = false;
    };
  }, []);

  return (
    <main className="setup-page">
      <section className="auth-card" aria-live="polite">
        <span className="brand-mark">TRELQO<span>.</span></span>
        <h1>Account verification</h1>
        <p className={failed ? 'status-message' : undefined}>{status}</p>
        <a href="/">Return to TRELQO</a>
      </section>
    </main>
  );
}
