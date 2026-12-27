'use client';
import { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import type { SupabaseClient } from '@supabase/supabase-js';

type Poll = { question: string; options: string[]; counts: number[]; ends_at: string };

export function PostPoll({ db, postId, userId, isOwner }: { db: SupabaseClient; postId: string; userId: string; isOwner: boolean }) {
  const [poll, setPoll] = useState<Poll | null>(null);
  const [vote, setVote] = useState<number | null>(null);
  const [voters, setVoters] = useState<{ name: string; option: number }[]>([]);
  const [saves, setSaves] = useState(0);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [peek, setPeek] = useState(false);

  const load = useCallback(async () => {
    const { data, error: failed } = await db.from('post_polls').select('question,options,counts,ends_at').eq('post_id', postId).maybeSingle();
    if (failed) return;
    setPoll(data as Poll | null);
    setReady(true);
    if (!data) return;
    const mine = await db.from('post_poll_votes').select('option_index').eq('post_id', postId).eq('user_id', userId).maybeSingle();
    setVote(mine.data?.option_index ?? null);
    const counts = await db.rpc('get_reel_counts', { target_posts: [postId] });
    setSaves(Number(counts.data?.[0]?.save_count ?? 0));
    if (isOwner) {
      const all = await db.from('post_poll_votes').select('option_index,profiles(username)').eq('post_id', postId).limit(100);
      setVoters((all.data ?? []).map((row: any) => ({ name: row.profiles?.username ?? 'user', option: row.option_index })));
    }
  }, [db, postId, userId, isOwner]);

  useEffect(() => { void load(); }, [load]);

  async function choose(index: number) {
    setBusy(true);
    const { error: failed } = await db.from('post_poll_votes').insert({ post_id: postId, option_index: index });
    setBusy(false);
    setError(failed ? failed.message : '');
    void load();
  }

  if (!ready || !poll) return null;

  const total = poll.options.reduce((sum, _, i) => sum + (poll.counts[i] ?? 0), 0);
  const daysLeft = Math.ceil((new Date(poll.ends_at).getTime() - Date.now()) / 86400000);
  const ended = daysLeft <= 0;
  const locked = vote !== null || ended;
  const results = locked || peek;
  return <div className="post-poll poll-box">
    <style>{POLL_CSS}</style>
    <strong>{poll.question}</strong>
    <small>Post karne wala dekh sakta hai ke aap ne kis ko vote kiya.</small>
    {poll.options.map((option, i) => {
      const percent = total ? Math.round((poll.counts[i] ?? 0) * 100 / total) : 0;
      return <button key={i} type="button" className={results ? 'poll-option poll-result' : 'poll-option'} disabled={busy || locked} onClick={() => choose(i)}>
        {results && <i style={{ width: `${percent}%` }} />}
        <span>{option}{vote === i ? ' ✓' : ''}</span>{results && <span>{percent}%</span>}
      </button>;
    })}
    <small>{total} votes · {ended ? 'closedPoll ' : `${daysLeft} din baqi`} · {saves} saves
      {!locked && <> · <button type="button" className="poll-link" onClick={() => setPeek(!peek)}>{peek ? 'hide Results ' : 'see Results '}</button></>}
    </small>
    {isOwner && voters.length > 0 && <details><summary>Voters</summary>
      {voters.map((v, i) => <div key={i}>@{v.name}: {poll.options[v.option]}</div>)}
    </details>}
    {error && <small role="alert">{error}</small>}
  </div>;
}

const POLL_CSS = `
.poll-box { display: flex; flex-direction: column; gap: 10px; margin: 12px 0; padding: 16px; border: 1px solid var(--line); border-radius: 12px; }
.poll-box small { color: var(--mute); }
.poll-option { position: relative; overflow: hidden; display: flex; justify-content: center; align-items: center; gap: 12px; width: 100%; min-height: 42px; padding: 8px 16px; border: 1.5px solid #3b82f6; border-radius: 999px; background: transparent; color: #3b82f6; font: inherit; font-weight: 700; cursor: pointer; }
.poll-option:not(:disabled):hover { background: rgb(59 130 246 / .14); }
.poll-option:disabled { cursor: default; }
.poll-result { justify-content: space-between; border-color: var(--line); border-radius: 8px; color: var(--ink); }
.poll-result i { position: absolute; inset: 0 auto 0 0; background: rgb(59 130 246 / .28); transition: width .3s; }
.poll-result span { position: relative; }
.poll-link { border: 0; background: none; padding: 0; color: #3b82f6; font: inherit; font-weight: 700; cursor: pointer; }
`;

export function PollCreate({ db, text }: { db: SupabaseClient; text: string }) {
  const [open, setOpen] = useState(false);
  const [question, setQuestion] = useState('');
  const [options, setOptions] = useState(['', '', '', '']);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function publish() {
    const list = options.map(o => o.trim()).filter(Boolean);
    if (!question.trim() || list.length < 2) { setError('Sawal aur kam az kam 2 options likho'); return; }
    setBusy(true);
    const post = await db.from('posts').insert({ content: text.trim() || question.trim(), visibility: 'public' }).select('id').single();
    if (post.error) { setError(post.error.message); setBusy(false); return; }
    const { error: failed } = await db.from('post_polls').insert({ post_id: post.data.id, question: question.trim(), options: list });
    if (failed) { await db.from('posts').delete().eq('id', post.data.id); setError(failed.message); setBusy(false); return; }
    window.location.reload();
  }

  return <>
    <button type="button" className="home-composer-tool" onClick={() => setOpen(true)}>📊 Poll</button>
    {open && createPortal(<div className="modal-backdrop" style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16, background: 'rgb(0 0 0 / .6)' }}>
      <div className="card post-poll" role="dialog" aria-label="Poll banao" style={{ width: 'min(420px, 100%)', padding: 20 }}>
        <strong>Poll banao</strong>
        <input value={question} maxLength={140} placeholder="Sawal" onChange={e => setQuestion(e.target.value)} />
        {options.map((value, i) => <input key={i} value={value} maxLength={40} placeholder={`Option ${i + 1}${i > 1 ? ' (optional)' : ''}`}
          onChange={e => setOptions(options.map((o, j) => j === i ? e.target.value : o))} />)}
        <button type="button" className="button" disabled={busy} onClick={publish}>Poll publish karo</button>
        <button type="button" className="text-button" onClick={() => setOpen(false)}>Cancel</button>
        {error && <small role="alert">{error}</small>}
      </div>
    </div>, document.body)}
  </>;
}