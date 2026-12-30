'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

export function PostPinItem({ db, postId, ownerId, userId }: { db: SupabaseClient; postId: string; ownerId: string; userId: string }) {
  const [pinned, setPinned] = useState<boolean | null>(null);
  const [admin, setAdmin] = useState(false);
  const own = ownerId === userId;
  useEffect(() => {
    void db.from('posts').select('pinned_at').eq('id', postId).maybeSingle().then(({ data }) => setPinned(Boolean(data?.pinned_at)));
    if (!own) void db.rpc('is_admin').then(({ data }) => setAdmin(data === true));
  }, [db, postId, own]);

  async function toggle() {
    const { error } = await db.rpc('set_post_pin', { p_post: postId, p_pinned: !pinned });
    if (error) { window.alert(error.message); return; }
    setPinned(!pinned);
    window.dispatchEvent(new Event('trelqo:pin'));
    window.alert(pinned ? 'Post unpinned.' : 'Post pinned to your profile.');
  }
  async function remove() {
    if (!window.confirm('Remove this post for everyone?')) return;
    const { error } = await db.from('posts').delete().eq('id', postId);
    if (error) window.alert(error.message); else window.location.reload();
  }
  return <>
    {(own || (admin && pinned)) && pinned !== null && <button type="button" role="menuitem" onClick={() => void toggle()}>{pinned ? 'Unpin from profile' : 'Pin to profile'}</button>}
    {!own && admin && <button type="button" role="menuitem" onClick={() => void remove()}>Remove post (admin)</button>}
  </>;
}
