'use client';

import { AppForm, FormInput, FormSelect, FormTextarea } from './FormControls';

import { useState } from 'react';

const reportReasons: Record<string, string[]> = {
  Spam: ['Repeated unwanted posts', 'Unsolicited messages', 'Suspicious links or promotion'],
  'Fake account': ['Misleading identity information', 'Impersonating another person or organization'],
  'Impersonation': ['Pretending to be me', 'Pretending to be someone else', 'Pretending to represent an organization'],
  'Harassment or bullying': ['Targeted or bullying content', 'Repeated unwanted contact', 'Threats or intimidation'],
  'Hate or abusive behavior': ['Hateful or discriminatory language', 'Abusive or threatening behavior'],
  'Inappropriate content': ['Sexual or graphic content', 'Dangerous activity', 'Other concerning content'],
  'Scams or fraud': ['Requests for money or credentials', 'Misleading offer', 'Suspicious transaction'],
  'Intellectual property': ['Copied work', 'Unauthorized use of a trademark'],
  Other: ['Something else'],
};

export function ReportDialog({ targetType, onClose, onSubmit }: {
  targetType: string;
  onClose: () => void;
  onSubmit: (category: string, subcategory: string, explanation: string) => Promise<void>;
}) {
  const [category, setCategory] = useState('');
  const [subcategory, setSubcategory] = useState('');
  const [explanation, setExplanation] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!category || !subcategory) return;
    setBusy(true);
    setError('');
    try { await onSubmit(category, subcategory, explanation.trim()); }
    catch (cause) { setError(cause instanceof Error ? cause.message : 'The report could not be submitted.'); }
    finally { setBusy(false); }
  }
  return <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section className="modal-card report-dialog" role="dialog" aria-modal="true" aria-labelledby="report-title">
      <header className="row"><div className="grow"><p className="eyebrow">SAFETY AND MODERATION</p><h2 id="report-title">Report this {targetType}</h2></div><button type="button" className="icon-button" aria-label="Close report form" disabled={busy} onClick={onClose}>×</button></header>
      <AppForm className="stack" onSubmit={event => void submit(event)}>
        <label className="field-label">What is the main issue?<FormSelect required value={category} onChange={event => { setCategory(event.target.value); setSubcategory(''); }}><option value="">Choose a reason</option>{Object.keys(reportReasons).map(reason => <option key={reason}>{reason}</option>)}</FormSelect></label>
        {category && <label className="field-label">Tell us more<FormSelect required value={subcategory} onChange={event => setSubcategory(event.target.value)}><option value="">Choose the closest match</option>{reportReasons[category].map(reason => <option key={reason}>{reason}</option>)}</FormSelect></label>}
        {category && <label className="field-label">Additional context (optional)<FormTextarea rows={4} value={explanation} maxLength={350} onChange={event => setExplanation(event.target.value)} placeholder="Share details that will help our review team understand the issue." /></label>}
        <p className="muted tiny">Reports are private. The reported account will not see who sent this report. Submitting a report does not automatically suspend an account.</p>
        {error && <p className="status-message" role="alert">{error}</p>}
        <div className="row end"><button type="button" className="button button-outline" disabled={busy} onClick={onClose}>Cancel</button><button className="button" disabled={busy || !category || !subcategory}>{busy ? 'Submitting…' : 'Submit report'}</button></div>
      </AppForm>
    </section>
  </div>;
}
