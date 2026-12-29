'use client';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

export function BusinessApplicationsAdmin({ db, onNotify }: { db: SupabaseClient; onNotify: (m: string) => void }) {
  const [filter, setFilter] = useState('pending');
  const [rows, setRows] = useState<any[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);
  const load = useCallback(async () => {
    const { data, error } = await db.from('business_accounts').select('*').eq('status', filter).ilike('data->>business_name', `%${search}%`).order('submitted_at').range(page * 10, page * 10 + 9);
    if (error) onNotify(error.message);
    setRows(data ?? []);
  }, [db, filter, search, page, onNotify]);
  useEffect(() => { void load(); }, [load]);
  async function act(user: string, status: string) {
    const note = ['rejected', 'info_requested', 'suspended'].includes(status) ? window.prompt('Reason shown to the applicant') : '';
    if (note === null) return;
    const { error } = await db.rpc('review_business', { p_user: user, p_status: status, p_note: note });
    onNotify(error?.message ?? 'Application updated.');
    await load();
  }
  const actions: Record<string, [string, string][]> = {
    pending: [['under_review', 'Start review'], ['approved', 'Approve'], ['rejected', 'Reject'], ['info_requested', 'Request information']],
    under_review: [['approved', 'Approve'], ['rejected', 'Reject'], ['info_requested', 'Request information']],
    approved: [['suspended', 'Suspend']], suspended: [['approved', 'Restore']],
  };
  return <section>
    <h3>Business account applications</h3>
    <select value={filter} onChange={e => { setFilter(e.target.value); setPage(0); }}>{['pending', 'under_review', 'info_requested', 'approved', 'rejected', 'suspended'].map(s => <option key={s} value={s}>{s.replace('_', ' ')}</option>)}</select>
    <input placeholder="Search business name" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} />
    {!rows.length && <p>No applications with this status.</p>}
    {rows.map(r => <details key={r.user_id}>
      <summary>{r.data.business_name} ({r.data.full_name})</summary>
      <p>Activities: {r.activities.join(', ')}<br />Submitted: {r.submitted_at && new Date(r.submitted_at).toLocaleString()}<br />User ID: {r.user_id}</p>
      {Object.entries(r.data).map(([k, v]) => <p key={k}>{k.replace('_', ' ')}: {String(v)}</p>)}
      {actions[r.status]?.map(([s, label]) => <button type="button" className="button button-outline button-small" key={s} onClick={() => act(r.user_id, s)}>{label}</button>)}
    </details>)}
    <p><button type="button" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button> Page {page + 1} <button type="button" disabled={rows.length < 10} onClick={() => setPage(page + 1)}>Next</button></p>
  </section>;
}
