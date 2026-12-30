'use client';

import { AdminPerson } from './AdminPerson';
import { AppForm, FormInput, FormSelect, FormTextarea } from './FormControls';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Ticket = { id: string; ticket_number: number; user_id: string; category: string; subject: string; description: string; status: string; priority: string; created_at: string; attachment_path: string | null; email_delivery_status?: 'pending' | 'sent' | 'failed' };
type Reply = { id: string; ticket_id: string; sender_id: string; message: string; is_internal: boolean; created_at: string };
const categories = ['Account problems', 'Login problems', 'Profile problems', 'Posts and Reels', 'Messaging', 'Verification', 'Privacy and security', 'Reporting', 'Other'];
const priorities = ['Low', 'Normal', 'High', 'Urgent'];
const statuses = ['new', 'in_progress', 'waiting_user', 'resolved', 'closed'];

export function SupportCenter({ db, userId, isAdmin, onOpenProfile }: { db: SupabaseClient; userId: string; isAdmin: boolean; onOpenProfile?: (userId: string) => void }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [replies, setReplies] = useState<Reply[]>([]);
  const [category, setCategory] = useState(categories[0]);
  const [priority, setPriority] = useState('Normal');
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [page, setPage] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const attachmentInputRef = useRef<HTMLInputElement>(null);
  const [reply, setReply] = useState('');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const submissionId = useRef('');

  const load = useCallback(async () => {
    const { data, error: loadError } = await db.from('support_tickets').select('*').order('created_at', { ascending: false }).limit(100);
    if (loadError) setError(loadError.message);
    else setTickets((data ?? []) as Ticket[]);
  }, [db]);

  useEffect(() => {
    void load();
    if (!isAdmin) void (async () => {
      const [{ data: authData }, { data: profileData }] = await Promise.all([
        db.auth.getUser(),
        db.from('profiles').select('name').eq('id', userId).maybeSingle(),
      ]);
      setEmail(authData.user?.email ?? '');
      setName(profileData?.name ?? authData.user?.user_metadata?.name ?? '');
    })();
  }, [db, isAdmin, load, userId]);

  async function openTicket(ticket: Ticket) {
    setSelected(ticket);
    const { data, error: loadError } = await db.from('support_messages').select('*').eq('ticket_id', ticket.id).order('created_at');
    if (loadError) setError(loadError.message);
    else setReplies((data ?? []) as Reply[]);
  }

  async function sendEmail(ticketId: string) {
    setBusy(true);
    setError('');
    const { data, error: emailError } = await db.functions.invoke('send-support-email', { body: { ticketId } });
    if (emailError || !data?.delivered) {
      setError(data?.error ?? emailError?.message ?? 'Ticket saved, but support email delivery was not confirmed. You can retry.');
      await load();
    } else {
      submissionId.current = '';
      setStatus(`Ticket #${data.ticketNumber} was submitted and delivered to Qlipzagram support.`);
      await load();
    }
    setBusy(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    if (!submissionId.current) submissionId.current = crypto.randomUUID();
    const report = {
      _subject: `[Qlipzagram Support] ${subject.trim()}`,
      _template: 'table',
      _honey: '',
      Name: name.trim(),
      Email: email.trim(),
      Category: category,
      Priority: priority,
      Subject: subject.trim(),
      Page: page.trim(),
      Description: description.trim(),
      Browser: typeof navigator === 'undefined' ? 'Unavailable' : navigator.userAgent,
      Time: new Date().toISOString(),
    };

    const saveTicket = async (): Promise<Ticket> => {
      let path: string | null = null;
      if (attachment) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(attachment.type) || attachment.size > 10 * 1024 * 1024) throw new Error('Choose a JPG, PNG or WebP image under 10 MB.');
        path = `${userId}/${crypto.randomUUID()}-${attachment.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const { error: uploadError } = await db.storage.from('support-attachments').upload(path, attachment, { contentType: attachment.type, cacheControl: '300', upsert: false });
        if (uploadError) throw uploadError;
      }
      const values = { user_id: userId, category, priority: priority.toLowerCase(), subject: subject.trim(), description: description.trim(), relevant_page: page.trim() || null, attachment_path: path, client_submission_id: submissionId.current };
      const { data, error: insertError } = await db.from('support_tickets').insert(values).select('*').single();
      let ticket = data as Ticket | null;
      if (insertError?.code === '23505') {
        const { data: existing, error: lookupError } = await db.from('support_tickets').select('*').eq('user_id', userId).eq('client_submission_id', submissionId.current).single();
        if (lookupError) throw lookupError;
        ticket = existing as Ticket;
      } else if (insertError) throw insertError;
      if (!ticket) throw new Error('Ticket creation did not return a ticket.');
      return ticket;
    };

    const sendReport = async () => {
      const response = await fetch('https://formsubmit.co/ajax/trelqotechcontact@gmail.com', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify(report),
      });
      let result: { success?: boolean | string; message?: string; error?: string } = {};
      try { result = await response.json() as typeof result; } catch { /* Fall back to the HTTP status if no JSON is returned. */ }
      if (!response.ok || !(result.success === true || result.success === 'true')) {
        throw new Error(result.message || result.error || `Report could not be sent (HTTP ${response.status}).`);
      }
    };

    let ticket: Ticket;
    try { ticket = await saveTicket(); }
    catch (cause) {
      setError((cause as { message?: string })?.message ?? 'Support ticket could not be saved.');
      setBusy(false);
      return;
    }
    // The saved ticket is what reaches the admin; the email copy is best-effort.
    void sendReport().catch(cause => console.warn('Support email was not sent.', cause));

    submissionId.current = '';
    setCategory(categories[0]);
    setPriority('Normal');
    setSubject('');
    setDescription('');
    setPage('');
    setAttachment(null);
    if (attachmentInputRef.current) attachmentInputRef.current.value = '';
    setStatus(`Ticket #${ticket.ticket_number} was submitted to the admin.`);
    if (ticket) {
      await load();
      await openTicket(ticket);
    }
    setBusy(false);
  }

  async function decide(decision: 'accept' | 'reject') {
    if (!selected || !isAdmin) return;
    setBusy(true); setError(''); setStatus('');
    const value = decision === 'accept' ? 'in_progress' : 'closed';
    // The reply goes first: sending it changes the status, so the final status is set afterwards.
    const { error: replyError } = await db.rpc('send_support_message', { target_ticket: selected.id, body: decision === 'accept' ? 'Your request has been accepted.' : 'Your request has been rejected.', internal_note: false });
    const { error: updateError } = await db.from('support_tickets').update({ status: value, updated_at: new Date().toISOString(), resolved_at: null }).eq('id', selected.id).select('id').single();
    if (updateError) setError(updateError.message);
    else {
      const next = { ...selected, status: value };
      await load();
      await openTicket(next);
      if (replyError) setError(`Status saved, but the user was not messaged: ${replyError.message}`);
      else setStatus(decision === 'accept' ? 'Request accepted.' : 'Request rejected.');
    }
    setBusy(false);
  }

  async function removeTicket() {
    if (!selected || !isAdmin || !window.confirm(`Remove ticket #${selected.ticket_number} permanently?`)) return;
    setBusy(true); setError(''); setStatus('');
    const { data, error: deleteError } = await db.from('support_tickets').delete().eq('id', selected.id).select('id');
    if (deleteError || !data?.length) setError(deleteError?.message ?? 'Nothing was deleted. Check admin session and migration 081.');
    else {
      setSelected(null);
      setReplies([]);
      await load();
      setStatus('Ticket removed.');
    }
    setBusy(false);
  }

  async function sendReply(event: FormEvent) {
    event.preventDefault();
    if (!selected || !reply.trim()) return;
    setBusy(true); setError('');
    const { error: replyError } = await db.rpc('send_support_message', { target_ticket: selected.id, body: reply.trim(), internal_note: internal });
    if (replyError) setError(replyError.message);
    else { setReply(''); setInternal(false); await load(); await openTicket(selected); }
    setBusy(false);
  }

  async function updateStatus(value: string) {
    if (!selected || !isAdmin) return;
    const { error: updateError } = await db.from('support_tickets').update({ status: value, updated_at: new Date().toISOString(), resolved_at: value === 'resolved' ? new Date().toISOString() : null }).eq('id', selected.id);
    if (updateError) setError(updateError.message);
    else { setSelected({ ...selected, status: value }); await load(); }
  }

  return <section className="support-center">
    <header className="card"><p className="eyebrow">HELP & SUPPORT</p><h1>{isAdmin ? 'Qlipzagram Support Center' : 'Contact Qlipzagram support'}</h1><p className="muted">{isAdmin ? 'Review support tickets and continue conversations with users.' : 'Send a private request to the Qlipzagram support team and track its ticket here.'}</p></header>
    {!isAdmin && <AppForm className="card stack support-form" onSubmit={event => void submit(event)}>
      <h2>New support request</h2>
      <div className="form-grid two-col"><label className="field-label">Full name<FormInput value={name} readOnly required /></label><label className="field-label">Registered email<FormInput value={email} readOnly required type="email" /></label></div>
      <div className="form-grid two-col"><label className="field-label">Category<FormSelect value={category} onChange={event => setCategory(event.target.value)}>{categories.map(item => <option key={item}>{item}</option>)}</FormSelect></label><label className="field-label">Priority<FormSelect value={priority} onChange={event => setPriority(event.target.value)}>{priorities.map(item => <option key={item}>{item}</option>)}</FormSelect></label></div>
      <label className="field-label">Subject<FormInput required minLength={3} maxLength={200} value={subject} onChange={event => setSubject(event.target.value)} /></label>
      <label className="field-label">Detailed message<FormTextarea required minLength={10} maxLength={20000} rows={7} value={description} onChange={event => setDescription(event.target.value)} placeholder="Explain what happened and include any steps that help us investigate." /></label>
      <label className="field-label">Page where it happened<FormInput value={page} onChange={event => setPage(event.target.value)} placeholder="For example: Reels upload" /></label>
      <label className="field-label">Screenshot (optional, JPG/PNG/WebP, up to 10 MB)<FormInput ref={attachmentInputRef} type="file" accept="image/jpeg,image/png,image/webp" onChange={event => setAttachment(event.target.files?.[0] ?? null)} /></label>
      {error && <p className="status-message" role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      <button className="button self-start" disabled={busy}>{busy ? 'Sending...' : 'Send report'}</button>
    </AppForm>}
    {isAdmin && error && <p role="alert" className="status-message">{error}</p>}
    {isAdmin && status && <p role="status">{status}</p>}
    <div className="support-layout">
      <div className="card support-ticket-list"><h2>{isAdmin ? 'All support tickets' : 'Your tickets'}</h2>{!tickets.length && <p className="muted">No support tickets yet.</p>}{tickets.map(ticket => <button className={`support-ticket-link ${selected?.id === ticket.id ? 'support-ticket-active' : ''}`} key={ticket.id} onClick={() => void openTicket(ticket)}><strong>#{ticket.ticket_number} · {ticket.subject}</strong><small>{ticket.category} · {ticket.status.replace('_', ' ')} · {new Date(ticket.created_at).toLocaleDateString()}{isAdmin && ticket.email_delivery_status ? ` · email ${ticket.email_delivery_status}` : ''}</small></button>)}</div>
      {selected && <div className="card support-ticket-detail"><div className="support-ticket-title"><div><p className="eyebrow">TICKET #{selected.ticket_number}</p><h2>{selected.subject}</h2></div>{isAdmin && <FormSelect value={selected.status} onChange={event => void updateStatus(event.target.value)} aria-label="Ticket status">{statuses.map(item => <option key={item} value={item}>{item.replace('_', ' ')}</option>)}</FormSelect>}<span className="badge">{selected.status.replace('_', ' ')}</span></div><p className="muted small">{selected.category} · Submitted {new Date(selected.created_at).toLocaleString()}</p><p className="support-description">{selected.description}</p>
        {isAdmin && <AdminPerson key={selected.user_id} db={db} userId={selected.user_id} label="Sent by" onOpenProfile={onOpenProfile} />}
        {isAdmin && <div className="row"><button type="button" className="button button-small" disabled={busy} onClick={() => void decide('accept')}>Accept</button><button type="button" className="button button-outline button-small danger" disabled={busy || selected.status === 'closed'} onClick={() => void decide('reject')}>Reject</button><button type="button" className="text-button danger" disabled={busy} onClick={() => void removeTicket()}>Remove</button></div>}
        {selected.attachment_path && <button className="text-button" onClick={async () => { const { data, error: urlError } = await db.storage.from('support-attachments').createSignedUrl(selected.attachment_path!, 60); if (urlError) setError(urlError.message); else window.open(data.signedUrl, '_blank', 'noopener,noreferrer'); }}>Open attached screenshot</button>}
        {!isAdmin && selected.email_delivery_status !== 'sent' && <div className="status-message">Email delivery: {selected.email_delivery_status ?? 'pending'} <button type="button" className="text-button" disabled={busy} onClick={() => void sendEmail(selected.id)}>Retry</button></div>}
        <div className="support-conversation">{replies.filter(message => isAdmin || !message.is_internal).map(message => <article className={`support-message ${message.sender_id === userId ? 'support-message-own' : ''}`} key={message.id}><small>{message.is_internal ? 'Admin note' : message.sender_id === userId ? 'You' : 'Qlipzagram Support'} · {new Date(message.created_at).toLocaleString()}</small><p>{message.message}</p></article>)}</div>
        <AppForm className="stack" onSubmit={event => void sendReply(event)}><label className="field-label">{isAdmin ? 'Reply to user' : 'Add more information'}<FormTextarea rows={4} value={reply} onChange={event => setReply(event.target.value)} maxLength={20000} /></label>{isAdmin && <label className="checkbox-row"><FormInput type="checkbox" checked={internal} onChange={event => setInternal(event.target.checked)} />Internal admin note (hidden from user)</label>}<button className="button self-start" disabled={busy || !reply.trim()}>{busy ? 'Sending…' : internal ? 'Add internal note' : 'Send reply'}</button></AppForm>
      </div>}
    </div>
  </section>;
}
