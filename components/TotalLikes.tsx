'use client';

import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

/** All likes received across a user's posts and reels. */
export function TotalLikes({ db, userId }: { db: SupabaseClient | null; userId: string }) {
  const [total, setTotal] = useState<number | null>(null);

  useEffect(() => {
    let active = true;
    setTotal(null);
    if (!db) return;
    void db.rpc('get_total_likes', { target_user: userId }).then(({ data, error }) => {
      if (active && !error) setTotal(Number(data ?? 0));
    });
    return () => { active = false; };
  }, [db, userId]);

  return <span><strong>{total === null ? '–' : total.toLocaleString()}</strong><small>likes</small></span>;
}
