'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { uploadCatalogMedia } from '../lib/catalog-media';
import './admin-platform.css';

const TYPES = [
  ['general', 'General Announcement'], ['important', 'Important Update'], ['feature', 'New Feature'],
  ['maintenance', 'Maintenance Alert'], ['promotion', 'Promotion'], ['community', 'Community Announcement'], ['custom', 'Custom'],
] as const;
const GROUPS = [
  ['verified', 'Verified accounts'], ['business', 'Approved businesses'], ['sellers', 'Marketplace sellers'],
  ['new', 'Joined in the last 7 days'], ['active', 'Signed in during the last 30 days'],
] as const;
const EMPTY = { title: '', message: '', type: 'general', image_url: '', action_label: '', action_url: '' };
const PAGE = 10;

type Person = { id: string; name: string; username: string };
type Row = {
  id: string; title: string; type: string; created_by_name: string; created_at: string; audience: string; audience_group: string;
  total_targeted: number; delivered: number; failed: number; read_count: number; status: string; push_sent: number; push_failed: number;
};
type Progress = { pending: number; delivered: number; failed: number; total: number };

export function AdminBroadcasts({ db, onNotify }: { db: SupabaseClient; onNotify: (msg: string) => void }) {
  const [form, setForm] = useState(EMPTY);
  const [audience, setAudience] = useState<'all' | 'selected' | 'group'>('all');
  const [group, setGroup] = useState('verified');
  const [selected, setSelected] = useState<Person[]>([]);
  const [search, setSearch] = useState('');
  const [found, setFound] = useState<Person[]>([]);
  const [confirm, setConfirm] = useState<{ audience: 'all' | 'selected' | 'group'; count: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [report, setReport] = useState('');
  const [rows, setRows] = useState<Row[]>([]);
  const [total, setTotal] = useState(0);
  const [query, setQuery] = useState({ search: '', type: '', status: '', archived: false, page: 0 });
  // Reused until a send finishes, so retrying or double clicking never creates a second broadcast.
  const requestId = useRef('');
  const sending = useRef(false);

  const load = useCallback(async () => {
    const { data, error } = await db.rpc('admin_list_broadcasts', {
      p_search: query.search, p_type: query.type, p_status: query.status, p_archived: query.archived, p_limit: PAGE, p_offset: query.page * PAGE,
    });
    if (error) { onNotify(`History could not be loaded: ${error.message}`); return; }
    setRows(data.rows); setTotal(data.total);
  }, [db, query]);
  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    if (audience !== 'selected' || search.trim().length < 2) { setFound([]); return; }
    const timer = window.setTimeout(() => {
      void db.rpc('admin_search_users', { search_text: search.trim(), page_limit: 10, page_offset: 0 })
        .then(({ data, error }) => { if (error) onNotify(error.message); else setFound(data ?? []); });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [db, audience, search]);

  function set(key: keyof typeof EMPTY, value: string) {
    requestId.current = '';
    setForm(current => ({ ...current, [key]: value }));
  }

  async function uploadImage(files: FileList | null) {
    if (!files?.length) return;
    setBusy(true);
    try {
      const { urls } = await uploadCatalogMedia(db, [files[0]], 'broadcasts');
      set('image_url', urls[0]);
    } catch (error) { onNotify(error instanceof Error ? error.message : 'Image upload failed.'); }
    setBusy(false);
  }

  async function ask(target: 'all' | 'selected' | 'group') {
    setReport('');
    if (!form.title.trim() || !form.message.trim()) { setReport('Enter a title and a message first.'); return; }
    if (form.action_url && !/^(https:\/\/|\/($|[^/]))/.test(form.action_url.trim())) { setReport('Destination must start with / or https://'); return; }
    if (target === 'selected' && !selected.length) { setReport('Select at least one user.'); return; }
    setBusy(true);
    const { data, error } = await db.rpc('admin_audience_count', { p_audience: target, p_group: group, p_ids: selected.map(p => p.id) });
    setBusy(false);
    if (error) setReport(error.message);
    else if (!data) setReport('No eligible users in this audience.');
    else { setAudience(target); setConfirm({ audience: target, count: data }); }
  }

  async function push(id: string) {
    let sent = 0, failed = 0;
    for (;;) {
      const { data, error } = await db.functions.invoke('dispatch-broadcast-push', { body: { broadcast_id: id } });
      if (error) return 'Browser push was not sent (check that dispatch-broadcast-push is deployed). In-app notifications are not affected.';
      sent += data.sent; failed += data.failed;
      if (!data.more) return `Browser push: ${sent} sent, ${failed} failed.`;
    }
  }

  async function deliver(id: string) {
    let state: Progress;
    do {
      const { data, error } = await db.rpc('admin_process_broadcast', { p_id: id, p_size: 500 });
      if (error) throw new Error(`Delivery stopped: ${error.message}. It can be resumed from the history.`);
      state = data as Progress;
      setProgress(state);
    } while (state.pending > 0);
    const summary = `${state.failed ? 'Finished with errors' : 'Delivered'}: ${state.delivered} of ${state.total}, ${state.failed} failed.`;
    setReport(summary);
    setReport(`${summary} ${await push(id)}`);
  }

  async function run(task: () => Promise<void>) {
    if (sending.current) return;
    sending.current = true; setBusy(true);
    try { await task(); }
    catch (error) { setReport(error instanceof Error ? error.message : 'Broadcast failed.'); }
    sending.current = false; setBusy(false);
    void load();
  }

  function send() {
    if (!confirm) return;
    const target = confirm.audience;
    setConfirm(null); setProgress(null); setReport('');
    void run(async () => {
      requestId.current ||= crypto.randomUUID();
      const { data, error } = await db.rpc('admin_create_broadcast', {
        p_request_id: requestId.current, p_title: form.title, p_message: form.message, p_type: form.type, p_image_url: form.image_url,
        p_action_label: form.action_label, p_action_url: form.action_url, p_audience: target, p_group: group, p_ids: selected.map(p => p.id),
      });
      if (error) throw new Error(error.message);
      await deliver(data as string);
      requestId.current = ''; setForm(EMPTY); setSelected([]);
    });
  }

  async function act(rpc: string, args: Record<string, unknown>) {
    const { error } = await db.rpc(rpc, args);
    if (error) onNotify(error.message); else void load();
  }

  const percent = progress?.total ? Math.round(((progress.delivered + progress.failed) / progress.total) * 100) : 0;
  const filter = (patch: Partial<typeof query>) => setQuery(current => ({ ...current, page: 0, ...patch }));

  return (
    <div className="stack">
      <div className="ap-grid">
        <div className="card stack">
          <h3>Custom Notifications</h3>
          <label className="field-label">Title<input maxLength={140} value={form.title} onChange={e => set('title', e.target.value)} placeholder="Welcome to Qlipzagram!" /></label>
          <label className="field-label">Message<textarea maxLength={500} rows={4} value={form.message} onChange={e => set('message', e.target.value)} /><small className="muted">{form.message.length}/500</small></label>
          <label className="field-label">Type<select value={form.type} onChange={e => set('type', e.target.value)}>{TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>
          <div className="ap-two">
            <label className="field-label">Image or icon URL (optional)<input value={form.image_url} onChange={e => set('image_url', e.target.value)} placeholder="https://" /></label>
            <label className="field-label">Or upload image<input type="file" accept="image/*" onChange={e => void uploadImage(e.target.files)} /></label>
            <label className="field-label">Button text (optional)<input maxLength={40} value={form.action_label} onChange={e => set('action_label', e.target.value)} placeholder="Explore" /></label>
            <label className="field-label">Destination (optional)<input value={form.action_url} onChange={e => set('action_url', e.target.value)} placeholder="/marketplace or https://…" /></label>
          </div>
          <label className="field-label">Target audience<select value={audience} onChange={e => { requestId.current = ''; setAudience(e.target.value as typeof audience); }}><option value="all">All registered users</option><option value="selected">Selected users</option><option value="group">User group</option></select></label>
          {audience === 'group' && <label className="field-label">Group<select value={group} onChange={e => { requestId.current = ''; setGroup(e.target.value); }}>{GROUPS.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select></label>}
          {audience === 'selected' && <div className="stack">
            <input value={search} onChange={e => setSearch(e.target.value)} placeholder="Search users by name or username" />
            <div className="ap-people">{found.filter(p => !selected.some(s => s.id === p.id)).map(p => <button type="button" key={p.id} className="button button-outline button-small" onClick={() => { requestId.current = ''; setSelected(list => [...list, p]); }}>+ @{p.username}</button>)}</div>
            <div className="ap-people">{selected.map(p => <button type="button" key={p.id} className="button button-small" onClick={() => { requestId.current = ''; setSelected(list => list.filter(s => s.id !== p.id)); }}>@{p.username} ✕</button>)}</div>
          </div>}
          <div className="ap-actions">
            <button type="button" className="button" disabled={busy} onClick={() => void ask('all')}>Send to All Users</button>
            {audience !== 'all' && <button type="button" className="button button-outline" disabled={busy} onClick={() => void ask(audience)}>Send now to this audience</button>}
          </div>
          {progress && <div><div className="ap-progress" role="progressbar" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${percent}%` }} /></div><small className="muted">{progress.delivered} delivered · {progress.failed} failed · {progress.pending} waiting</small></div>}
          {report && <p className="status-message" role="status">{report}</p>}
        </div>
        <div className="card stack">
          <h3>Live preview</h3>
          <div className="ap-preview">
            <small className="muted">{TYPES.find(t => t[0] === form.type)?.[1]} · now</small>
            {form.image_url && <img src={form.image_url} alt="" />}
            <strong>{form.title || 'Notification title'}</strong>
            <span>{form.message || 'Your message appears here.'}</span>
            {form.action_label && <button type="button" className="button button-small">{form.action_label}</button>}
          </div>
        </div>
      </div>

      <div className="card stack">
        <h3>Notification history</h3>
        <div className="ap-actions">
          <input value={query.search} onChange={e => filter({ search: e.target.value })} placeholder="Search title or message" />
          <select value={query.type} onChange={e => filter({ type: e.target.value })}><option value="">All types</option>{TYPES.map(([k, v]) => <option key={k} value={k}>{v}</option>)}</select>
          <select value={query.status} onChange={e => filter({ status: e.target.value })}><option value="">All statuses</option>{['queued', 'sending', 'completed', 'partial', 'failed'].map(s => <option key={s} value={s}>{s}</option>)}</select>
          <label className="ap-toggle"><input type="checkbox" checked={query.archived} onChange={e => filter({ archived: e.target.checked })} />Archived</label>
          <button type="button" className="button button-outline button-small" onClick={() => void load()}>Refresh</button>
        </div>
        <div className="table-wrap">
          <table className="data-table">
            <thead><tr><th>Title / type</th><th>Created by</th><th>Audience</th><th>Targeted</th><th>Delivered</th><th>Failed</th><th>Read</th><th>Push ok / failed</th><th>Status</th><th>Actions</th></tr></thead>
            <tbody>
              {rows.map(r => <tr key={r.id}>
                <td><strong>{r.title}</strong><div className="muted tiny">{TYPES.find(t => t[0] === r.type)?.[1]}</div></td>
                <td>{r.created_by_name}<div className="muted tiny">{new Date(r.created_at).toLocaleString()}</div></td>
                <td>{r.audience === 'group' ? GROUPS.find(g => g[0] === r.audience_group)?.[1] : r.audience}</td>
                <td>{r.total_targeted}</td><td>{r.delivered}</td><td>{r.failed}</td><td>{r.read_count}</td>
                <td>{r.push_sent} / {r.push_failed}</td>
                <td><span className={`status-badge ${r.status}`}>{r.status}</span></td>
                <td>
                  {(r.status === 'queued' || r.status === 'sending') && <button type="button" className="text-button" disabled={busy} onClick={() => void run(() => deliver(r.id))}>Resume</button>}
                  {r.failed > 0 && <button type="button" className="text-button" disabled={busy} onClick={() => void run(async () => { const { error } = await db.rpc('admin_retry_broadcast', { p_id: r.id }); if (error) throw new Error(error.message); await deliver(r.id); })}>Retry failed</button>}
                  <button type="button" className="text-button" onClick={() => void act('admin_archive_broadcast', { p_id: r.id, p_archive: !query.archived })}>{query.archived ? 'Unarchive' : 'Archive'}</button>
                  <button type="button" className="text-button danger" onClick={() => { if (window.confirm('Delete this announcement? It is also removed from every user’s notifications.')) void act('admin_delete_broadcast', { p_id: r.id }); }}>Delete</button>
                </td>
              </tr>)}
              {!rows.length && <tr><td colSpan={10} className="muted">No notifications yet.</td></tr>}
            </tbody>
          </table>
        </div>
        <div className="ap-actions">
          <button type="button" className="button button-outline button-small" disabled={query.page === 0} onClick={() => filter({ page: query.page - 1 })}>Previous</button>
          <span className="muted small">Page {query.page + 1} of {Math.max(1, Math.ceil(total / PAGE))} · {total} total</span>
          <button type="button" className="button button-outline button-small" disabled={(query.page + 1) * PAGE >= total} onClick={() => filter({ page: query.page + 1 })}>Next</button>
        </div>
      </div>

      {confirm && <div className="modal-backdrop" role="presentation" onClick={() => setConfirm(null)}>
        <section className="modal card" role="dialog" aria-modal="true" aria-label="Confirm broadcast" onClick={e => e.stopPropagation()}>
          <h2>Ready to send?</h2>
          <p>“{form.title}” will be sent to <strong>{confirm.count}</strong> registered user{confirm.count === 1 ? '' : 's'}.</p>
          <div className="ap-actions">
            <button type="button" className="button" onClick={send}>Confirm and send</button>
            <button type="button" className="button button-outline" onClick={() => setConfirm(null)}>Cancel</button>
          </div>
        </section>
      </div>}
    </div>
  );
}
