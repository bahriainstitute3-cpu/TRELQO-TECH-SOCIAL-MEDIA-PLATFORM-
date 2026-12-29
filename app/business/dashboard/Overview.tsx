'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

export function Overview({ db, uid, open }: { db: SupabaseClient; uid: string; open: (tab: string) => void }) {
  const [counts, setCounts] = useState<Record<string, string>>({});
  useEffect(() => {
    for (const table of ['products', 'services_catalog', 'jobs']) {
      const q = () => db.from(table).select('id', { count: 'exact', head: true }).eq('owner', uid);
      void Promise.all([q(), q().eq('review_status', 'approved'), q().eq('review_status', 'pending')]).then(([all, live, wait]) =>
        setCounts(c => ({ ...c, [table]: all.error || live.error || wait.error ? 'Could not load' : `${all.count} total, ${live.count} approved, ${wait.count} pending` })));
    }
  }, [db, uid]);
  return <section>
    <h2>Dashboard</h2>
    <div className="stats">{[['products', 'Products'], ['services_catalog', 'Services'], ['jobs', 'Jobs']].map(([table, label]) => <div className="stat" key={table}>
      {label}<strong>{counts[table] && !counts[table].startsWith('Could') ? counts[table].split(' ')[0] : '–'}</strong><p>{counts[table] ?? 'Loading…'}</p><button onClick={() => open(table)}>Open {label.toLowerCase()}</button>
    </div>)}</div>
  </section>;
}
