'use client';
import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

export default function TextPost({ db, userId, onClose }: { db: SupabaseClient; userId: string; onClose: () => void }) {
  const [text, setText] = useState('');
  const [poll, setPoll] = useState(false);
  const [options, setOptions] = useState(['', '', '', '']);
  const [comments, setComments] = useState(true);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  async function publish() {
    const content = text.trim();
    const list = options.map(o => o.trim()).filter(Boolean);
    if (!content) { setError('Pehle text likhein'); return; }
    if (poll && list.length < 2) { setError('Poll ke liye kam az kam 2 options likhein'); return; }
    setBusy(true);
    setError('');
    const post = await db.from('posts').insert({ owner: userId, content, visibility: 'public', allow_comments: comments }).select('id').single();
    if (post.error) { setError(post.error.message); setBusy(false); return; }
    if (poll) {
      const { error: failed } = await db.from('post_polls').insert({ post_id: post.data.id, question: content.slice(0, 140), options: list });
      if (failed) { await db.from('posts').delete().eq('id', post.data.id); setError(failed.message); setBusy(false); return; }
    }
    const { data: me } = await db.from('profiles').select('is_private').eq('id', userId).maybeSingle();
    window.alert(me?.is_private ? 'Post publish ho gayi. Aapka account private hai, is liye sirf followers dekh sakenge.' : 'Post publish ho gayi.');
    window.location.reload();
  }

  return (
    <div role="dialog" aria-label="Text post" style={{ position: 'fixed', inset: 0, zIndex: 1000, display: 'grid', placeItems: 'center', padding: 16, background: 'rgb(0 0 0 / .6)', overflow: 'auto' }}>
      <div className="card" style={{ width: 'min(520px, 100%)', padding: 20, display: 'grid', gap: 12 }}>
        <strong>Text post</strong>
        <textarea className="input" autoFocus rows={6} maxLength={3000} value={text} placeholder="Kya chal raha hai?" onChange={e => setText(e.target.value)} />
        <button type="button" className="text-button" onClick={() => setPoll(!poll)}>{poll ? 'Poll hatayein' : '📊 Poll add karein'}</button>
        {poll && options.map((value, i) => (
          <input key={i} className="input" value={value} maxLength={40} placeholder={`Option ${i + 1}${i > 1 ? ' (optional)' : ''}`}
            onChange={e => setOptions(options.map((o, j) => (j === i ? e.target.value : o)))} />
        ))}
        {poll && <small className="muted">Post ke pehle 140 huroof poll ka sawal banenge.</small>}
        <label><input type="checkbox" checked={comments} onChange={e => setComments(e.target.checked)} /> Comments allow karein</label>
        {error && <small role="alert">{error}</small>}
        <button type="button" className="button" disabled={busy} onClick={publish}>{busy ? 'Publishing…' : 'Publish'}</button>
        <button type="button" className="text-button" onClick={onClose}>Cancel</button>
      </div>
    </div>
  );
}
