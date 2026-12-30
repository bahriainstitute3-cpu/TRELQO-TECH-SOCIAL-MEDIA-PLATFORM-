'use client';

import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getCachedSignedStorageUrls } from '../lib/signed-media';
import { VerifiedSeal } from './VerifiedSeal';

type Person = { id: string; username: string; name: string; avatar_url: string | null; verification_badge?: string | null };
type Row = { id: string; owner: string; content: string; parent_id: string | null; created_at: string; image_path?: string | null; pinned_at?: string | null; updated_at?: string | null };

const PHOTO_BUCKET = 'comment-images';
const PHOTO_TYPES: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'image/gif': 'gif' };

const EMOJIS = ['😀', '😂', '🥰', '😍', '😎', '😭', '😮', '🔥', '❤️', '👍', '👏', '🙏', '🎉', '💯', '🤔', '😅'];

const ICONS = {
  heart: 'M12 21s-8-5.2-8-11a4.6 4.6 0 0 1 8-3 4.6 4.6 0 0 1 8 3c0 5.8-8 11-8 11z',
  reply: 'M9 7 4 12l5 5M4 12h10a6 6 0 0 1 6 6v1',
  trash: 'M4 7h16M10 11v6M14 11v6M6 7l1 13h10l1-13M9 7V4h6v3',
  camera: 'M4 8h3l2-3h6l2 3h3v11H4zM12 16.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z',
  at: 'M16 12a4 4 0 1 1-8 0 4 4 0 0 1 8 0zM16 8v5.5a2.5 2.5 0 0 0 5 0V12a9 9 0 1 0-4 7.5',
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01',
  send: 'M21 3 3 11l7 3 3 7zM10 14l11-11',
  close: 'M6 6l12 12M18 6 6 18',
};

function Glyph({ name, size = 16 }: { name: keyof typeof ICONS; size?: number }) {
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={ICONS[name]} /></svg>;
}

function ago(date: string) {
  const s = Math.max(0, (Date.now() - new Date(date).getTime()) / 1000);
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  if (s < 604800) return `${Math.floor(s / 86400)}d ago`;
  const d = new Date(date);
  return `${d.getMonth() + 1}-${d.getDate()}`;
}

type Props = {
  db: SupabaseClient;
  postId: string;
  userId: string;
  ownerId?: string;
  onSend: (content: string, parentId: string | null) => Promise<boolean>;
  onDelete: (commentId: string) => void;
  onClose: () => void;
  onReport?: (commentId: string, authorId: string) => void;
  onProfile: (userId: string) => void;
  // app ka apna Avatar (page.tsx se) taake profile picture wahi load ho jo baqi app mein hoti hai
  renderAvatar: (name: string, src: string | null, className: string) => ReactNode;
};

// key={postId}: doosri reel par jate hi purane comments aur likha hua text saaf ho jata hai
export function ReelComments(props: Props) {
  return <CommentsPanel key={props.postId} {...props} />;
}

