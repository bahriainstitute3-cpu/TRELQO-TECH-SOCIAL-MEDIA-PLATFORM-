'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { PlatformSetting } from '../lib/limits';
import './admin-platform.css';

const SECTIONS = [['account', 'Account Limits'], ['content', 'Content Limits'], ['marketplace', 'Marketplace Limits'], ['security', 'Security Settings']] as const;
type Audit = { id: number; key: string; old_value: number; old_enabled: boolean; new_value: number; new_enabled: boolean; created_at: string; profiles: { name: string } | null };
type Report = { events: { kind: string; identifier: string; created_at: string }[]; flagged: { id: string; username: string; reasons: string[] }[] };

export function AdminPlatformSettings({ db, onNotify, onOpenProfile }: { db: SupabaseClient; onNotify: (msg: string) => void; onOpenProfile: (id: string) => void }) {
  const [saved, setSaved] = useState<PlatformSetting[]>([]);
  const [draft, setDraft] = useState<Record<string, { value: string; enabled: boolean }>>({});
  const [audit, setAudit] = useState<Audit[]>([]);
  const [report, setReport] = useState<Report | null>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState('');

  const load = useCallback(async () => {
    const [settings, history, security] = await Promise.all([
      db.from('platform_settings').select('*').order('sort'),
      db.from('platform_setting_audit').select('*, profiles(name)').order('created_at', { ascending: false }).limit(50),
      db.rpc('admin_security_report'),
    ]);
    if (settings.error) { setNotice(`Settings could not be loaded: ${settings.error.message}`); return; }
    const list = settings.data as PlatformSetting[];
    setSaved(list);
    setDraft(Object.fromEntries(list.map(s => [s.key, { value: String(s.value), enabled: s.enabled }])));
    if (history.error) onNotify(history.error.message); else setAudit(history.data as Audit[]);
    if (!security.error) setReport(security.data as Report);
  }, [db]);
  useEffect(() => { void load(); }, [load]);

  const changes = saved.filter(s => draft[s.key] && (draft[s.key].value !== String(s.value) || draft[s.key].enabled !== s.enabled));

  async function save() {
    const bad = changes.find(s => !s.toggle_only && (!/^\d+$/.test(draft[s.key].value) || Number(draft[s.key].value) < s.min_value || Number(draft[s.key].value) > s.max_value));
    if (bad) { setNotice(`${bad.label} must be a whole number from ${bad.min_value} to ${bad.max_value}.`); return; }
    setBusy(true);
    const { data, error } = await db.rpc('admin_save_platform_settings', {
      p_changes: Object.fromEntries(changes.map(s => [s.key, { value: Number(draft[s.key].value), enabled: draft[s.key].enabled }])),
    });
    setBusy(false);
    setNotice(error ? error.message : `${data} setting(s) saved and active now.`);
    if (!error) void load();
  }

  async function reset() {
    if (!window.confirm('Reset every setting to its default value?')) return;
    setBusy(true);
    const { error } = await db.rpc('admin_reset_platform_settings');
    setBusy(false);
    setNotice(error ? error.message : 'Defaults restored.');
    if (!error) void load();
  }

  const label = (key: string) => saved.find(s => s.key === key)?.label ?? key;
  const show = (value: number, enabled: boolean) => enabled ? String(value) : `${value} (off)`;

  return (
    <div className="stack">
      <div className="card ap-actions">
        <div className="grow"><h3>Platform Settings → Limits &amp; Security</h3><p className="muted small">{changes.length} unsaved change(s). A limit that is switched off is not enforced.</p></div>
        <button type="button" className="button" disabled={busy || !changes.length} onClick={() => void save()}>Save Changes</button>
        <button type="button" className="button button-outline" disabled={busy || !saved.length} onClick={() => void reset()}>Reset to Default</button>
      </div>
      {notice && <p className="status-message" role="status">{notice}</p>}
      {SECTIONS.map(([section, title]) => <div className="card" key={section}>
        <h3>{title}</h3>
        {saved.filter(s => s.section === section).map(s => <div className="ap-setting" key={s.key}>
          <div><strong>{s.label}</strong><small>{s.toggle_only ? '' : `${s.unit} · default ${s.default_value}`}</small></div>
          {s.toggle_only ? <span /> : <input type="number" aria-label={s.label} min={s.min_value} max={s.max_value} value={draft[s.key]?.value ?? ''} onChange={e => setDraft(d => ({ ...d, [s.key]: { ...d[s.key], value: e.target.value } }))} />}
          <label className="ap-toggle"><input type="checkbox" checked={draft[s.key]?.enabled ?? false} onChange={e => setDraft(d => ({ ...d, [s.key]: { ...d[s.key], enabled: e.target.checked } }))} />Enabled</label>
        </div>)}
      </div>)}
      <div className="card stack">
        <h3>Accounts to review</h3>
        {report?.flagged.length ? report.flagged.map(f => <div className="ap-actions" key={f.id}><button type="button" className="text-button" onClick={() => onOpenProfile(f.id)}>@{f.username}</button><span className="muted small">{f.reasons.join(', ')}</span></div>) : <p className="muted small">No accounts are flagged.</p>}
        <h3>Recent security events</h3>
        {report?.events.length ? report.events.map((e, i) => <div className="muted small" key={i}>{new Date(e.created_at).toLocaleString()} · {e.kind.replace('_', ' ')} · {e.identifier}</div>) : <p className="muted small">No events.</p>}
      </div>
      <div className="card table-wrap">
        <h3>Change history</h3>
        <table className="data-table">
          <thead><tr><th>When</th><th>Admin</th><th>Setting</th><th>Old</th><th>New</th></tr></thead>
          <tbody>
            {audit.map(a => <tr key={a.id}><td>{new Date(a.created_at).toLocaleString()}</td><td>{a.profiles?.name ?? 'Admin'}</td><td>{label(a.key)}</td><td>{show(a.old_value, a.old_enabled)}</td><td>{show(a.new_value, a.new_enabled)}</td></tr>)}
            {!audit.length && <tr><td colSpan={5} className="muted">No changes yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
