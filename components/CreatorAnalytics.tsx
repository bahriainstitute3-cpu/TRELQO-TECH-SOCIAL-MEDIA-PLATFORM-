'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type MetricDay = { day: string; total_followers: number; followers_gained: number; followers_lost: number; net_follower_growth: number; published_posts: number; reel_posts: number; photo_posts: number; content_views: number; video_views: number; likes: number; comments: number; reposts: number; saves: number; profile_views: number };
export type CreatorContent = {
  id: string; owner: string; content: string; media_url: string | null; media_urls: string[] | null;
  thumbnail_url: string | null; media_type: 'image' | 'video'; created_at: string;
  view_count: number; like_count: number; visibility?: 'public' | 'private' | 'only_me';
  allow_download?: boolean; allow_comments?: boolean; allow_sharing?: boolean; allow_repost?: boolean;
  hide_like_count?: boolean; location?: string; alt_text?: string;
};

export function CreatorAnalytics({ db, userId, onEditContent, onOpenContent, onDeleteContent }: {
  db: SupabaseClient;
  userId: string;
  onEditContent: (post: CreatorContent) => void;
  onOpenContent: (post: CreatorContent) => void;
  onDeleteContent: (post: CreatorContent) => Promise<boolean>;
}) {
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState<MetricDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [content, setContent] = useState<CreatorContent[]>([]);
  const [contentLoading, setContentLoading] = useState(true);
  const [contentError, setContentError] = useState('');
  const [contentFilter, setContentFilter] = useState<'all' | 'video' | 'image'>('all');
  const [deletingId, setDeletingId] = useState('');
  const [openMenuId, setOpenMenuId] = useState('');
  const [contentActionError, setContentActionError] = useState('');
  const actionMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openMenuId) return;
    const closeOutside = (event: PointerEvent) => {
      if (!actionMenuRef.current?.contains(event.target as Node)) setOpenMenuId('');
    };
    const closeEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpenMenuId(''); };
    window.addEventListener('pointerdown', closeOutside);
    window.addEventListener('keydown', closeEscape);
    return () => {
      window.removeEventListener('pointerdown', closeOutside);
      window.removeEventListener('keydown', closeEscape);
    };
  }, [openMenuId]);

  useEffect(() => {
    let live = true;
    setLoading(true);
    setError('');
    void db.rpc('get_creator_analytics', { day_count: days }).then(({ data, error: rpcError }) => {
      if (!live) return;
      if (rpcError) setError(rpcError.message);
      else setRows((data ?? []) as MetricDay[]);
      setLoading(false);
    });
    return () => { live = false; };
  }, [db, days]);

  const loadContent = useCallback(async () => {
    setContentLoading(true);
    setContentError('');
    const pageSize = 500;
    const allRows: Omit<CreatorContent, 'like_count'>[] = [];
    for (let from = 0; ; from += pageSize) {
      const { data, error: queryError } = await db.from('posts')
        .select('id,owner,content,media_url,media_urls,thumbnail_url,media_type,created_at,view_count,visibility,allow_download,allow_comments,allow_sharing,allow_repost,hide_like_count,location,alt_text')
        .eq('owner', userId).order('created_at', { ascending: false }).order('id', { ascending: false })
        .range(from, from + pageSize - 1);
      if (queryError) {
        setContentError(queryError.message);
        setContentLoading(false);
        return;
      }
      const page = (data ?? []) as Omit<CreatorContent, 'like_count'>[];
      allRows.push(...page);
      if (page.length < pageSize) break;
    }
    if (!allRows.length) {
      setContent([]);
      setContentLoading(false);
      return;
    }
    const likeCounts = new Map<string, number>();
    for (let from = 0; from < allRows.length; from += 500) {
      const ids = allRows.slice(from, from + 500).map(post => post.id);
      const { data, error: likesError } = await db.rpc('get_post_like_counts', { p_post_ids: ids });
      if (likesError) {
        setContentError(`Could not load content likes: ${likesError.message}`);
        setContentLoading(false);
        return;
      }
      ((data ?? []) as { post_id: string; like_count: number | string }[])
        .forEach(item => likeCounts.set(item.post_id, Number(item.like_count)));
    }
    setContent(allRows.map(post => ({ ...post, like_count: likeCounts.get(post.id) ?? 0 })));
    setContentLoading(false);
  }, [db, userId]);

  useEffect(() => {
    void loadContent();
    const refresh = () => { void loadContent(); };
    window.addEventListener('trelqo:post-updated', refresh);
    window.addEventListener('trelqo:post-deleted', refresh);
    return () => {
      window.removeEventListener('trelqo:post-updated', refresh);
      window.removeEventListener('trelqo:post-deleted', refresh);
    };
  }, [loadContent]);

  const totals = useMemo(() => rows.reduce((sum, row) => ({
    posts: sum.posts + Number(row.published_posts), reels: sum.reels + Number(row.reel_posts), photos: sum.photos + Number(row.photo_posts),
    followers: Math.max(sum.followers, Number(row.total_followers)), gained: sum.gained + Number(row.followers_gained), lost: sum.lost + Number(row.followers_lost),
    views: sum.views + Number(row.content_views), videoViews: sum.videoViews + Number(row.video_views), likes: Math.max(sum.likes, Number(row.likes)), comments: Math.max(sum.comments, Number(row.comments)), reposts: Math.max(sum.reposts, Number(row.reposts)), saves: Math.max(sum.saves, Number(row.saves)),
    profileViews: sum.profileViews + Number(row.profile_views),
  }), { posts: 0, reels: 0, photos: 0, followers: 0, gained: 0, lost: 0, views: 0, videoViews: 0, likes: 0, comments: 0, reposts: 0, saves: 0, profileViews: 0 }), [rows]);
  const filteredContent = content.filter(post => contentFilter === 'all' || (contentFilter === 'video' ? post.media_type === 'video' : post.media_type !== 'video'));

  async function deleteContent(post: CreatorContent) {
    if (deletingId || post.owner !== userId) return;
    setDeletingId(post.id);
    setContentActionError('');
    try {
      if (await onDeleteContent(post)) setContent(current => current.filter(item => item.id !== post.id));
    } catch (error) {
      setContentActionError(error instanceof Error ? error.message : 'Could not delete this post. Try again.');
    } finally {
      setDeletingId('');
    }
  }

  return <section className="stack creator-analytics">
    <div className="card row creator-analytics-heading"><div className="grow"><h2>Creator analytics</h2><p className="muted">Results from your published content and profile activity.</p></div><label className="field-label">Period<select value={days} onChange={event => setDays(Number(event.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select></label></div>
    {loading ? <div className="card muted">Loading your analytics…</div> : error ? <div className="card status-message" role="alert">Analytics could not be loaded: {error}</div> : <>
      <div className="kpi-grid"><article className="kpi-card"><span>Total followers</span><strong>{totals.followers.toLocaleString()}</strong></article><article className="kpi-card"><span>Followers gained</span><strong>{totals.gained.toLocaleString()}</strong></article><article className="kpi-card"><span>Followers lost</span><strong>{totals.lost.toLocaleString()}</strong></article><article className="kpi-card"><span>Net follower growth</span><strong>{(totals.gained - totals.lost).toLocaleString()}</strong><small>Tracked since analytics rollout</small></article><article className="kpi-card"><span>Published posts</span><strong>{totals.posts}</strong></article><article className="kpi-card"><span>Reels</span><strong>{totals.reels}</strong></article><article className="kpi-card"><span>Photo posts</span><strong>{totals.photos}</strong></article><article className="kpi-card"><span>Content views</span><strong>{totals.views.toLocaleString()}</strong><small>Lifetime views on posts published in this period</small></article><article className="kpi-card"><span>Video views</span><strong>{totals.videoViews.toLocaleString()}</strong></article><article className="kpi-card"><span>Likes</span><strong>{totals.likes.toLocaleString()}</strong></article><article className="kpi-card"><span>Comments</span><strong>{totals.comments.toLocaleString()}</strong></article><article className="kpi-card"><span>Reposts</span><strong>{totals.reposts.toLocaleString()}</strong></article><article className="kpi-card"><span>Saves</span><strong>{totals.saves.toLocaleString()}</strong></article><article className="kpi-card"><span>Profile views</span><strong>{totals.profileViews.toLocaleString()}</strong><small>Unique viewers per day</small></article></div>
      <div className="card stack"><h3>Audience growth</h3><p className="muted small">Daily follower changes collected since analytics rollout.</p><div className="creator-growth-chart" role="img" aria-label={`Follower growth by day over the selected ${days}-day period`}>{rows.map(row => { const max = Math.max(1, ...rows.map(day => Math.max(Number(day.followers_gained), Number(day.followers_lost)))); const gained = Number(row.followers_gained); const lost = Number(row.followers_lost); return <span className="creator-growth-column" key={row.day} title={`${row.day}: +${gained} gained, ${lost} lost`}><i className="creator-growth-gained" style={{ height: `${Math.max(gained ? 3 : 0, gained / max * 100)}%` }} /><i className="creator-growth-lost" style={{ height: `${Math.max(lost ? 3 : 0, lost / max * 100)}%` }} /></span>; })}</div><div className="row"><span className="muted tiny">Earlier</span><span className="muted tiny">Recent</span></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Followers gained</th><th>Followers lost</th><th>Posts</th><th>Reels</th><th>Photos</th><th>Profile views</th></tr></thead><tbody>{rows.map(row => <tr key={row.day}><td>{new Date(`${row.day}T12:00:00Z`).toLocaleDateString()}</td><td>{row.followers_gained}</td><td>{row.followers_lost}</td><td>{row.published_posts}</td><td>{row.reel_posts}</td><td>{row.photo_posts}</td><td>{row.profile_views}</td></tr>)}</tbody></table></div><p className="muted tiny">Views, likes, and comments are lifetime totals on posts published within the selected period. Impression history, story viewer history, and engagement timestamps are not collected, so reach, impressions, and a time-window engagement rate are unavailable.</p></div>
    </>}
    <div className="card stack creator-content-panel">
      <div className="creator-content-heading"><div><h3>Your content</h3><p className="muted small">All your published posts and videos, with their current views and likes.</p></div><label className="field-label">Show<select value={contentFilter} onChange={event => setContentFilter(event.target.value as 'all' | 'video' | 'image')}><option value="all">All content</option><option value="video">Videos</option><option value="image">Photo posts</option></select></label></div>
      {contentActionError && <p className="status-message" role="alert">{contentActionError}</p>}
      {contentLoading ? <p className="muted">Loading your posts and videos…</p> : contentError ? <p className="status-message" role="alert">Your content could not be loaded: {contentError}</p> : filteredContent.length === 0 ? <p className="muted">{content.length ? 'No content matches this filter.' : 'You have not published any posts or videos yet.'}</p> : <div className="creator-content-list">{filteredContent.map(post => {
        const preview = post.thumbnail_url || post.media_url || post.media_urls?.[0] || '';
        return <article className="creator-content-item" key={post.id}>
          <button type="button" className="creator-content-open" onClick={() => onOpenContent(post)} aria-label={`Open ${post.media_type === 'video' ? 'reel' : 'post'}: ${post.content || 'No caption'}`}>
            {preview ? <img className="creator-content-preview" src={preview} alt={post.alt_text || (post.media_type === 'video' ? 'Video thumbnail' : 'Post media')} /> : <div className="creator-content-preview creator-content-placeholder">{post.media_type === 'video' ? 'Video' : 'Post'}</div>}
            <div className="creator-content-copy"><div className="creator-content-meta"><span>{post.media_type === 'video' ? 'Video' : 'Photo post'}</span><span>{new Date(post.created_at).toLocaleDateString()}</span><span>{post.visibility === 'only_me' ? 'Only me' : post.visibility === 'private' ? 'Followers' : 'Public'}</span></div><p>{post.content || 'No caption'}</p><div className="creator-content-stats"><span>{Number(post.view_count || 0).toLocaleString()} views</span><span>{Number(post.like_count || 0).toLocaleString()} likes</span><span>{post.media_type === 'video' ? 'Watch reel' : 'View post'}</span></div></div>
          </button>
          {post.owner === userId && <div className="creator-content-actions post-menu-wrap" ref={openMenuId === post.id ? actionMenuRef : undefined}>
            <button type="button" className="post-menu-trigger" aria-label={`${post.media_type === 'video' ? 'Reel' : 'Post'} options`} aria-haspopup="menu" aria-expanded={openMenuId === post.id} disabled={Boolean(deletingId)} onClick={() => { setContentActionError(''); setOpenMenuId(current => current === post.id ? '' : post.id); }}>
              {deletingId === post.id ? '…' : <span aria-hidden="true">•••</span>}
            </button>
            {openMenuId === post.id && <div className="post-context-menu" role="menu" aria-label={`${post.media_type === 'video' ? 'Reel' : 'Post'} actions`}>
              <button type="button" role="menuitem" onClick={() => { setOpenMenuId(''); if (post.owner === userId) onEditContent(post); }}>Edit {post.media_type === 'video' ? 'reel' : 'post'}</button>
              <button type="button" role="menuitem" className="post-menu-danger" disabled={Boolean(deletingId)} onClick={() => { setOpenMenuId(''); void deleteContent(post); }}>{deletingId === post.id ? 'Deleting…' : `Delete ${post.media_type === 'video' ? 'reel' : 'post'}`}</button>
            </div>}
          </div>}
        </article>;
      })}</div>}
    </div>
  </section>;
}
