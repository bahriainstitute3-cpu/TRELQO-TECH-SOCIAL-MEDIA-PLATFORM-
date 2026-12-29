'use client';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

export function ListingReviewAdmin({ db, onNotify }: { db: SupabaseClient; onNotify: (m: string) => void }) {
  const [rows, setRows] = useState<any[]>([]);
  const load = useCallback(async () => {
    const { data, error } = await db.rpc('pending_listings');
    if (error) onNotify(error.message);
    setRows(data ?? []);
  }, [db, onNotify]);
  useEffect(() => { void load(); }, [load]);
  async function decide(row: any, decision: string) {
    const reason = decision === 'rejected' ? window.prompt('Reason shown to the owner') : '';
    if (reason === null) return;
    const { error } = await db.rpc('review_listing', { kind: row.kind, item: row.id, decision, reason });
    onNotify(error?.message ?? `Listing ${decision}.`);
    await load();
  }
  return <section>
    <h3>Pending listings ({rows.length})</h3>
    <button type="button" className="button button-outline button-small" onClick={() => void load()}>Refresh</button>
    {!rows.length && <p>Nothing is waiting for approval.</p>}
    {rows.map(r => <details key={r.id}>
      <summary>{r.title} ({r.kind === 'services_catalog' ? 'service' : r.kind.slice(0, -1)}{r.owner_name ? `, ${r.owner_name}` : ''})</summary>
      {(r.details.images ?? []).map((src: string) => <img key={src} src={src} alt="" width={96} />)}
      {Object.entries(r.details).filter(([k, v]) => !['id', 'owner', 'images', 'review_status'].includes(k) && v !== null && v !== '').map(([k, v]) => <p key={k}>{k.replaceAll('_', ' ')}: {typeof v === 'object' ? JSON.stringify(v) : String(v)}</p>)}
      <button type="button" className="button button-small" onClick={() => decide(r, 'approved')}>Approve</button>
      <button type="button" className="button button-outline button-small" onClick={() => decide(r, 'rejected')}>Reject</button>
    </details>)}
  </section>;
}