function CommentsPanel({ db, postId, userId, ownerId, onSend, onDelete, onClose, renderAvatar, onProfile, onReport }: Props) {
  const [limit, setLimit] = useState(100);
  const [admin, setAdmin] = useState(false);
  const [menuId, setMenuId] = useState('');
  const [editing, setEditing] = useState<{ id: string; text: string } | null>(null);
  const [openThreads, setOpenThreads] = useState<Set<string>>(new Set());
  useEffect(() => { void db.rpc('is_admin').then(({ data }) => setAdmin(data === true)); }, [db]);
  const [rows, setRows] = useState<Row[]>([]);
  const [people, setPeople] = useState<Record<string, Person>>({});
  const [likes, setLikes] = useState<{ comment_id: string; user_id: string }[]>([]);
  const [text, setText] = useState('');
  const [replyTo, setReplyTo] = useState<{ parent: string; username: string } | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [suggestions, setSuggestions] = useState<Person[]>([]);
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState('');
  const [total, setTotal] = useState(0);
  const [photo, setPhoto] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const fileInput = useRef<HTMLInputElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const liking = useRef(new Set<string>());

  const load = useCallback(async () => {
    const { data, count, error: loadError } = await db.from('post_comments')
      .select('*', { count: 'exact' }).eq('post_id', postId)
      .order('pinned_at', { ascending: false, nullsFirst: false }).order('created_at', { ascending: false }).limit(limit);
    if (loadError) { setError(loadError.message); setLoading(false); return; }
    const found = (data ?? []) as Row[];
    setRows(found);
    setTotal(count ?? found.length);
    const ids = [...new Set([userId, ownerId, ...found.map(r => r.owner)].filter((id): id is string => Boolean(id)))];
    const [profiles, liked] = await Promise.all([
      db.from('profiles').select('id,username,name,avatar_url,verification_badge').in('id', ids),
      found.length
        ? db.from('post_comment_likes').select('comment_id,user_id').in('comment_id', found.map(r => r.id))
        : Promise.resolve({ data: [] as { comment_id: string; user_id: string }[] }),
    ]);
    setPeople(Object.fromEntries(((profiles.data ?? []) as Person[]).map(p => [p.id, p])));
    setLikes(liked.data ?? []);
    const paths = found.flatMap(r => r.image_path ? [r.image_path] : []);
    const urls = await getCachedSignedStorageUrls(db, PHOTO_BUCKET, paths).catch(() => new Map<string, string>());
    setPhotoUrls(Object.fromEntries(urls));
    setLoading(false);
  }, [db, postId, userId, ownerId, limit]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    let timer = 0;
    const refresh = () => { window.clearTimeout(timer); timer = window.setTimeout(() => void load(), 400); };
    const channel = db.channel(`comments-${postId}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_comments', filter: `post_id=eq.${postId}` }, refresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_comment_likes' }, refresh)
      .subscribe();
    return () => { window.clearTimeout(timer); void db.removeChannel(channel); };
  }, [db, postId, load]);

  // @ likhne par username suggestions
  const mention = text.match(/@(\w*)$/)?.[1];
  useEffect(() => {
    if (mention === undefined) { setSuggestions([]); return; }
    let active = true;
    void db.from('profiles').select('id,username,name,avatar_url')
      .ilike('username', `${mention.replace(/_/g, '\\_')}%`).limit(5)
      .then(({ data }) => { if (active) setSuggestions((data ?? []) as Person[]); });
    return () => { active = false; };
  }, [db, mention]);

  // chuni hui photo ka preview
  useEffect(() => {
    if (!photo) { setPreview(''); return; }
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);

  function choosePhoto(file: File | undefined) {
    if (!file) return;
    if (!PHOTO_TYPES[file.type]) { setError('Sirf JPG, PNG, WEBP ya GIF photo lagayein.'); return; }
    if (file.size > 5 * 1024 * 1024) { setError('Photo 5 MB se choti honi chahiye.'); return; }
    setError('');
    setPhoto(file);
  }

  async function sendPhoto(file: File, content: string, parentId: string | null) {
    const path = `${userId}/${Date.now()}-${Math.random().toString(36).slice(2)}.${PHOTO_TYPES[file.type]}`;
    const { error: uploadError } = await db.storage.from(PHOTO_BUCKET).upload(path, file, { contentType: file.type, cacheControl: '31536000' });
    if (uploadError) { setError(uploadError.message); return false; }
    const { error: insertError } = await db.from('post_comments').insert({
      post_id: postId, owner: userId, content, image_path: path, ...(parentId ? { parent_id: parentId } : {}),
    });
    if (insertError) {
      await db.storage.from(PHOTO_BUCKET).remove([path]);
      setError(insertError.message);
      return false;
    }
    void db.functions.invoke('dispatch-activity-push', { body: { kind: parentId ? 'comment_reply' : 'post_comment', target_type: 'post', target_id: postId } });
    return true;
  }

  async function send(event: FormEvent) {
    event.preventDefault();
    if ((!text.trim() && !photo) || sending) return;
    setSending(true);
    setError('');
    try {
      const parentId = replyTo?.parent ?? null;
      const sent = photo ? await sendPhoto(photo, text.trim(), parentId) : await onSend(text.trim(), parentId);
      if (sent) {
        setPhoto(null);
        const wasReply = Boolean(replyTo);
        if (parentId) setOpenThreads(current => new Set(current).add(parentId));
        setText('');
        setReplyTo(null);
        setEmojiOpen(false);
        await load();
        if (!wasReply) list.current?.scrollTo({ top: 0, behavior: 'smooth' });
      } else if (!photo) {
        setError('Comment send nahi hua. Dobara try karein.');
      }
    } catch {
      setError('Comment send nahi hua. Internet check karein.');
    } finally {
      setSending(false);
    }
  }

  async function toggleLike(commentId: string) {
    if (liking.current.has(commentId)) return;
    liking.current.add(commentId);
    setError('');
    const mine = likes.some(l => l.comment_id === commentId && l.user_id === userId);
    const flip = (on: boolean) => setLikes(current => {
      const rest = current.filter(l => !(l.comment_id === commentId && l.user_id === userId));
      return on ? [...rest, { comment_id: commentId, user_id: userId }] : rest;
    });
    flip(!mine);
    const { error: likeError } = mine
      ? await db.from('post_comment_likes').delete().eq('comment_id', commentId).eq('user_id', userId)
      : await db.from('post_comment_likes').insert({ comment_id: commentId, user_id: userId });
    liking.current.delete(commentId);
    if (likeError) { flip(mine); setError(likeError.message); }
  }

  async function pin(row: Row) {
    const { error: pinError } = await db.rpc('set_comment_pin', { p_comment: row.id, p_pinned: !row.pinned_at });
    if (pinError) setError(pinError.message); else await load();
  }

  async function saveEdit(event: FormEvent) {
    event.preventDefault();
    if (!editing?.text.trim()) return;
    const { error: editError } = await db.from('post_comments').update({ content: editing.text.trim() }).eq('id', editing.id);
    if (editError) { setError(editError.message); return; }
    setEditing(null);
    await load();
  }

  function remove(commentId: string) {
    if (!window.confirm('Ye comment delete karein?')) return;
    onDelete(commentId);
    const gone = rows.filter(r => r.id === commentId || r.parent_id === commentId).length;
    setRows(c => c.filter(r => r.id !== commentId && r.parent_id !== commentId));
    setTotal(t => Math.max(0, t - gone));
  }

  function avatar(person: Person | undefined, className = 'tk-avatar') {
    return renderAvatar(person?.name || 'Member', person?.avatar_url ?? null, className);
  }

  function item(row: Row, parent: string) {
    const person = people[row.owner];
    const count = likes.filter(l => l.comment_id === row.id).length;
    const mine = likes.some(l => l.comment_id === row.id && l.user_id === userId);
    return (
      <div className="tk-item" key={row.id}>
        <button type="button" className="tk-user" aria-label={`${person?.name ?? 'Member'} ki profile dekhein`} onClick={() => onProfile(row.owner)}>{avatar(person)}</button>
        <div className="tk-body">
          <button type="button" className="tk-user tk-name" onClick={() => onProfile(row.owner)}><b>{person?.username ?? person?.name ?? 'Member'}</b>{person?.verification_badge && <VerifiedSeal colour={person.verification_badge} title="Verified" />}</button>
          {row.pinned_at && <small className="tk-pinned">📌 Pinned</small>}
          {editing?.id === row.id ? <form className="tk-edit" onSubmit={saveEdit}>
            <input autoFocus maxLength={1000} aria-label="Edit comment" value={editing.text} onChange={e => setEditing({ id: row.id, text: e.target.value })} />
            <button type="submit">Save</button><button type="button" onClick={() => setEditing(null)}>Cancel</button>
          </form> : <p>{row.content.split(/(@\w+)/g).map((part, i) => part.startsWith('@') ? <button type="button" className="tk-mention" key={i} onClick={async () => {
            const { data } = await db.from('profiles').select('id').ilike('username', part.slice(1).replace(/_/g, '\\_')).maybeSingle();
            if (data) onProfile(data.id); else setError(`${part} nahi mila.`);
          }}>{part}</button> : part)}</p>}
          {row.image_path && photoUrls[row.image_path] && (
            <a href={photoUrls[row.image_path]} target="_blank" rel="noreferrer"><img className="tk-photo" src={photoUrls[row.image_path]} alt="Comment photo" loading="lazy" decoding="async" /></a>
          )}
          <div className="tk-meta">
            <span>{ago(row.created_at)}{row.updated_at ? ' · edited' : ''}</span>
            <button type="button" onClick={() => {
              const username = person?.username ?? '';
              setReplyTo({ parent, username });
              setText(username ? `@${username} ` : '');
              input.current?.focus();
            }}><Glyph name="reply" size={13} />Reply</button>
            <button type="button" aria-label="Comment options" aria-expanded={menuId === row.id} onClick={() => setMenuId(id => id === row.id ? '' : row.id)}>•••</button>
            {ownerId && likes.some(l => l.comment_id === row.id && l.user_id === ownerId) && (
              <span className="tk-creator" title="Liked by creator">{avatar(people[ownerId], 'tk-mini')}<i>♥</i></span>
            )}
            <button type="button" className={`tk-like ${mine ? 'on' : ''}`} aria-label="Like comment" aria-pressed={mine} onClick={() => void toggleLike(row.id)}><Glyph name="heart" size={15} /><span>{count}</span></button>
          </div>
          {menuId === row.id && <div className="tk-menu" role="menu" onClick={() => setMenuId('')}>
            {row.owner === userId && <button type="button" onClick={() => setEditing({ id: row.id, text: row.content })}>Edit comment</button>}
            {!row.parent_id && (ownerId === userId || (admin && row.pinned_at)) && <button type="button" onClick={() => void pin(row)}>{row.pinned_at ? 'Unpin comment' : 'Pin comment'}</button>}
            <button type="button" onClick={() => void navigator.clipboard.writeText(row.content).catch(() => setError('Copy nahi ho saka.'))}>Copy comment</button>
            {row.owner !== userId && onReport && <button type="button" onClick={() => onReport(row.id, row.owner)}>Report comment</button>}
            {(row.owner === userId || ownerId === userId || admin) && <button type="button" className="tk-danger" onClick={() => remove(row.id)}>Delete comment</button>}
          </div>}
        </div>
      </div>
    );
  }

  // body par render: reel ke andar ki koi CSS panel ko chhupa ya kaat na sake
  const full = document.fullscreenElement;
  const host = full && !(full instanceof HTMLVideoElement) ? full : document.body;

  return createPortal(
    <aside className="reel-comments tk" aria-label="Comments"
      // reel ka tap/swipe/keyboard panel ke andar se trigger na ho
      onClick={e => e.stopPropagation()} onPointerDown={e => e.stopPropagation()}
      onKeyDown={e => e.stopPropagation()} onWheel={e => e.stopPropagation()}
      onTouchStart={e => e.stopPropagation()} onTouchMove={e => e.stopPropagation()} onTouchEnd={e => e.stopPropagation()}>
      <style>{`
        .reel-comments.tk { display:flex !important; flex-direction:column; gap:0; position:fixed !important; inset:auto 0 0 0 !important; width:100% !important; height:70vh !important; height:70dvh !important; max-height:none !important; margin:0 !important; transform:none !important; opacity:1 !important; visibility:visible !important; z-index:2147483000 !important; overflow:hidden; border:0; border-radius:16px 16px 0 0; box-shadow:0 -4px 24px rgba(0,0,0,.2); background:#fff !important; color:#161823 !important; padding:0 !important; font-weight:500; text-align:left; }
        /* Bari screen: panel header ke neeche side par, aur reel apni jagah chhor deti hai taake koi button na chhupe */
        @media (min-width:1100px) {
          .reel-comments.tk { inset:64px 0 0 auto !important; width:360px !important; height:auto !important; border-radius:0; box-shadow:none; }
          body:has(.reel-comments.tk) .reels-viewer { right:360px !important; }
        }
        .tk button { background:none; border:0; box-shadow:none; color:inherit; cursor:pointer; font:inherit; padding:0; min-height:0; }
        .tk-head { flex-shrink:0; display:flex; align-items:center; justify-content:space-between; padding:14px 16px; font-size:18px; font-weight:700; }
        .tk-head small { color:#8a8b91; font-size:18px; font-weight:500; margin-left:6px; }
        .tk .tk-close { width:32px; height:32px; border-radius:50%; background:#f1f1f2; }
        .tk-list { flex:1; min-height:0; overflow-y:auto; overscroll-behavior:contain; padding:4px 16px; }
        .tk-item { display:flex; gap:12px; margin-bottom:20px; }
        .tk-avatar { width:36px; height:36px; flex-shrink:0; border-radius:50%; object-fit:cover; background:#e3e3e4; display:grid; place-items:center; }
        .tk-body { flex:1; min-width:0; }
        .tk-body b { font-size:13px; }
        .tk-body p { margin:4px 0 6px; font-size:15px; line-height:1.45; overflow-wrap:anywhere; }
        .tk-body em { color:#2b5db9; font-style:normal; }
        .tk-photo { display:block; max-width:min(200px,100%); max-height:240px; margin:4px 0 8px; border-radius:10px; object-fit:cover; }
        .tk-preview { display:flex; align-items:flex-start; gap:6px; padding-bottom:10px; }
        .tk-preview img { width:64px; height:64px; border-radius:10px; object-fit:cover; }
        .tk-meta { display:flex; align-items:center; gap:16px; font-size:13px; color:#8a8b91; }
        .tk .tk-meta button { font-weight:600; }
        .tk .tk-like { margin-left:auto; font-weight:500; }
        .tk .tk-like.on { color:#fe2c55; }
        .tk-creator { position:relative; display:inline-flex; }
        .tk-mini { width:18px; height:18px; border-radius:50%; object-fit:cover; background:#e3e3e4; display:grid; place-items:center; font-size:10px; }
        .tk-creator i { position:absolute; right:-5px; bottom:-5px; color:#fe2c55; font-style:normal; font-size:11px; }
        .tk-replies { margin-left:48px; }
        .tk-foot { flex-shrink:0; border-top:1px solid #e8e8e9; padding:12px 16px calc(12px + env(safe-area-inset-bottom, 0px)); }
        .tk-form { display:flex; align-items:center; gap:10px; }
        .tk-pill { flex:1; min-width:0; display:flex; align-items:center; gap:8px; background:#f1f1f2; border-radius:999px; padding:0 14px; }
        .reel-comments.tk .tk-pill input { flex:1; min-width:0; width:100%; height:42px; background:transparent !important; color:#161823 !important; border:0 !important; box-shadow:none !important; outline:0; padding:0; font-size:16px; }
        .tk .tk-pill button { font-size:20px; }
        .tk .tk-send { width:36px; height:36px; flex-shrink:0; border-radius:50%; background:#fe2c55; color:#fff; font-size:20px; }
        .tk .tk-send:disabled { opacity:.4; }
        .tk-row { display:flex; flex-wrap:wrap; gap:10px; padding-bottom:10px; }
        .tk .tk-row button { font-size:22px; }
        .tk-suggest { max-height:150px; overflow-y:auto; }
        .tk .tk-suggest button { display:block; width:100%; text-align:left; padding:6px 0; font-size:14px; }
        .tk .tk-meta { gap:8px; flex-wrap:wrap; }
        .tk .tk-meta button { display:inline-flex; align-items:center; gap:5px; height:28px; padding:0 11px; border-radius:999px; border:1px solid #eadfbd; background:linear-gradient(180deg,#fffdf6,#f8f1db); color:#6b5617; font-size:12px; font-weight:700; transition:transform .12s, box-shadow .12s; }
        .tk button:hover:not(:disabled) { transform:translateY(-1px); box-shadow:0 4px 12px rgba(176,137,31,.28); }
        .tk button:active:not(:disabled) { transform:scale(.93); }
        .tk button:focus-visible { outline:2px solid #b0891f; outline-offset:2px; }
        .tk .tk-meta .tk-del { border-color:#f6d3d8; background:#fff3f4; color:#c5283d; }
        .tk .tk-meta .tk-like { margin-left:auto; border-color:#ececef; background:#f6f6f8; color:#6f7078; }
        .tk .tk-meta .tk-like.on { border-color:transparent; background:linear-gradient(135deg,#ff5f7e,#fe2c55); color:#fff; }
        .tk .tk-like.on svg { fill:currentColor; animation:tk-pop .35s ease-out; }
        @keyframes tk-pop { 50% { transform:scale(1.45); } }
        .tk .tk-close { display:grid; place-items:center; background:#161823; color:#e8c45a; }
        .tk-tools { display:flex; gap:8px; padding-bottom:10px; }
        .tk .tk-tools button { flex:1; display:inline-flex; align-items:center; justify-content:center; gap:6px; height:34px; border-radius:12px; background:#161823; color:#e8c45a; font-size:12px; font-weight:700; }
        .tk .tk-tools button.on { background:linear-gradient(135deg,#f3d478,#c99a24); color:#161823; }
        .tk .tk-send { display:grid; place-items:center; width:42px; height:42px; background:linear-gradient(135deg,#f3d478,#c99a24); color:#161823; }
        .tk .tk-row button { width:36px; height:36px; border-radius:10px; }
        .tk .tk-row button:hover { background:#f8f1db; }
        .tk .tk-preview button { display:grid; place-items:center; width:24px; height:24px; border-radius:50%; background:#161823; color:#fff; }
        .reel-comments.tk .tk-avatar { width:36px; height:36px; min-height:36px; border-radius:50%; object-fit:cover; display:grid; place-items:center; background:#e3e3e4; color:#161823; font-size:14px; }
        .reel-comments.tk .tk-mini { width:18px; height:18px; min-height:18px; font-size:10px; }
        @media (min-width:1100px) {
          body:has(.reel-comments.tk) .reels-viewer { width:auto !important; }
          body:has(.reel-comments.tk) .reels-viewer .reels-mode-bar { position:absolute !important; left:64px !important; right:auto !important; transform:none !important; width:max-content !important; max-width:calc(100% - 80px) !important; }
        }
        .tk .tk-user { flex-shrink:0; align-self:flex-start; border-radius:999px; }
        .tk .tk-user:hover:not(:disabled) { transform:none; box-shadow:none; }
        .tk .tk-name { display:block; text-align:left; border-radius:4px; }
        .tk .tk-name:hover b { text-decoration:underline; }
        @media (prefers-reduced-motion: reduce) { .tk button, .tk .tk-like.on svg { transition:none; animation:none; } }
        .reel-comments.tk.tk { background:#0f1014 !important; color:#eef0f4 !important; }
        .tk.tk .tk-close, .tk.tk .tk-pill, .tk.tk .tk-meta button { background:#1d1f27; border-color:#2a2d38; color:#e9ebf0; }
        .reel-comments.tk.tk .tk-pill input { color:#eef0f4 !important; }
        .tk.tk .tk-foot { border-color:#24262f; }
        .tk.tk .tk-meta .tk-like.on { background:#fe2c55; color:#fff; }
        .tk.tk em, .tk.tk .tk-mention { color:#8ecbff; }
        .tk .tk-pinned { display:block; color:#e8c45a; font-size:11px; }
        .tk .tk-menu { display:grid; width:200px; margin-top:6px; padding:4px; border:1px solid #2a2d38; border-radius:12px; background:#191b22; }
        .tk .tk-menu button { text-align:left; padding:8px 10px; font-size:13px; }
        .tk .tk-menu .tk-danger { color:#ff6b6b; }
        .tk .tk-toggle { margin:0 0 14px; color:#9aa0ad; font-size:12px; font-weight:700; }
        .tk .tk-edit { display:flex; gap:8px; margin:4px 0 8px; }
        .tk .tk-edit input { flex:1; min-width:0; padding:6px 10px; border:1px solid #2a2d38; border-radius:8px; background:#1d1f27; color:inherit; }
      `}</style>
      <div className="tk-head">
        <span>Comments<small>{total}</small></span>
        <button type="button" className="tk-close" aria-label="Close comments" onClick={onClose}><Glyph name="close" size={15} /></button>
      </div>
      <div className="tk-list" ref={list}>
        {loading && <p>Loading comments…</p>}
        {!loading && !rows.length && <p>Be the first to comment.</p>}
        {rows.filter(r => !r.parent_id).map(root => {
          const replies = rows.filter(r => r.parent_id === root.id).sort((x, y) => x.created_at.localeCompare(y.created_at));
          const open = openThreads.has(root.id);
          return <div key={root.id}>
            {item(root, root.id)}
            {replies.length > 0 && <div className="tk-replies">
              <button type="button" className="tk-toggle" aria-expanded={open} onClick={() => setOpenThreads(current => { const next = new Set(current); if (open) next.delete(root.id); else next.add(root.id); return next; })}>{open ? 'Hide replies' : `View ${replies.length} ${replies.length === 1 ? 'reply' : 'replies'}`}</button>
              {open && replies.map(reply => item(reply, root.id))}
            </div>}
          </div>;
        })}
        {rows.length < total && <button type="button" className="tk-toggle" onClick={() => setLimit(value => value + 100)}>Load more comments</button>}
      </div>
      <div className="tk-foot">
      {error && <p role="alert">{error}</p>}
      {suggestions.length > 0 && <div className="tk-suggest">{suggestions.map(p => (
        <button type="button" key={p.id} onClick={() => { setText(t => t.replace(/@\w*$/, `@${p.username} `)); setSuggestions([]); input.current?.focus(); }}>@{p.username} ({p.name})</button>
      ))}</div>}
      {emojiOpen && <div className="tk-row">{EMOJIS.map(e => <button type="button" key={e} onClick={() => setText(t => t + e)}>{e}</button>)}</div>}
      {preview && <div className="tk-preview"><img src={preview} alt="Selected photo" /><button type="button" aria-label="Remove photo" onClick={() => setPhoto(null)}><Glyph name="close" size={13} /></button></div>}
      {replyTo && <div className="tk-meta"><span>Replying to @{replyTo.username}</span><button type="button" onClick={() => { setReplyTo(null); setText(''); }}>Cancel</button></div>}
      <div className="tk-tools">
        <input ref={fileInput} type="file" accept={Object.keys(PHOTO_TYPES).join(',')} hidden onChange={e => { choosePhoto(e.target.files?.[0]); e.target.value = ''; }} />
        <button type="button" aria-label="Add photo" onClick={() => fileInput.current?.click()}><Glyph name="camera" />Photo</button>
        <button type="button" aria-label="Mention someone" onClick={() => { setText(t => /@\w*$/.test(t) ? t : `${t}${t && !t.endsWith(' ') ? ' ' : ''}@`); input.current?.focus(); }}><Glyph name="at" />Mention</button>
        <button type="button" aria-label="Emoji" aria-pressed={emojiOpen} className={emojiOpen ? 'on' : ''} onClick={() => setEmojiOpen(o => !o)}><Glyph name="smile" />Emoji</button>
      </div>
      <form className="tk-form" onSubmit={send}>
        {avatar(people[userId])}
        <div className="tk-pill">
          <input ref={input} value={text} maxLength={1000} placeholder="Add comment..." aria-label="Add comment" onChange={e => setText(e.target.value)} />
        </div>
        <button type="submit" className="tk-send" aria-label="Send comment" disabled={sending || (!text.trim() && !photo)}><Glyph name="send" size={18} /></button>
      </form>
      </div>
    </aside>,
    host,
  );
}