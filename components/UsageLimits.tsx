'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import './admin-platform.css';

type Item = { used: number; limit: number | null; period: string };
type Usage = Record<'posts' | 'reels' | 'follows' | 'reports' | 'products', Item> & { username_next_change: string | null };
type Key = 'posts' | 'reels' | 'follows' | 'reports' | 'products';

export function UsageLimits({ db, show = ['posts', 'reels', 'follows', 'reports', 'products'], refresh }: { db: SupabaseClient; show?: Key[]; refresh?: unknown }) {
  const [usage, setUsage] = useState<Usage | null>(null);
  const load = useCallback(() => { void db.rpc('my_platform_usage').then(({ data }) => setUsage(data as Usage | null)); }, [db]);
  useEffect(load, [load, refresh]);
  if (!usage) return null;
  const next = usage.username_next_change;
  return <div className="ap-usage" aria-label="Your remaining limits">
    {show.filter(key => usage[key]?.limit !== null).map(key => {
      const item = usage[key];
      return <span key={key}>{key}: <strong>{Math.max(0, item.limit! - item.used)}</strong> of {item.limit} left{item.period === 'total' ? '' : ` ${item.period}`}</span>;
    })}
    {show.length > 2 && next && Date.parse(next) > Date.now() && <span>Next username change: {new Date(next).toLocaleDateString()}</span>}
  </div>;
}
