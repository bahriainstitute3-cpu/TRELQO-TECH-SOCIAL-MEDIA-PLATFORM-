'use client';

import { useEffect } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

// Logs the user out soon after an admin suspends or blocks the account.
export function AccountGuard() {
  useEffect(() => {
    let leaving = false;
    async function check() {
      const db = (globalThis as unknown as { trelqoDb?: SupabaseClient }).trelqoDb;
      if (!db || leaving) return;
      const { data: auth } = await db.auth.getSession();
      if (!auth.session) return;
      const { data, error } = await db.rpc('my_account_state');
      if (error || data !== 'suspended') return;
      leaving = true;
      await db.auth.signOut({ scope: 'local' });
      window.alert('Your account has been suspended by the admin.');
      window.location.assign('/');
    }
    const timer = window.setInterval(() => void check(), 10_000);
    window.addEventListener('focus', check);
    void check();
    return () => { window.clearInterval(timer); window.removeEventListener('focus', check); };
  }, []);
  return null;
}
