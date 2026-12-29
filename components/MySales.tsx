'use client';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

const NEXT: Record<string, string[]> = { pending: ['confirmed', 'cancelled'], confirmed: ['processing', 'cancelled'], processing: ['shipped'], shipped: ['delivered'] };

export function MySales({ db, onNotify, onClose }: { db: SupabaseClient; onNotify: (m: string) => void; onClose: () => void }) {
  const [rows, setRows] = useState<Record<string, any>[]>([]);
  const load = useCallback(async () => {
    const { data, error } = await db.rpc('my_sales');
    if (error) onNotify(error.message);
    setRows(data ?? []);
  }, [db, onNotify]);
  useEffect(() => { void load(); }, [load]);

  async function change(id: string, next: string) {
    const { error } = await db.rpc('seller_update_order', { target: id, next });
    onNotify(error?.message ?? 'Order updated.');
    await load();
  }

  return <div className="modal-backdrop" role="presentation" onClick={onClose}>
    <section className="modal card detail-modal stack" role="dialog" aria-modal="true" aria-label="My sales" onClick={e => e.stopPropagation()}>
      <div className="row"><h2 className="grow">Orders for my products ({rows.length})</h2><button type="button" className="icon-button" aria-label="Close" onClick={onClose}>×</button></div>
      {!rows.length && <p className="muted">No orders yet.</p>}
      {rows.map(r => <article className="card stack" key={r.id}>
        <strong>{r.order_number} · Rs {Number(r.amount).toLocaleString()} · {r.status}</strong>
        <span>{r.items}</span>
        <span className="muted small">{r.customer} · {r.phone}<br />{r.address}</span>
        {r.sole && <div className="row">{(NEXT[r.status] ?? []).map(s => <button type="button" className="button button-small" key={s} onClick={() => void change(r.id, s)}>{s}</button>)}</div>}
      </article>)}
    </section>
  </div>;
}
