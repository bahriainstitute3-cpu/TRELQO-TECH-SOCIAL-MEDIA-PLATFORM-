'use client';
import type { SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useState } from 'react';

type Data = { unlocked: boolean; requirements: [string, number, number][] };
const KEY = 'trelqo-ref';
if (typeof window !== 'undefined') {
  const code = new URLSearchParams(window.location.search).get('ref');
  if (code) try { localStorage.setItem(KEY, code); } catch {}
}

export function claimReferral(db: SupabaseClient | null, userId?: string) {
  if (!db || !userId) return;
  let code: string | null = null;
  try { code = localStorage.getItem(KEY); } catch {}
  if (!code) return;
  void db.rpc('apply_reward_referral', { code }).then(({ error }) => {
    if (!error || /already|invalid|own|new accounts/i.test(error.message)) try { localStorage.removeItem(KEY); } catch {}
  });
}

export function CreatorEarnings({ db, onEditProfile }: { db: SupabaseClient; onEditProfile: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [message, setMessage] = useState('');
  useEffect(() => {
    void db.rpc('get_my_monetization').then(({ data: result, error }) => {
      if (error) setMessage(error.message); else setData(result as Data);
    });
  }, [db]);

  async function shareInvite() {
    const { data: code, error } = await db.rpc('ensure_my_referral_code');
    if (error || !code) { setMessage(error?.message ?? 'Referral code unavailable.'); return; }
    const url = window.location.origin + '/?ref=' + encodeURIComponent(String(code));
    try {
      if (navigator.share) await navigator.share({ title: 'Join Qlipzagram', url });
      else { await navigator.clipboard.writeText(url); setMessage('Invite link copied: ' + url); }
    } catch { setMessage('Invite link: ' + url); }
  }

  if (!data) return <p role="status">{message || 'Loading progress…'}</p>;
  return <section style={{ display: 'grid', gap: 10, padding: 16 }}>
    <h2>Creator Monetization: {data.unlocked ? 'Unlocked' : 'Locked'}</h2>
    {data.requirements.map(([label, now, target], index) => {
      const action = index === 0 ? onEditProfile : index === 1 ? () => void shareInvite() : undefined;
      return <button type="button" key={label} disabled={!action} onClick={action}
        style={{ display: 'grid', gap: 6, width: '100%', textAlign: 'left', padding: 14, borderRadius: 12, border: '1px solid #8884', background: 'transparent', color: 'inherit', cursor: action ? 'pointer' : 'default' }}>
        <span>{label}: {now}/{target} {now >= target ? '✓' : ''}{action ? ' ›' : ''}</span>
        <progress value={Math.min(now, target)} max={target || 1} style={{ width: '100%' }} />
      </button>;
    })}
    <button type="button" onClick={() => setMessage('Ads are not set up yet. No ad view has been counted.')}
      style={{ width: '100%', textAlign: 'left', padding: 14, borderRadius: 12, border: '1px solid #8884', background: 'transparent', color: 'inherit', cursor: 'pointer' }}>
      Watch 20 ads: coming soon ›
    </button>
    {message && <p role="status">{message}</p>}
  </section>;
}
