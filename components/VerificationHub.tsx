'use client';

import { AppForm, FormInput, FormSelect, FormTextarea } from './FormControls';

import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type VerificationApplication = {
  id: string;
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

export function VerificationHub({ db, userId, name, username }: {
  db: SupabaseClient;
  userId: string;
  name: string;
  username: string;
}) {
  const [applications, setApplications] = useState<VerificationApplication[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [formOpen, setFormOpen] = useState(false);

  async function loadApplications() {
    setLoading(true);
    const { data, error } = await db.from('verification_applications')
      .select('id,full_name,username,category,reason,supporting_info,status,admin_note,created_at,reviewed_at')
      .eq('user_id', userId).order('created_at', { ascending: false });
    if (error) setMessage(`Could not load applications: ${error.message}`);
    else setApplications((data ?? []) as VerificationApplication[]);
    setLoading(false);
  }

  useEffect(() => { void loadApplications(); }, [userId]);

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (applications.some(application => application.status === 'pending')) return;
    setBusy(true);
    setMessage('');
    const form = new FormData(event.currentTarget);
    const { error } = await db.from('verification_applications').insert({
      user_id: userId,
      full_name: String(form.get('full_name') ?? '').trim(),
      username: String(form.get('username') ?? '').trim().replace(/^@/, ''),
      category: String(form.get('category') ?? ''),
      reason: String(form.get('reason') ?? '').trim(),
      supporting_info: String(form.get('supporting_info') ?? '').trim(),
      consent_confirmed: form.get('accurate_information') === 'on',
      status: 'pending',
    });
    if (error) setMessage(error.code === '23505' ? 'You already have an application awaiting review.' : `Application could not be submitted: ${error.message}`);
    else {
      setMessage('Application submitted. You will see the review status here and receive an in-app notification.');
      setFormOpen(false);
      await loadApplications();
    }
    setBusy(false);
  }

  const pending = applications.some(application => application.status === 'pending');
  return <section className="stack verification-hub">
    <div className="card stack"><p className="eyebrow">Qlipzagram VERIFIED</p><h2>Help people recognize the authentic account</h2><p className="muted">Qlipzagram Verified confirms that a public person, creator, business, or organization is represented by its authentic account. Our team reviews authenticity, public presence, profile completeness, and the details you submit. A complete profile and reliable public links can help reviewers assess your application.</p><div className="form-grid two-col"><div><strong>What we review</strong><p className="muted small">Authenticity, account identity, profile credibility, and whether verification is useful to the community.</p></div><div><strong>Why applications can be declined</strong><p className="muted small">We may not be able to confirm the identity, public information may be incomplete, or the account may not meet current review criteria. You can apply again after addressing the feedback.</p></div></div><p className="muted tiny">Review timing can vary. Qlipzagram never asks for passwords or payment to review an application. Supporting information is visible only to you and authorized reviewers.</p></div>
    <div className="card stack">
      <div><h2>Request verification</h2><p className="muted">Tell us who you are and why people should be able to identify this account as authentic. Share public links or evidence details; do not submit passwords or sensitive identity numbers.</p></div>
      {pending ? <p className="status-message">Your application is awaiting review.</p> : <AppForm className="stack" onSubmit={event => void submit(event)}>
        {!formOpen ? <button type="button" className="button self-start" onClick={() => setFormOpen(true)}>Apply for verification</button> : <>
        <div className="form-grid two-col">
          <label className="field-label">Full name<FormInput name="full_name" required maxLength={120} defaultValue={name} /></label>
          <label className="field-label">Username<FormInput name="username" required maxLength={40} defaultValue={username} /></label>
        </div>
        <label className="field-label">Application category<FormSelect name="category" required defaultValue=""><option value="" disabled>Select a category</option><option>Creator</option><option>Business</option><option>Public figure</option><option>Organization</option><option>Journalist</option><option>Other</option></FormSelect></label>
        <label className="field-label">Why should this account be verified?<FormTextarea name="reason" required minLength={30} maxLength={2000} rows={5} placeholder="Describe your public presence and why account authenticity matters." /></label>
        <label className="field-label">Public links or supporting details<FormTextarea name="supporting_info" maxLength={3000} rows={3} placeholder="Add links to an official website or public profiles." /></label>
        <label className="checkbox-row"><FormInput type="checkbox" name="accurate_information" required />I confirm these details are accurate and I am authorized to represent this account.</label>
        {message && <p className="status-message" role="status">{message}</p>}
        <div className="row"><button className="button self-start" disabled={busy}>{busy ? 'Submitting…' : 'Submit application'}</button><button type="button" className="button button-outline" disabled={busy} onClick={() => setFormOpen(false)}>Cancel</button></div>
        </>}
      </AppForm>}
      {!pending && message && !applications.length && <p className="muted small">Only the account owner and authorized administrators can access these details.</p>}
    </div>
    <div className="card stack"><h2>Application history</h2>
      {loading ? <p className="muted">Loading application history…</p> : applications.length ? applications.map(application => <article className="verification-application-row" key={application.id}>
        <div className="row"><strong>{application.category}</strong><span className={`status-badge ${application.status}`}>{application.status}</span></div>
        <p className="muted small">Submitted {new Date(application.created_at).toLocaleString()}</p>
        {application.admin_note && <p>{application.admin_note}</p>}
      </article>) : <p className="muted">No verification applications yet.</p>}
      {message && (pending || applications.length > 0) && <p className="muted small" role="status">{message}</p>}
    </div>
  </section>;
}
