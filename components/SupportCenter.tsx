'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Ticket = { id: string; ticket_number: number; user_id: string; category: string; subject: string; description: string; status: string; priority: string; created_at: string; attachment_path: string | null; email_delivery_status?: 'pending' | 'sent' | 'failed' };
type Reply = { id: string; ticket_id: string; sender_id: string; message: string; is_internal: boolean; created_at: string };
const categories = ['Account problems', 'Login problems', 'Profile problems', 'Posts and Reels', 'Messaging', 'Verification', 'Privacy and security', 'Reporting', 'Other'];
const statuses = ['new', 'in_progress', 'waiting_user', 'resolved', 'closed'];

export function SupportCenter({ db, userId, isAdmin }: { db: SupabaseClient; userId: string; isAdmin: boolean }) {
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [selected, setSelected] = useState<Ticket | null>(null);
  const [replies, setReplies] = useState<Reply[]>([]);
  const [category, setCategory] = useState(categories[0]);
  const [subject, setSubject] = useState('');
  const [description, setDescription] = useState('');
  const [page, setPage] = useState('');
  const [attachment, setAttachment] = useState<File | null>(null);
  const [reply, setReply] = useState('');
  const [internal, setInternal] = useState(false);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [retryTicketId, setRetryTicketId] = useState('');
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
      setRetryTicketId(ticketId);
      setError(data?.error ?? emailError?.message ?? 'Ticket saved, but support email delivery was not confirmed. You can retry.');
      await load();
    } else {
      setRetryTicketId('');
      submissionId.current = '';
      setStatus(`Ticket #${data.ticketNumber} was submitted and delivered to TRELQO support.`);
      await load();
    }
    setBusy(false);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError('');
    setStatus('');
    let path: string | null = null;
    try {
      if (!submissionId.current) submissionId.current = crypto.randomUUID();
      if (attachment) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(attachment.type) || attachment.size > 10 * 1024 * 1024) throw new Error('Choose a JPG, PNG or WebP image under 10 MB.');
        path = `${userId}/${crypto.randomUUID()}-${attachment.name.replace(/[^a-zA-Z0-9._-]/g, '_')}`;
        const { error: uploadError } = await db.storage.from('support-attachments').upload(path, attachment, { contentType: attachment.type, upsert: false });
        if (uploadError) throw uploadError;
      }
      const values = { user_id: userId, category, subject: subject.trim(), description: description.trim(), relevant_page: page.trim() || null, attachment_path: path, client_submission_id: submissionId.current };
      const { data, error: insertError } = await db.from('support_tickets').insert(values).select('*').single();
      let ticket = data as Ticket | null;
      if (insertError?.code === '23505') {
        const { data: existing, error: lookupError } = await db.from('support_tickets').select('*').eq('user_id', userId).eq('client_submission_id', submissionId.current).single();
        if (lookupError) throw lookupError;
        ticket = existing as Ticket;
      } else if (insertError) throw insertError;
      if (!ticket) throw new Error('Ticket creation did not return a ticket.');
      setSubject(''); setDescription(''); setPage(''); setAttachment(null);
      await load();
      await openTicket(ticket);
      await sendEmail(ticket.id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Could not submit your support request.');
    } finally {
      setBusy(false);
    }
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
    <header className="card"><p className="eyebrow">HELP & SUPPORT</p><h1>{isAdmin ? 'TRELQO Support Center' : 'Contact TRELQO support'}</h1><p className="muted">{isAdmin ? 'Review support tickets and continue conversations with users.' : 'Send a private request to the TRELQO support team and track its ticket here.'}</p></header>
    {!isAdmin && <form className="card stack support-form" onSubmit={event => void submit(event)}>
      <h2>New support request</h2>
      <div className="form-grid two-col"><label className="field-label">Full name<input value={name} readOnly /></label><label className="field-label">Registered email<input value={email} readOnly type="email" /></label></div>
      <label className="field-label">Category<select value={category} onChange={event => setCategory(event.target.value)}>{categories.map(item => <option key={item}>{item}</option>)}</select></label>
      <label className="field-label">Subject<input required minLength={3} maxLength={200} value={subject} onChange={event => setSubject(event.target.value)} /></label>
      <label className="field-label">Detailed message<textarea required minLength={10} maxLength={20000} rows={7} value={description} onChange={event => setDescription(event.target.value)} placeholder="Explain what happened and include any steps that help us investigate." /></label>
      <label className="field-label">Related page or feature (optional)<input value={page} onChange={event => setPage(event.target.value)} placeholder="For example: Reels upload" /></label>
      <label className="field-label">Screenshot (optional, JPG/PNG/WebP, up to 10 MB)<input type="file" accept="image/jpeg,image/png,image/webp" onChange={event => setAttachment(event.target.files?.[0] ?? null)} /></label>
      {error && <p className="status-message" role="alert">{error}</p>}
      {status && <p role="status">{status}</p>}
      <button className="button self-start" disabled={busy}>{busy ? 'Submitting…' : 'Submit support request'}</button>
      {retryTicketId && <button type="button" className="button button-outline self-start" disabled={busy} onClick={() => void sendEmail(retryTicketId)}>Retry email delivery for saved ticket</button>}
    </form>}
    {isAdmin && error && <p role="alert" className="status-message">{error}</p>}
    <div className="support-layout">
      <div className="card support-ticket-list"><h2>{isAdmin ? 'All support tickets' : 'Your tickets'}</h2>{!tickets.length && <p className="muted">No support tickets yet.</p>}{tickets.map(ticket => <button className={`support-ticket-link ${selected?.id === ticket.id ? 'support-ticket-active' : ''}`} key={ticket.id} onClick={() => void openTicket(ticket)}><strong>#{ticket.ticket_number} · {ticket.subject}</strong><small>{ticket.category} · {ticket.status.replace('_', ' ')} · {new Date(ticket.created_at).toLocaleDateString()}{isAdmin && ticket.email_delivery_status ? ` · email ${ticket.email_delivery_status}` : ''}</small></button>)}</div>
      {selected && <div className="card support-ticket-detail"><div className="support-ticket-title"><div><p className="eyebrow">TICKET #{selected.ticket_number}</p><h2>{selected.subject}</h2></div>{isAdmin && <select value={selected.status} onChange={event => void updateStatus(event.target.value)} aria-label="Ticket status">{statuses.map(item => <option key={item} value={item}>{item.replace('_', ' ')}</option>)}</select>}<span className="badge">{selected.status.replace('_', ' ')}</span></div><p className="muted small">{selected.category} · Submitted {new Date(selected.created_at).toLocaleString()}</p><p className="support-description">{selected.description}</p>
        {selected.attachment_path && <button className="text-button" onClick={async () => { const { data, error: urlError } = await db.storage.from('support-attachments').createSignedUrl(selected.attachment_path!, 60); if (urlError) setError(urlError.message); else window.open(data.signedUrl, '_blank', 'noopener,noreferrer'); }}>Open attached screenshot</button>}
        {!isAdmin && selected.email_delivery_status !== 'sent' && <div className="status-message">Email delivery: {selected.email_delivery_status ?? 'pending'} <button type="button" className="text-button" disabled={busy} onClick={() => void sendEmail(selected.id)}>Retry</button></div>}
        <div className="support-conversation">{replies.filter(message => isAdmin || !message.is_internal).map(message => <article className={`support-message ${message.sender_id === userId ? 'support-message-own' : ''}`} key={message.id}><small>{message.is_internal ? 'Admin note' : message.sender_id === userId ? 'You' : 'TRELQO Support'} · {new Date(message.created_at).toLocaleString()}</small><p>{message.message}</p></article>)}</div>
        <form className="stack" onSubmit={event => void sendReply(event)}><label className="field-label">{isAdmin ? 'Reply to user' : 'Add more information'}<textarea rows={4} value={reply} onChange={event => setReply(event.target.value)} maxLength={20000} /></label>{isAdmin && <label className="checkbox-row"><input type="checkbox" checked={internal} onChange={event => setInternal(event.target.checked)} />Internal admin note (hidden from user)</label>}<button className="button self-start" disabled={busy || !reply.trim()}>{busy ? 'Sending…' : internal ? 'Add internal note' : 'Send reply'}</button></form>
      </div>}
    </div>
  </section>;
}
