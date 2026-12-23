'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type UserRow = {
  user_id: string;
  username: string;
  display_name: string;
  avatar_url: string | null;
  qualifying_count: number;
  verification_badge: string | null;
  activity_status: 'locked' | 'unlocked' | 'revoked';
  unlocked_at: string | null;
  revoked_at: string | null;
  badge_granted: boolean;
};
type HistoryRow = { id: string; user_id: string; badge: string | null; action: string; actor_id: string | null; reason: string; created_at: string };

export function VerifiedActivityAdmin({ db, onNotify }: { db: SupabaseClient; onNotify: (message: string) => void }) {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [history, setHistory] = useState<HistoryRow[]>([]);
  const [query, setQuery] = useState('');
  const [showHistory, setShowHistory] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');
  const [error, setError] = useState('');
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const [userResult, historyResult] = await Promise.all([
      db.rpc('admin_list_verified_activity'),
      db.from('verification_history').select('id,user_id,badge,action,actor_id,reason,created_at').order('created_at', { ascending: false }).limit(500),
    ]);
    if (userResult.error || historyResult.error) {
      setError((userResult.error ?? historyResult.error)?.message ?? 'Unable to load verified activity. Apply migration 020_verified_activity_badge.sql.');
    } else {
      setUsers((userResult.data ?? []) as UserRow[]);
      setHistory((historyResult.data ?? []) as HistoryRow[]);
    }
    setLoading(false);
  }, [db]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const refresh = () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
      refreshTimer.current = setTimeout(() => { refreshTimer.current = null; void load(); }, 350);
    };
    const channel = db.channel('verified-activity-admin-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'verification_history' }, refresh)
      .subscribe();
    return () => { if (refreshTimer.current) clearTimeout(refreshTimer.current); void db.removeChannel(channel); };
  }, [db, load]);

  const filtered = useMemo(() => {
    const normalized = query.trim().toLowerCase();
    return users.filter(user => !normalized || `${user.display_name} ${user.username}`.toLowerCase().includes(normalized));
  }, [query, users]);
  const unlockedCount = users.filter(user => user.activity_status === 'unlocked').length;
  const reachedCount = users.filter(user => user.qualifying_count >= 100).length;
  const revokedCount = users.filter(user => user.activity_status === 'revoked').length;

  async function setBadge(user: UserRow) {
    const decision = user.activity_status === 'unlocked' ? 'revoke' : 'restore';
    const reason = window.prompt(`${decision === 'revoke' ? 'Revoke' : 'Restore'} Verified Activity badge for @${user.username}. Add a reason:`, '');
    if (reason === null) return;
    if (reason.trim().length < 3) { onNotify('Enter a reason with at least 3 characters.'); return; }
    setBusyId(user.user_id);
    const { error: actionError } = await db.rpc('admin_set_verified_activity', { target_user: user.user_id, decision, reason: reason.trim() });
    setBusyId('');
    if (actionError) onNotify(actionError.message);
    else { onNotify(`Verified Activity badge ${decision === 'revoke' ? 'revoked' : 'restored'} for @${user.username}.`); await load(); }
  }

  return <section className="verified-admin stack">
    <header className="card verified-admin-header"><div><p className="eyebrow">BADGE MANAGEMENT</p><h2>Verified Activity</h2><p className="muted small">Progress is calculated from unique published posts and reels by the database.</p></div><button type="button" className="button button-outline button-small" disabled={loading} onClick={() => void load()}>{loading ? 'Refreshing…' : 'Refresh'}</button></header>
    {error && <div className="card stack"><p className="status-message" role="alert">Verified activity admin data could not load: {error}. Apply migration 020_verified_activity_badge.sql and refresh.</p></div>}
    <div className="verified-admin-stats"><article className="card"><span>Users at 100+</span><strong>{reachedCount}</strong></article><article className="card"><span>Badge unlocked</span><strong>{unlockedCount}</strong></article><article className="card"><span>Manually revoked</span><strong>{revokedCount}</strong></article></div>
    <div className="card stack"><div className="verified-admin-toolbar"><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Search name or username" aria-label="Search verified activity users"/><button type="button" className="button button-outline button-small" onClick={() => setShowHistory(value => !value)}>{showHistory ? 'View users' : 'Unlock history'}</button></div>
      {showHistory ? <div className="table-wrap"><table className="data-table"><thead><tr><th>User</th><th>Action</th><th>Reason</th><th>Time</th></tr></thead><tbody>{history.map(item => { const user = users.find(row => row.user_id === item.user_id); return <tr key={item.id}><td>{user ? `${user.display_name} @${user.username}` : item.user_id}</td><td>{item.action}</td><td>{item.reason}</td><td>{new Date(item.created_at).toLocaleString()}</td></tr>; })}</tbody></table>{!history.length && <p className="muted small">No badge history yet.</p>}</div> : <div className="table-wrap"><table className="data-table"><thead><tr><th>User</th><th>Progress</th><th>Badge</th><th>Milestone</th><th>Action</th></tr></thead><tbody>{filtered.map(user => <tr key={user.user_id}><td><strong>{user.display_name}</strong><div className="muted tiny">@{user.username}</div></td><td><strong>{user.qualifying_count} / 100</strong><div className="verified-admin-mini-track"><span style={{ width: `${Math.min(100, user.qualifying_count)}%` }}/></div></td><td>{user.verification_badge ?? '—'}</td><td><span className={`status-badge ${user.activity_status}`}>{user.activity_status}</span>{user.unlocked_at && <div className="muted tiny">{new Date(user.unlocked_at).toLocaleDateString()}</div>}</td><td>{user.activity_status === 'unlocked' || user.activity_status === 'revoked' ? <button type="button" className={`button button-small ${user.activity_status === 'unlocked' ? 'button-danger' : ''}`} disabled={busyId === user.user_id || (user.activity_status === 'revoked' && user.qualifying_count < 100)} onClick={() => void setBadge(user)}>{busyId === user.user_id ? 'Saving…' : user.activity_status === 'unlocked' ? 'Revoke' : user.qualifying_count < 100 ? 'Need 100' : 'Restore'}</button> : <span className="muted tiny">Locked</span>}</td></tr>)}</tbody></table>{!filtered.length && !loading && <p className="muted small">No matching users.</p>}</div>}
    </div>
  </section>;
}
