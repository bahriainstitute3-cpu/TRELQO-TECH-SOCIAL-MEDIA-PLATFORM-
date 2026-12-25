'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type ScreenTimeUser = {
  id: string;
  name: string;
  username: string;
  account_status: string;
  created_at: string;
  total_seconds: number;
  session_count: number;
  last_active_at: string | null;
};
type ScreenTimeReport = {
  total_users: number;
  active_users: number;
  active_users_today: number;
  active_users_this_week: number;
  total_seconds: number;
  average_seconds: number;
  daily_totals: { activity_date: string; total_seconds: number; active_users: number }[];
  section_totals: Record<string, number>;
  users: ScreenTimeUser[];
};

function utcDateOffset(days: number) {
  return new Date(Date.now() + days * 86400000).toISOString().slice(0, 10);
}
function durationLabel(seconds: number) {
  const value = Math.max(0, Number(seconds) || 0);
  return `${Math.floor(value / 3600)}h ${Math.floor((value % 3600) / 60)}m`;
}

export function AdminScreenTime({ db }: { db: SupabaseClient }) {
  const [startDate, setStartDate] = useState(utcDateOffset(-6));
  const [endDate, setEndDate] = useState(utcDateOffset(0));
  const [query, setQuery] = useState('');
  const [appliedQuery, setAppliedQuery] = useState('');
  const [report, setReport] = useState<ScreenTimeReport | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    const { data, error: requestError } = await db.rpc('admin_get_screen_time', {
      start_on: startDate,
      end_on: endDate,
      search_term: appliedQuery.trim(),
    });
    if (requestError) {
      setReport(null);
      setError(requestError.message);
    } else setReport(data as ScreenTimeReport);
    setLoading(false);
  }, [db, startDate, endDate, appliedQuery]);

  useEffect(() => { void load(); }, [load]);
  const sectionEntries = Object.entries(report?.section_totals ?? {}).sort((a, b) => b[1] - a[1]);
  const sectionMax = Math.max(1, ...sectionEntries.map(([, seconds]) => seconds));
  const dailyMax = Math.max(1, ...(report?.daily_totals ?? []).map(item => item.total_seconds));

  return <section className="stack admin-screen-time">
    <div className="card stack">
      <div className="row admin-screen-time-filters">
        <label className="field-label">From<input type="date" value={startDate} max={endDate} onChange={event => setStartDate(event.target.value)} /></label>
        <label className="field-label">To<input type="date" value={endDate} min={startDate} max={utcDateOffset(0)} onChange={event => setEndDate(event.target.value)} /></label>
        <label className="field-label grow">User search<input value={query} onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') setAppliedQuery(query); }} placeholder="Name, username or exact account ID" /></label>
        <button type="button" className="button button-outline button-small self-end" disabled={loading} onClick={() => setAppliedQuery(query)}>{loading ? 'Loading…' : 'Apply'}</button>
        <button type="button" className="button button-outline button-small self-end" disabled={loading} onClick={() => void load()}>Refresh</button>
      </div>
      <p className="muted tiny">Aggregate totals are available to administrators. Searching for accounts records an access audit event. Private messages and content are not included.</p>
    </div>
    {error && <div className="card" role="alert"><p className="status-message">Screen-time analytics failed: {error}</p><button type="button" className="button button-outline button-small" onClick={() => void load()}>Retry</button></div>}
    {loading && <div className="card search-result-skeleton" aria-label="Loading user analytics"/>}
    {!loading && !error && report && <>
      <div className="kpi-grid admin-screen-time-kpis"><article className="kpi-card"><span>Profiles in result</span><strong>{report.total_users.toLocaleString()}</strong></article><article className="kpi-card"><span>Active today</span><strong>{report.active_users_today.toLocaleString()}</strong></article><article className="kpi-card"><span>Active this week</span><strong>{report.active_users_this_week.toLocaleString()}</strong></article><article className="kpi-card"><span>Total usage · range</span><strong>{durationLabel(report.total_seconds)}</strong></article><article className="kpi-card"><span>Average per active profile</span><strong>{durationLabel(report.average_seconds)}</strong></article></div>
      <section className="card stack"><h3>Daily usage trend</h3>{report.daily_totals.length ? <div className="screen-time-bars">{report.daily_totals.map(day => <div className="screen-time-bar-column" key={day.activity_date} title={`${durationLabel(day.total_seconds)} across ${day.active_users} active profiles`}><strong>{durationLabel(day.total_seconds)}</strong><span className="screen-time-bar-track"><i style={{ height: `${Math.max(day.total_seconds ? 4 : 0, day.total_seconds / dailyMax * 100)}%` }}/></span><small>{new Date(`${day.activity_date}T00:00:00Z`).toLocaleDateString(undefined, { month: 'numeric', day: 'numeric', timeZone: 'UTC' })}</small></div>)}</div> : <p className="muted small">No activity in this range.</p>}</section>
      <section className="card stack"><h3>Usage by section</h3>{sectionEntries.length ? sectionEntries.map(([section, seconds]) => <div className="admin-usage-bar" key={section}><div><span>{section[0].toUpperCase() + section.slice(1)}</span><strong>{durationLabel(seconds)}</strong></div><span className="admin-usage-track"><i style={{ width: `${Math.max(1, seconds / sectionMax * 100)}%` }}/></span></div>) : <p className="muted small">No activity in this range.</p>}</section>
      <div className="card table-wrap"><table className="data-table"><thead><tr><th>User</th><th>Status</th><th>Created</th><th>Usage</th><th>Sessions</th><th>Last active</th></tr></thead><tbody>{report.users.map(user => <tr key={user.id}><td><strong>{user.name}</strong><div className="muted tiny">@{user.username} · {user.id}</div></td><td><span className={`status-badge ${user.account_status}`}>{user.account_status}</span></td><td>{new Date(user.created_at).toLocaleDateString()}</td><td>{durationLabel(user.total_seconds)}</td><td>{user.session_count.toLocaleString()}</td><td>{user.last_active_at ? new Date(user.last_active_at).toLocaleString() : '—'}</td></tr>)}</tbody></table>{!report.users.length && <p className="muted small">No matching accounts.</p>}</div>
    </>}
  </section>;
}
