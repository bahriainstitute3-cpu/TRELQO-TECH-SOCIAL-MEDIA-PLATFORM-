'use client';

import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Waiting = Map<string, Array<(count: number) => void>>;
let waiting: Waiting = new Map();

/** Save count for one post. Cards rendered together share a single request. */
export function useSaveCount(db: SupabaseClient | null, postId: string, saved: boolean) {
  const [count, setCount] = useState<number | null>(null);

  useEffect(() => {
    if (!db) return;
    let active = true;
    if (!waiting.size) {
      setTimeout(async () => {
        const batch = waiting;
        waiting = new Map();
        const { data, error } = await db.rpc('get_post_save_counts', { target_posts: [...batch.keys()] });
        if (error) return;
        const counts = new Map(((data ?? []) as { post_id: string; save_count: number }[])
          .map(row => [row.post_id, Number(row.save_count)]));
        batch.forEach((listeners, id) => listeners.forEach(listener => listener(counts.get(id) ?? 0)));
      }, 30);
    }
    const listener = (value: number) => { if (active) setCount(value); };
    waiting.set(postId, [...(waiting.get(postId) ?? []), listener]);
    return () => { active = false; };
  }, [db, postId, saved]);

  return count;
}
