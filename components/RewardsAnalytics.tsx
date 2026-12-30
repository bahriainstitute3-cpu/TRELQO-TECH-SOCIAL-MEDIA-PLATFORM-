'use client';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useCallback, useEffect, useState } from 'react';

type Day = { day: string; earned: number; spent: number };
type Item = { name: string; sold: number; coins: number };
type User = { id: string; email: string; name: string; status: string; balance: number };
type Data = { accounts: number; circulation: number; purchases: number; days: Day[]; items: Item[]; users: User[] };
const card = { border: '1px solid #8884', borderRadius: 14, padding: 16 };

export function RewardsAnalytics({ db }: { db: SupabaseClient }) {
  const [data, setData] = useState<Data | null>(null);
  const [search, setSearch] = useState('');
  const [shown, setShown] = useState(5);
  const [error, setError] = useState('');
  const load = useCallback(async () => {
    const { data: result, error: failed } = await db.rpc('admin_rewards_analytics', { search_text: search.trim() });
    setError(failed?.message ?? '');
    if (!failed) setData(result as Data);
  }, [db, search]);
  useEffect(() => { const t = window.setTimeout(() => void load(), 300); return () => window.clearTimeout(t); }, [load]);

  const [amounts, setAmounts] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  async function adjust(user: User, sign: 1 | -1) {
    const amount = Number(amounts[user.id]);
    if (!Number.isInteger(amount) || amount <= 0) { setNote('Enter a whole number greater than 0.'); return; }
    if (!window.confirm((sign > 0 ? 'Add ' : 'Remove ') + amount + ' coins: ' + user.email + '?')) return;
    setBusy(true);
    setNote('Saving…');
    const { error: failed } = await db.rpc('admin_adjust_reward_wallet', { target_user: user.id, delta: sign * amount, adjustment_reason: 'Admin adjustment' });
    if (failed) setNote('Failed: ' + failed.message);
    else { setNote('Done: ' + (sign > 0 ? '+' : '-') + amount + ' coins, ' + user.email); setAmounts(current => ({ ...current, [user.id]: '' })); await load(); }
    setBusy(false);
  }

  if (!data) return <p role="status">{error || 'Loading analytics…'}</p>;
  const peak = Math.max(1, ...data.days.flatMap(d => [d.earned, d.spent]));
  const best = Math.max(1, ...data.items.map(i => i.sold));
  return <div style={{ display: 'grid', gap: 16 }}>
    {error && <p role="alert">{error}</p>}
    <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))' }}>
      {([['Accounts', data.accounts], ['Coins in circulation', data.circulation], ['Store purchases', data.purchases]] as const).map(([label, value]) =>
        <div key={label} style={card}><small>{label}</small><h2>{Number(value).toLocaleString()}</h2></div>)}
    </div>
    <div style={card}><h3>Coins: last 14 days</h3><p className="muted small">Green = earned, pink = spent</p>
      <div style={{ display: 'flex', gap: 4, height: 160, alignItems: 'stretch' }}>
        {data.days.map(d => <div key={d.day} title={d.day + ': earned ' + d.earned + ', spent ' + d.spent} style={{ flex: 1, display: 'flex', flexDirection: 'column' }}>
          <div style={{ flex: 1, display: 'flex', alignItems: 'flex-end', gap: 1 }}>
            <i style={{ flex: 1, height: (d.earned / peak) * 100 + '%', background: '#22c55e' }} />
            <i style={{ flex: 1, height: (d.spent / peak) * 100 + '%', background: '#fe2c55' }} />
          </div><small style={{ fontSize: 10, textAlign: 'center' }}>{d.day.slice(8)}</small>
        </div>)}
      </div>
    </div>
    <div style={card}><h3>Top selling rewards</h3>
      {data.items.length ? data.items.map(i => <div key={i.name} style={{ marginBottom: 10 }}>
        <span>{i.name}: {i.sold} sold, {i.coins} coins</span>
        <div style={{ height: 8, width: (i.sold / best) * 100 + '%', background: '#e6c45d', borderRadius: 4 }} />
      </div>) : <p className="muted">No purchases yet.</p>}
    </div>
    <div className="table-wrap" style={card}><h3>All accounts</h3>
      {note && <p role="status" style={{ fontWeight: 700 }}>{note}</p>}
      <input className="app-form-control" placeholder="Search email or name" value={search} onChange={e => setSearch(e.target.value)} />
      <table className="data-table"><thead><tr><th>Email</th><th>Name</th><th>Status</th><th>Coins</th><th>Add / remove</th></tr></thead>
        <tbody>{data.users.slice(0, shown).map(u => <tr key={u.id}><td>{u.email}</td><td>{u.name}</td><td>{u.status}</td><td>{u.balance}</td><td style={{ whiteSpace: 'nowrap' }}>
          <input type="number" min="1" step="1" aria-label={'Coins for ' + u.email} placeholder="Amount" value={amounts[u.id] ?? ''} onChange={e => setAmounts(current => ({ ...current, [u.id]: e.target.value }))} style={{ width: 90 }} />{' '}
          <button type="button" className="button button-small" disabled={busy || u.status === 'missing'} onClick={() => void adjust(u, 1)}>Add</button>{' '}
          <button type="button" className="button button-outline button-small" disabled={busy || u.status === 'missing'} onClick={() => void adjust(u, -1)}>Remove</button>
        </td></tr>)}</tbody></table>
      {data.users.length > shown && <button type="button" className="button button-outline button-small" onClick={() => setShown(n => n + 5)}>More</button>}
      <button type="button" className="button button-outline button-small" onClick={() => void load()}>Refresh</button>
    </div>
  </div>;
}
