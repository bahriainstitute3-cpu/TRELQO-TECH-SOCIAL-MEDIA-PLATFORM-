'use client';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Icon } from './Icon';

export function BusinessNavButton(_: { db: SupabaseClient; userId: string }) {
  return <button type="button" className="nav-link" title="Business" aria-label="Business" onClick={() => window.location.assign('/business/dashboard')}>
    <span className="nav-icon"><Icon name="briefcase" /></span><span className="nav-label">Business</span>
  </button>;
}
