'use client';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Kind = 'orders' | 'bookings' | 'applicants';
type Row = Record<string, any>;
const nextOrder: Record<string, string[]> = { pending: ['confirmed', 'cancelled'], confirmed: ['processing', 'cancelled'], processing: ['shipped'], shipped: ['delivered'] };

export function Requests({ db, kind, uid, notify }: { db: SupabaseClient; kind: Kind; uid: string; notify: (m: string) => void }) {
  const [rows, setRows] = useState<Row[]>([]);
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(0);

  const load = useCallback(async () => {
    const res = kind === 'orders' ? await db.rpc('my_sales')
      : kind === 'applicants' ? await db.rpc('my_job_applicants')
      : await db.from('service_bookings').select('*, services_catalog!inner(title, owner)').eq('services_catalog.owner', uid).order('created_at', { ascending: false }).limit(500);
    if (res.error) return notify(res.error.message);
    setRows(res.data ?? []);
  }, [db, kind, uid, notify]);
  useEffect(() => { void load(); }, [load]);

  async function change(id: string, next: string) {
    if (['cancelled', 'rejected'].includes(next) && !window.confirm(`Mark as ${next}?`)) return;
    let extra: Row = {};
    if (next === 'rescheduled') {
      const date = window.prompt('New date');
      const time = date && window.prompt('New time');
      if (!time) return;
      extra = { suggested_date: date, suggested_time: time };
    }
    const res = kind === 'orders' ? await db.rpc('seller_update_order', { target: id, next })
      : kind === 'applicants' ? await db.rpc('set_applicant_status', { target: id, next })
      : await db.rpc('provider_update_service_booking', { target_booking: id, next_status: next, ...extra });
    notify(res.error?.message ?? 'Status updated.');
    await load();
  }
  const choices = (r: Row) => kind === 'orders' ? (r.sole ? nextOrder[r.status] ?? [] : [])
    : kind === 'applicants' ? ['under_review', 'shortlisted', 'interview', 'accepted', 'rejected'].filter(s => s !== r.status)
    : ['pending', 'rescheduled'].includes(r.status) ? ['accepted', 'rejected', 'rescheduled', ...(r.status === 'rescheduled' ? ['completed'] : [])]
    : r.status === 'accepted' ? ['completed'] : [];
  const text = (r: Row) => kind === 'orders' ? [r.order_number, r.items, `Total ${r.amount}`, r.customer, r.phone, r.address]
    : kind === 'applicants' ? [r.full_name, r.job_title, r.email, r.phone]
    : [r.services_catalog?.title, r.customer_name, r.customer_phone, r.customer_city, `${r.booking_date} ${r.booking_time}`, r.notes];

  const found = rows.filter(r => text(r).join(' ').toLowerCase().includes(search.toLowerCase()));
  const last = Math.max(0, Math.ceil(found.length / 10) - 1);
  const at = Math.min(page, last);
  return <section>
    <h2>{kind === 'orders' ? 'Orders' : kind === 'bookings' ? 'Service bookings' : 'Job applications'} ({found.length})</h2>
    <input aria-label="Search" placeholder="Search" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} />
    {!found.length && <p>Nothing here yet.</p>}
    {found.slice(at * 10, at * 10 + 10).map(r => <div className="item" key={r.id}>
      <span>{text(r).filter(Boolean).map((t, i) => <span key={i}>{t}<br /></span>)}<small>{r.status}{kind === 'orders' && !r.sole && ' (shared with another seller, admin manages it)'}</small></span>
      <span className="row">{choices(r).map(s => <button key={s} onClick={() => change(r.id, s)}>{s.replace('_', ' ')}</button>)}</span>
    </div>)}
    <div className="row"><button disabled={!at} onClick={() => setPage(at - 1)}>Previous</button><span>Page {at + 1} of {last + 1}</span><button disabled={at >= last} onClick={() => setPage(at + 1)}>Next</button></div>
  </section>;
}
