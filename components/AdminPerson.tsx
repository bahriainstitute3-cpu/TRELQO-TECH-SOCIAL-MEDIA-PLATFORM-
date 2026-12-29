'use client';

import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Person = { id: string; name: string; username: string; email: string; avatar_url: string | null; bio: string | null; city: string | null; role: string; account_status: string; is_private: boolean; is_blocked: boolean; created_at: string };
type Post = { id: string; content: string; media_url: string | null; media_type: string; created_at: string; preview?: string | null };

const storageLink = /\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/([^?]+)/;
function storageFile(link: string) {
  const match = link.match(storageLink);
  return match ? { bucket: match[1], path: decodeURIComponent(match[2]) } : null;
}

export function AdminPerson({ db, userId, label, onOpenProfile, onChanged }: {
  db: SupabaseClient;
  userId: string;
  label: string;
  onOpenProfile?: (userId: string) => void;
  onChanged?: () => void;
}) {
  const [person, setPerson] = useState<Person | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [open, setOpen] = useState(false);
  const [badge, setBadgeState] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');

  const load = useCallback(async () => {
    const { data, error } = await db.rpc('admin_get_person', { target_user: userId });
    if (error) setMessage(error.message);
    else setPerson(((data ?? []) as Person[])[0] ?? null);
    const current = await db.from('profiles').select('verification_badge').eq('id', userId).maybeSingle();
    setBadgeState(current.data?.verification_badge ?? '');
  }, [db, userId]);

  useEffect(() => { void load(); }, [load]);

  async function loadPosts() {
    const { data, error } = await db.rpc('admin_get_user_posts', { target_user: userId });
    if (error) { setMessage(error.message); return; }
    const rows = await Promise.all(((data ?? []) as Post[]).map(async post => {
      const file = post.media_url ? storageFile(post.media_url) : null;
      if (!file) return { ...post, preview: post.media_url };
      const signed = await db.storage.from(file.bucket).createSignedUrl(file.path, 3600);
      return { ...post, preview: signed.data?.signedUrl ?? null };
    }));
    setPosts(rows);
  }

  async function setAccess(action: 'suspend' | 'block' | 'restore') {
    if (!window.confirm(`${action.toUpperCase()} @${person?.username}?`)) return;
    setBusy(true); setMessage('');
    const { error } = await db.rpc('admin_set_user_access', { target_user: userId, action, reason: '' });
    if (error) setMessage(error.message);
    else { await load(); setMessage(`Done: ${action}.`); onChanged?.(); }
    setBusy(false);
  }

  async function setBadge(color: string) {
    if (!window.confirm(color ? `Give @${person?.username} a ${color} badge?` : `Remove the badge from @${person?.username}?`)) return;
    setBusy(true); setMessage('');
    const { error } = await db.rpc('admin_set_badge', { target_user: userId, color });
    if (error) setMessage(error.message);
    else { setBadgeState(color); setMessage(color ? `${color} badge given.` : 'Badge removed.'); onChanged?.(); }
    setBusy(false);
  }

  async function deletePost(post: Post) {
    if (!window.confirm('Delete this post permanently?')) return;
    setBusy(true); setMessage('');
    const { data, error } = await db.rpc('admin_delete_post', { target_post: post.id });
    if (error) setMessage(error.message);
    else {
      for (const link of (data ?? []) as string[]) {
        const file = storageFile(link);
        if (file) await db.storage.from(file.bucket).remove([file.path]);
      }
      setPosts(current => current.filter(item => item.id !== post.id));
      setMessage('Post deleted.');
      onChanged?.();
    }
    setBusy(false);
  }

  return <div>
    <div className="row">
      <span className="small">{label}: <strong>{person ? `${person.name} @${person.username}` : userId}</strong>{person && <span className="muted tiny"> {person.email}</span>}</span>
      <button type="button" className="text-button" onClick={() => { setOpen(true); void load(); void loadPosts(); }}>View user</button>
    </div>
    {open && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false); }}>
      <section className="modal-card admin-user-detail stack" role="dialog" aria-modal="true" aria-label="User details" style={{ maxHeight: '85vh', overflowY: 'auto' }}>
        <div className="row"><h2 className="grow">{person?.name ?? 'User'}</h2><button type="button" className="text-button" onClick={() => setOpen(false)}>Close</button></div>
        {person && <>
          <p className="muted small">@{person.username} · {person.email} · {person.role} · {person.city || 'No city'} · {person.is_private ? 'Private' : 'Public'} · joined {new Date(person.created_at).toLocaleDateString()}</p>
          <p className="muted tiny">ID: {person.id}</p>
          {person.bio && <p>{person.bio}</p>}
          <p><span className={`status-badge ${person.account_status}`}>{person.is_blocked ? 'blocked' : person.account_status}</span></p>
          <div className="row" style={{ flexWrap: 'wrap' }}>
            {onOpenProfile && <button type="button" className="button button-small" onClick={() => { setOpen(false); onOpenProfile(person.id); }}>Visit profile</button>}
            {person.account_status === 'active' && !person.is_blocked && <button type="button" className="button button-outline button-small" disabled={busy} onClick={() => void setAccess('suspend')}>Suspend</button>}
            {!person.is_blocked && <button type="button" className="button button-outline button-small danger" disabled={busy} onClick={() => void setAccess('block')}>Block</button>}
            {(person.account_status === 'suspended' || person.is_blocked) && <button type="button" className="button button-small" disabled={busy} onClick={() => void setAccess('restore')}>{person.is_blocked ? 'Unblock' : 'Restore'}</button>}
          </div>
        </>}
        {person && <div className="row" style={{ flexWrap: 'wrap' }}>
          <strong>Verification tick: {badge ? <span className={`verified-badge verified-${badge}`}>✓</span> : 'none'} {badge}</strong>
          {[['golden', '#f5b301'], ['blue', '#1d9bf0'], ['black', '#111111'], ['silver', '#aab4c0'], ['white', '#ffffff']].map(([name, hex]) => <button key={name} type="button" disabled={busy} onClick={() => void setBadge(name)} title={`${name} tick`} aria-label={`${name} tick`} style={{ width: 34, height: 34, borderRadius: '50%', border: '2px solid #888', background: hex, color: name === 'white' || name === 'silver' ? '#000' : '#fff', cursor: 'pointer' }}>✓</button>)}
          <button type="button" className="text-button danger" disabled={busy} onClick={() => void setBadge('')}>Remove tick</button>
        </div>}
        {message && <p className="status-message" role="status">{message}</p>}
        <h3>Posts ({posts.length})</h3>
        {posts.map(post => <article className="card stack" key={post.id}>
          {post.preview && (post.media_type === 'video'
            ? <video src={post.preview} controls playsInline preload="none" style={{ maxWidth: '100%', maxHeight: 260 }} />
            : <img src={post.preview} alt="" loading="lazy" style={{ maxWidth: '100%', maxHeight: 260, objectFit: 'contain' }} />)}
          <p>{post.content}</p>
          <div className="row"><span className="muted tiny grow">{new Date(post.created_at).toLocaleString()}</span><button type="button" className="text-button danger" disabled={busy} onClick={() => void deletePost(post)}>Delete post</button></div>
        </article>)}
      </section>
    </div>}
  </div>;
}
