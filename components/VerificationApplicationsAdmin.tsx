'use client';

import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

import { AdminPerson } from './AdminPerson';

type ApplicationRow = {
  id: string;
  user_id: string;
  full_name: string;
  username: string;
  category: string;
  reason: string;
  supporting_info: string;
  status: 'pending' | 'approved' | 'rejected';
  admin_note: string | null;
  created_at: string;
  reviewed_at: string | null;
};

export function VerificationApplicationsAdmin({ db, onNotify, onOpenProfile }: { db: SupabaseClient; onNotify: (message: string) => void; onOpenProfile?: (userId: string) => void }) {
  const [rows, setRows] = useState<ApplicationRow[]>([]);
  const [status, setStatus] = useState('pending');
  const [query, setQuery] = useState('');
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState('');

  async function load() {
    setLoading(true);
    const { data, error } = await db.from('verification_applications')
      .select('id,user_id,full_name,username,category,reason,supporting_info,status,admin_note,created_at,reviewed_at')
      .order('created_at', { ascending: false }).limit(500);
    if (error) onNotify(`Verification applications could not be loaded: ${error.message}`);
    else setRows((data ?? []) as ApplicationRow[]);
    setLoading(false);
  }

  useEffect(() => { void load(); }, []);

  async function review(application: ApplicationRow, decision: 'approve' | 'reject') {
    const note = notes[application.id]?.trim() ?? '';
    if (decision === 'reject' && !note) {
      onNotify('Add a clear reason before rejecting this application.');
      return;
    }
    setBusyId(application.id);
    const { error } = await db.rpc('admin_review_verification_application', {
      target_application: application.id,
      decision,
      decision_note: note,
    });
    if (error) onNotify(`Review failed: ${error.message}`);
    else {
      onNotify(decision === 'approve' ? 'Verification approved.' : 'Application rejected with a reason.');
      await load();
    }
    setBusyId('');
  }

  async function remove(application: ApplicationRow) {
    if (!window.confirm(`Remove the request from @${application.username}? This cannot be undone. An already granted badge is not removed.`)) return;
    setBusyId(application.id);
    const { data, error } = await db.from('verification_applications').delete().eq('id', application.id).select('id');
    if (error || !data?.length) onNotify(`Remove failed: ${error?.message ?? 'Nothing was deleted. Check admin session and migration 081.'}`);
    else {
      onNotify('Verification request removed.');
      await load();
    }
    setBusyId('');
  }

  const visibleRows = rows.filter(row => (status === 'all' || row.status === status)
    && (!query.trim() || `${row.full_name} ${row.username} ${row.category} ${row.user_id}`.toLowerCase().includes(query.trim().toLowerCase())));
  return <section className="stack">
    <div className="card stack">
      <div className="row"><div className="grow"><h2>Verification applications</h2><p className="muted small">Review applicant details and supporting links. Decisions are recorded with the administrator and an audit history.</p></div><button className="button button-outline button-small" disabled={loading} onClick={() => void load()}>Refresh</button></div>
      <div className="form-grid two-col"><label className="field-label">Status<select value={status} onChange={event => setStatus(event.target.value)}><option value="pending">Pending</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="all">All applications</option></select></label><label className="field-label">Search applicant<input value={query} onChange={event => setQuery(event.target.value)} placeholder="Name, username, or account ID" /></label></div>
      {loading ? <p className="muted">Loading applications…</p> : visibleRows.length ? visibleRows.map(application => <article className="card verification-admin-card" key={application.id}>
        <div className="row"><div className="grow"><h3>{application.full_name} <span className="muted">@{application.username}</span></h3><p className="muted small">{application.category} · submitted {new Date(application.created_at).toLocaleString()}</p><p className="muted tiny">Account ID: {application.user_id}</p></div><span className={`status-badge ${application.status}`}>{application.status}</span></div>
        <AdminPerson db={db} userId={application.user_id} label="Sent by" onOpenProfile={onOpenProfile} />
        <div><strong>Reason</strong><p>{application.reason}</p></div>
        {application.supporting_info && <div><strong>Supporting details</strong><p className="verification-supporting-info">{application.supporting_info}</p></div>}
        {application.admin_note && <p><strong>Previous review note:</strong> {application.admin_note}</p>}
        {application.status === 'pending' && <div className="stack"><label className="field-label">Review note<textarea rows={3} maxLength={2000} value={notes[application.id] ?? ''} onChange={event => setNotes(current => ({ ...current, [application.id]: event.target.value }))} placeholder="For a rejection, explain what the applicant should address." /></label><div className="row"><button className="button" disabled={busyId === application.id} onClick={() => void review(application, 'approve')}>{busyId === application.id ? 'Saving…' : 'Accept'}</button><button className="button button-outline danger" disabled={busyId === application.id} onClick={() => void review(application, 'reject')}>Reject</button></div></div>}
        <div className="row"><button type="button" className="text-button danger" disabled={busyId === application.id} onClick={() => void remove(application)}>Remove</button></div>
      </article>) : <p className="muted">No applications match this filter.</p>}
    </div>
  </section>;
}
