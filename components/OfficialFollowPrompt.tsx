'use client';

import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Official = { id: string; name: string; contact_email: string; following: boolean; answered: boolean };

/** Asked once per account. Nothing is followed unless the member presses Follow. */
export function OfficialFollowPrompt({ db, userId, onFollowed, onProfile }: { db: SupabaseClient; userId: string; onFollowed: (id: string) => void; onProfile: (id: string) => void }) {
  const [official, setOfficial] = useState<Official | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setOfficial(null);
    void db.rpc('official_profile').then(({ data }) => {
      const row = data as Official | null;
      if (active && row && row.id !== userId && !row.following && !row.answered) setOfficial(row);
    });
    return () => { active = false; };
  }, [db, userId]);

  if (!official) return null;

  async function answer(follow: boolean) {
    if (!official) return;
    setBusy(true); setError('');
    if (follow) {
      const { error: followError } = await db.rpc('request_or_follow_user', { target_user: official.id });
      if (followError) { setError(followError.message); setBusy(false); return; }
      onFollowed(official.id);
    }
    await db.from('official_follow_choices').upsert({ user_id: userId, followed: follow });
    setOfficial(null); setBusy(false);
  }

  return <section className="card stack" aria-label="Follow Qlipzagram Tech">
    <h3>Follow {official.name}?</h3>
    <p className="muted small">Official Qlipzagram updates. Contact: <a href={`mailto:${official.contact_email}`}>{official.contact_email}</a></p>
    <div className="row">
      <button type="button" className="button button-small" disabled={busy} onClick={() => void answer(true)}>Follow Qlipzagram Tech</button>
      <button type="button" className="button button-outline button-small" disabled={busy} onClick={() => void answer(false)}>Not now</button>
      <button type="button" className="text-button" onClick={() => onProfile(official.id)}>View profile</button>
    </div>
    {error && <p className="status-message" role="alert">{error}</p>}
  </section>;
}
