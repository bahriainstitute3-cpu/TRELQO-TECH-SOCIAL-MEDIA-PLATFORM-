'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

export function ProfileCategory({ db, userId }: { db: SupabaseClient | null; userId: string }) {
  const [category, setCategory] = useState('');
  useEffect(() => {
    let active = true;
    setCategory('');
    if (!db) return;
    void db.rpc('visible_profile_details', { target: userId }).then(({ data, error }) => {
      if (active && !error) setCategory((data as { category?: string } | null)?.category ?? '');
    });
    return () => { active = false; };
  }, [db, userId]);
  if (!category) return null;
  return <p className="tt-meta"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden="true"><path d="M4 8h16v12H4zM9 8V4h6v4M4 13h16" /></svg>{category}</p>;
}
