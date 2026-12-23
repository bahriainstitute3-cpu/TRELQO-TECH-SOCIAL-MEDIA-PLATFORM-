'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Activity = {
  qualifying_count: number;
  badge: string | null;
  activity_status: 'locked' | 'unlocked' | 'revoked';
  unlocked_at: string | null;
  badge_granted: boolean;
};

export function RewardsPanel({ db, userId }: { db: SupabaseClient; userId: string }) {
  const [activity, setActivity] = useState<Activity | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: queryError } = await db.rpc('get_my_verified_activity');
    if (queryError) setError(`Verified activity could not load: ${queryError.message}. Apply migration 020_verified_activity_badge.sql.`);
    else {
      const row = Array.isArray(data) ? data[0] : data;
      setActivity(row ? row as Activity : null);
    }
    setLoading(false);
  }, [db, userId]);

  useEffect(() => {
    void load();
    const refresh = () => void load();
    window.addEventListener('trelqo:verified-activity-updated', refresh);
    return () => window.removeEventListener('trelqo:verified-activity-updated', refresh);
  }, [load]);

  if (loading) return <section className="card activity-progress"><p className="eyebrow">VERIFIED ACTIVITY</p><div className="activity-skeleton" role="status">Loading your verified activity…</div></section>;
  if (error) return <section className="card activity-progress"><p className="eyebrow">VERIFIED ACTIVITY</p><p className="status-message" role="alert">{error}</p><button type="button" className="button button-outline button-small" onClick={() => void load()}>Retry</button></section>;
  if (!activity) return null;

  const count = Math.max(0, activity.qualifying_count || 0);
  const progress = Math.min(100, count);
  const remaining = Math.max(0, 100 - count);
  const unlocked = activity.activity_status === 'unlocked';
  const badgeTitle = activity.badge === 'golden' ? 'Founder Golden Badge' : activity.badge ? `${activity.badge[0].toUpperCase()}${activity.badge.slice(1)} Verified` : 'Verified Activity Badge';

  return <section className="card activity-progress">
    <div className="activity-progress-heading"><div><p className="eyebrow">VERIFIED ACTIVITY</p><h3>{unlocked ? 'Milestone reached' : 'Your 100 post milestone'}</h3><p className="muted small">Original posts and reels count once. Deleted posts no longer count.</p></div><span className={`activity-badge-preview ${unlocked ? 'unlocked' : ''}`} title={badgeTitle} aria-label={badgeTitle}>✓</span></div>
    <div className="activity-progress-stats"><strong>{count} / 100</strong><span>{unlocked ? 'Verified Activity unlocked' : `${remaining} more ${remaining === 1 ? 'post' : 'posts'} to go`}</span></div>
    <div className="activity-progress-track" role="progressbar" aria-label="Verified activity progress" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress}><span style={{ width: `${progress}%` }}/></div>
    {activity.activity_status === 'revoked' && <p className="activity-revoked" role="status">This activity badge was revoked by an administrator. Your milestone progress remains recorded.</p>}
    {unlocked && activity.badge && activity.badge !== 'white' && <p className="muted tiny">Your existing {badgeTitle} remains the badge shown on your profile.</p>}
    {unlocked && activity.unlocked_at && <p className="muted tiny activity-unlocked-date">Unlocked {new Date(activity.unlocked_at).toLocaleDateString()}</p>}
  </section>;
}
