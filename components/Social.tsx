'use client';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { StoredAvatar } from './StoredAvatar';

type Person = { id: string; username: string; name: string | null; avatar_url: string | null };

export function MentionField({ db, multiline, className, onInput, ...props }: any & { db: SupabaseClient | null; multiline?: boolean }) {
  const ref = useRef<any>(null);
  const [query, setQuery] = useState<string | null>(null);
  const [people, setPeople] = useState<Person[]>([]);
  const [length, setLength] = useState(String(props.defaultValue ?? '').length);
  useEffect(() => {
    if (!db || query === null) { setPeople([]); return; }
    let live = true;
    const timer = setTimeout(async () => {
      const { data } = await db.from('profiles').select('id,username,name,avatar_url')
        .ilike('username', `${query.replace(/_/g, '\\_')}%`).limit(6);
      if (live) setPeople((data ?? []) as Person[]);
    }, 200);
    return () => { live = false; clearTimeout(timer); };
  }, [db, query]);
  const pattern = props.single ? /^@?([A-Za-z0-9_]{0,30})$/ : /(?:^|\s)@([A-Za-z0-9_]{0,30})$/;
  const read = () => {
    const el = ref.current;
    setLength(el.value.length);
    const match = el.value.slice(0, el.selectionStart).match(pattern);
    setQuery(match && (!props.single || match[1]) ? match[1] : null);
  };
  const pick = (username: string) => {
    const el = ref.current;
    const head = el.value.slice(0, el.selectionStart);
    const next = props.single ? username : head.replace(/@[A-Za-z0-9_]*$/, `@${username} `) + el.value.slice(head.length);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')!.set!.call(el, next);
    el.dispatchEvent(new Event('input', { bubbles: true }));
    setQuery(null);
    el.focus();
  };
  const Tag: any = multiline ? 'textarea' : 'input';
  const { single, ...rest } = props;
  return <span style={{ display: 'block', flex: 1, minWidth: 0 }}>
    <Tag {...rest} ref={ref} autoComplete="off" className={['app-form-control', className].filter(Boolean).join(' ')}
      onInput={(event: any) => { onInput?.(event); read(); }} />
    {multiline && <small className="muted">{typeof props.value === 'string' ? props.value.length : length}/{props.maxLength}</small>}
    {query !== null && people.length > 0 && <span role="listbox" style={{ display: 'block', maxHeight: 220, overflowY: 'auto', border: '1px solid #8884', borderRadius: 10 }}>
      {people.map(person => <button type="button" role="option" aria-selected={false} key={person.id}
        onMouseDown={event => event.preventDefault()} onClick={() => pick(person.username)}
        style={{ display: 'flex', gap: 10, alignItems: 'center', width: '100%', padding: 8, background: 'none', border: 0, color: 'inherit', textAlign: 'left' }}>
        {db && <span style={{ width: 32, height: 32, borderRadius: '50%', overflow: 'hidden', display: 'grid', placeItems: 'center' }}><StoredAvatar db={db} src={person.avatar_url} name={person.username} className="mention-avatar" /></span>}
        <span><strong>{person.username}</strong><br /><small>{person.name}</small></span>
      </button>)}
    </span>}
    <style>{`.mention-avatar{width:32px;height:32px;object-fit:cover}`}</style>
  </span>;
}

const Face = ({ db, person, size = 32 }: { db: SupabaseClient; person: Person; size?: number }) =>
  <span className="collab-face" style={{ width: size, height: size }}><StoredAvatar db={db} src={person.avatar_url} name={person.username} className="mention-avatar" /></span>;
const css = `.collab-face{display:inline-grid;place-items:center;flex:none;border-radius:50%;overflow:hidden}.collab-face .mention-avatar{width:100%;height:100%;object-fit:cover}
.collab-row{display:flex;align-items:center;gap:10px;flex-wrap:wrap;animation:collab-in .2s ease}@keyframes collab-in{from{opacity:0}}@media(prefers-reduced-motion:reduce){.collab-row{animation:none}}
.collab-link{background:none;border:0;padding:0;color:inherit;text-align:left;cursor:pointer}.collab-link small{display:block;opacity:.75}
.collab-head{display:flex;align-items:center;gap:8px;min-width:0}.collab-stack{display:flex;flex:none}.collab-stack>button+button{margin-left:-14px}
.collab-stack .avatar{width:36px;height:36px;border-radius:50%;object-fit:cover;box-shadow:0 0 0 2px #000}.collab-names{min-width:0;line-height:1.3}`;
const PROFILE = 'id,username,name,avatar_url';

export async function inviteCollaborators(db: SupabaseClient, postId: string, ids: string) {
  for (const user_id of ids.split(',').filter(Boolean)) {
    const { error } = await db.from('post_collaborators').insert({ post_id: postId, user_id });
    if (error && error.code !== '23505') return error.message;
  }
  return null;
}

export function CollabPicker({ db, postId, onChange }: { db: SupabaseClient | null; postId?: string; onChange?: (ids: string) => void }) {
  const [text, setText] = useState('');
  const [found, setFound] = useState<Person[]>([]);
  const [picked, setPicked] = useState<Person[]>([]);
  const [sent, setSent] = useState<{ status: string; person: Person }[]>([]);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!db || !postId) return;
    void db.from('post_collaborators').select(`status,person:profiles!post_collaborators_user_id_fkey(${PROFILE})`).eq('post_id', postId)
      .then(({ data, error }) => { setSent((data ?? []) as any); if (error) setNote(error.message); });
  }, [db, postId]);
  useEffect(() => {
    const term = text.replace(/^@/, '').trim();
    if (!db || !term) { setFound([]); setNote(''); return; }
    let live = true;
    setNote('Searching…');
    const timer = setTimeout(async () => {
      const { data: auth } = await db.auth.getUser();
      const { data, error } = await db.from('profiles').select(PROFILE)
        .ilike('username', `${term.replace(/_/g, '\\_')}%`).neq('id', auth.user?.id ?? '').limit(6);
      if (!live) return;
      setFound((data ?? []) as Person[]);
      setNote(error ? error.message : data?.length ? '' : 'No users found.');
    }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [db, text]);
  if (!db) return null;
  const full = picked.length + sent.filter(item => item.status !== 'rejected').length >= 3;
  const update = (next: Person[]) => { setPicked(next); onChange?.(next.map(person => person.id).join(',')); };
  const remove = async (id: string) => {
    const { error } = await db.from('post_collaborators').delete().eq('post_id', postId!).eq('user_id', id);
    if (error) setNote(error.message); else setSent(list => list.filter(item => item.person.id !== id));
  };
  const row = (person: Person, action: string, run: () => void, status = '') => <div className="collab-row" key={person.id}>
    <Face db={db} person={person} /><span style={{ flex: 1 }}><strong>{person.username}</strong><br /><small>{person.name}{status && ` (${status})`}</small></span>
    <button type="button" className="button button-outline button-small" onClick={run}>{action}</button>
  </div>;
  return <div className="stack">
    <strong>Invite collaborators (up to 3)</strong>
    <input type="hidden" name="collab_ids" value={picked.map(person => person.id).join(',')} />
    {sent.map(item => row(item.person, 'Remove', () => void remove(item.person.id), item.status))}
    {picked.map(person => row(person, 'Remove', () => update(picked.filter(other => other.id !== person.id)), 'invite on publish'))}
    {!full && <input className="app-form-control" aria-label="Search collaborators by username" placeholder="Search username" value={text}
      onChange={event => setText(event.target.value)} onKeyDown={event => { if (event.key === 'Enter') event.preventDefault(); }} />}
    {note && <small role="status">{note}</small>}
    {!full && found.filter(person => ![...picked, ...sent.map(item => item.person)].some(other => other.id === person.id))
      .map(person => row(person, 'Invite', () => { update([...picked, person]); setText(''); }))}
    <style>{css}</style>
  </div>;
}

// cached so avatars and names appear at once when scrolling back to a post
const coauthors = new Map<string, { at: number; people: Person[]; load?: Promise<Person[]> }>();
function loadCoauthors(db: SupabaseClient, postId: string) {
  const hit = coauthors.get(postId);
  if (hit?.load && Date.now() - hit.at < 30000) return hit.load;
  const load = Promise.resolve(db.from('post_collaborators').select(`person:profiles!post_collaborators_user_id_fkey(${PROFILE})`)
    .eq('post_id', postId).eq('status', 'accepted')).then(({ data, error }) => {
      if (error) { console.error(error.message); coauthors.delete(postId); return []; }
      const people = ((data ?? []) as any[]).map(row => row.person as Person).filter(Boolean);
      coauthors.set(postId, { at: Date.now(), people, load });
      return people;
    });
  coauthors.set(postId, { at: Date.now(), people: hit?.people ?? [], load });
  return load;
}

export function CollabLine({ db, postId, onProfile, owner, renderAvatar, children }: {
  db: SupabaseClient | null; postId: string; onProfile: (id: string) => void; owner: Person;
  renderAvatar: (name: string, src: string | null) => ReactNode; children: ReactNode;
}) {
  const [state, setState] = useState({ postId, people: coauthors.get(postId)?.people ?? [] });
  useEffect(() => {
    if (!db) return;
    let live = true;
    void loadCoauthors(db, postId).then(people => { if (live) setState({ postId, people }); });
    return () => { live = false; };
  }, [db, postId]);
  const people = state.postId === postId ? state.people : [];
  if (!people.length) return <>{children}</>;
  const all = [owner, ...people];
  const open = (id: string) => (event: { stopPropagation: () => void }) => { event.stopPropagation(); onProfile(id); };
  return <div className="collab-head">
    <span className="collab-stack">{all.map(person => <button type="button" className="collab-link" key={person.id}
      aria-label={`Open ${person.username}'s profile`} onClick={open(person.id)}>{renderAvatar(person.name || person.username, person.avatar_url)}</button>)}</span>
    <span className="collab-names">{all.map((person, index) => <span key={person.id}>
      {index > 0 && (index === all.length - 1 ? ' and ' : ', ')}
      <button type="button" className="collab-link" onClick={open(person.id)}><strong>{person.username || person.name}</strong></button>
    </span>)}</span>
    <style>{css}</style>
  </div>;
}

export function CollabInvites({ db, userId }: { db: SupabaseClient | null; userId: string }) {
  const [invites, setInvites] = useState<any[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  useEffect(() => {
    if (!db) return;
    void db.from('post_collaborators').select('post_id,status,post:posts(content,author:profiles!posts_owner_fkey(username))')
      .eq('user_id', userId).limit(20).then(({ data, error }) => { setInvites(data ?? []); setError(error?.message ?? ''); });
  }, [db, userId]);
  const answer = async (postId: string, status: 'accepted' | 'rejected') => {
    setBusy(postId);
    const { error } = await db!.from('post_collaborators').update({ status }).eq('post_id', postId).eq('user_id', userId);
    if (error) setError(error.message);
    else setInvites(list => (list ?? []).map(item => item.post_id === postId ? { ...item, status } : item));
    setBusy('');
  };
  return <>
    {!invites && <p className="muted small">Loading collab invites…</p>}
    {error && <p role="alert">{error}</p>}
    {invites?.map(item => <div className="collab-row" key={item.post_id}>
      <span style={{ flex: 1 }}><strong>{item.post?.author?.username ?? 'A member'}</strong> collab: {item.post?.content?.slice(0, 60)}</span>
      {item.status === 'pending' ? <>
        <button type="button" className="button button-small" disabled={busy === item.post_id} onClick={() => answer(item.post_id, 'accepted')}>Accept</button>
        <button type="button" className="button button-outline button-small" disabled={busy === item.post_id} onClick={() => answer(item.post_id, 'rejected')}>Reject</button>
      </> : <small className="muted">{item.status}</small>}
    </div>)}
    <style>{css}</style>
  </>;
}

export function DailyLimit({ db, kind, refresh }: { db: SupabaseClient | null; kind: 'follow' | 'media_post'; refresh?: unknown }) {
  const [used, setUsed] = useState<number | null>(null);
  useEffect(() => {
    if (!db) return;
    let live = true;
    void db.rpc('my_activity_limits').then(({ data, error }) => { if (live && !error) setUsed(Number((data as any)?.[kind] ?? 0)); });
    return () => { live = false; };
  }, [db, kind, refresh]);
  if (used === null) return null;
  const max = kind === 'follow' ? 10 : 3;
  const left = Math.max(0, max - used);
  return <p className="muted small" role="status">
    {kind === 'follow' ? `Daily follows: ${used}/${max} used. ${left} remaining.`
      : `Image/Video Posts: ${used}/${max} used. ${left ? `${left} image/video post${left > 1 ? 's' : ''} remaining in your 24-hour allowance.`
        : "You've reached your daily image/video posting limit. You can publish another image or video when your allowance resets."}`}
  </p>;
}
