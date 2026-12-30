'use client';

import './creator-analytics.css';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Key = 'views' | 'likes' | 'comments' | 'saves' | 'shares' | 'gained' | 'lost' | 'visits' | 'posts' | 'reels';
type Day = { day: string } & Record<Key, number>;
type Stat = { id: string; views: number; likes: number; comments: number; saves: number; shares: number; watchers: number; avg_watch: number | null; total_watch: number | null; completion: number | null; r25: number | null; r50: number | null; r75: number | null };
type Dashboard = { followers: number; daily: Day[]; content: Stat[] };
const TABS = ['Overview', 'Audience', 'Content', 'Reels'] as const;
const iso = (offset: number) => new Date(Date.now() - offset * 86400000).toISOString().slice(0, 10);
const rate = (item: Stat) => item.views ? (item.likes + item.comments + item.shares + item.saves) / item.views * 100 : null;
const percent = (value: number | null) => value === null ? '—' : `${value.toFixed(1)}%`;

function Chart({ title, rows, field, group }: { title: string; rows: Day[]; field: Key; group: 'day' | 'week' | 'month' }) {
  const buckets = new Map<string, number>();
  for (const row of rows) {
    const date = new Date(`${row.day}T00:00:00Z`);
    if (group === 'week') date.setUTCDate(date.getUTCDate() - (date.getUTCDay() + 6) % 7);
    const label = group === 'month' ? row.day.slice(0, 7) : date.toISOString().slice(0, 10);
    buckets.set(label, (buckets.get(label) ?? 0) + row[field]);
  }
  const entries = [...buckets];
  const max = Math.max(1, ...entries.map(entry => entry[1]));
  const [picked, setPicked] = useState('');
  return <div className="card stack"><h3>{title}</h3>
    <div className="ca-chart">{entries.map(([label, value]) => <button type="button" key={label} title={`${label}: ${value}`} aria-label={`${label}: ${value}`} onClick={() => setPicked(`${label}: ${value.toLocaleString()}`)} onPointerEnter={() => setPicked(`${label}: ${value.toLocaleString()}`)}><i style={{ height: `${value / max * 100}%` }} /></button>)}</div>
    <small className="muted">{picked || `${entries[0]?.[0] ?? ''} → ${entries[entries.length - 1]?.[0] ?? ''}`}</small>
  </div>;
}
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
  const [preset, setPreset] = useState('30');
  const [from, setFrom] = useState(iso(29));
  const [to, setTo] = useState(iso(0));
  const [data, setData] = useState<Dashboard | null>(null);
  const [tab, setTab] = useState<typeof TABS[number]>('Overview');
  const [group, setGroup] = useState<'day' | 'week' | 'month'>('day');
  const [sortBy, setSortBy] = useState<'views' | 'likes' | 'comments' | 'shares' | 'saves' | 'rate'>('views');
  const [detailId, setDetailId] = useState('');
  const [tick, setTick] = useState(0);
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
    setError('');
    void db.rpc('get_creator_dashboard', { p_from: from, p_to: to }).then(({ data: result, error: rpcError }) => {
      if (!live) return;
      if (rpcError) setError(rpcError.message);
      else setData(result as Dashboard);
      setLoading(false);
    });
    return () => { live = false; };
  }, [db, from, to, tick]);
  useEffect(() => { const timer = window.setInterval(() => setTick(value => value + 1), 60000); return () => window.clearInterval(timer); }, []);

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

  const daily = data?.daily ?? [];
  const rows = daily.slice(daily.length / 2);
  const before = daily.slice(0, daily.length / 2);
  const sum = (list: Day[], field: Key) => list.reduce((total, row) => total + row[field], 0);
  const stats = useMemo(() => new Map((data?.content ?? []).map(item => [item.id, item])), [data]);
  const score = (id: string) => { const item = stats.get(id); return item ? (sortBy === 'rate' ? rate(item) ?? -1 : item[sortBy]) : -1; };
  const filteredContent = content.filter(post => tab !== 'Reels' ? contentFilter === 'all' || (contentFilter === 'video' ? post.media_type === 'video' : post.media_type !== 'video') : post.media_type === 'video')
    .sort((left, right) => score(right.id) - score(left.id));

  function card(label: string, value: number, previous: number | null, field?: Key) {
    const change = previous ? (value - previous) / previous * 100 : null;
    const max = field ? Math.max(1, ...rows.map(row => row[field])) : 1;
    return <article className="kpi-card" key={label}><span>{label}</span><strong>{value.toLocaleString()}</strong>
      {previous !== null && <small className={change === null || change === 0 ? 'muted' : change > 0 ? 'ca-up' : 'ca-down'}>{change === null ? (value ? 'New this period' : 'No change') : `${change > 0 ? '▲' : change < 0 ? '▼' : ''} ${Math.abs(change).toFixed(1)}% vs previous`}</small>}
      {field && rows.length > 1 && <svg className="ca-spark" viewBox="0 0 100 24" preserveAspectRatio="none" aria-hidden="true"><polyline points={rows.map((row, index) => `${index / (rows.length - 1) * 100},${23 - row[field] / max * 22}`).join(' ')} /></svg>}
    </article>;
  }
  const metric = (label: string, field: Key) => card(label, sum(rows, field), sum(before, field), field);
  const chart = (title: string, field: Key) => <Chart title={title} rows={rows} field={field} group={group} />;
  const followersBefore = (data?.followers ?? 0) - sum(rows, 'gained') + sum(rows, 'lost');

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
    <div className="card row creator-analytics-heading ca-bar"><div className="grow"><h2>Creator analytics</h2><p className="muted">Dates are in UTC. Updates every minute.</p></div>
      <label className="field-label">Period<select value={preset} onChange={event => { const value = event.target.value; setPreset(value); if (value !== 'custom') { setFrom(iso(Number(value) - 1)); setTo(iso(0)); } }}><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="90">Last 90 days</option><option value="365">Last 12 months</option><option value="custom">Custom range</option></select></label>
      {preset === 'custom' && <><label className="field-label">From<input type="date" value={from} max={to} onChange={event => event.target.value && setFrom(event.target.value)} /></label><label className="field-label">To<input type="date" value={to} min={from} max={iso(0)} onChange={event => event.target.value && setTo(event.target.value)} /></label></>}
      <button type="button" className="button button-small" onClick={() => { setTick(value => value + 1); void loadContent(); }}>Refresh</button>
    </div>
    <div className="row ca-tabs" role="tablist">{TABS.map(name => <button type="button" role="tab" aria-selected={tab === name} className={tab === name ? 'active' : ''} key={name} onClick={() => { setTab(name); setDetailId(''); }}>{name}</button>)}
      {(tab === 'Overview' || tab === 'Audience') && <select aria-label="Group chart by" value={group} onChange={event => setGroup(event.target.value as 'day' | 'week' | 'month')}><option value="day">Daily</option><option value="week">Weekly</option><option value="month">Monthly</option></select>}</div>
    {error && <div className="card status-message" role="alert">Analytics could not be loaded: {error}</div>}
    {loading ? <div className="kpi-grid" aria-label="Loading">{[0, 1, 2, 3, 4, 5, 6, 7].map(index => <div className="kpi-card ca-skeleton" key={index} />)}</div> : data && tab === 'Overview' ? <>
      <div className="kpi-grid">{metric('Reel views', 'views')}{metric('Profile visits', 'visits')}{card('Total followers', data.followers, followersBefore)}{metric('New followers', 'gained')}{metric('Likes', 'likes')}{metric('Comments', 'comments')}{metric('Shares (in messages)', 'shares')}{metric('Saves', 'saves')}{metric('Published posts', 'posts')}{metric('Published reels', 'reels')}</div>
      <div className="ca-grid">{chart('Reel views', 'views')}{chart('Likes', 'likes')}{chart('Comments', 'comments')}{chart('Shares', 'shares')}</div>
    </> : data && tab === 'Audience' ? <>
      <div className="kpi-grid">{card('Total followers', data.followers, followersBefore)}{metric('New followers', 'gained')}{metric('Unfollows', 'lost')}{card('Net growth', sum(rows, 'gained') - sum(rows, 'lost'), null)}</div>
      <div className="ca-grid">{chart('New followers', 'gained')}{chart('Unfollows', 'lost')}</div>
      <p className="muted small">Age, gender and verified location are not collected, so demographics are not shown.</p>
    </> : null}
    {(tab === 'Content' || tab === 'Reels') && <div className="card stack creator-content-panel">
      <div className="creator-content-heading"><div><h3>{tab === 'Reels' ? 'Reels analytics' : 'Top performing content'}</h3><p className="muted small">Numbers are for the selected period. Engagement rate = (likes + comments + shares + saves) ÷ views × 100. Views are counted for reels only, once per viewer.</p></div>
        <label className="field-label">Sort by<select value={sortBy} onChange={event => setSortBy(event.target.value as typeof sortBy)}><option value="views">Views</option><option value="likes">Likes</option><option value="comments">Comments</option><option value="shares">Shares</option><option value="saves">Saves</option><option value="rate">Engagement rate</option></select></label>
        {tab === 'Content' && <label className="field-label">Show<select value={contentFilter} onChange={event => setContentFilter(event.target.value as 'all' | 'video' | 'image')}><option value="all">All content</option><option value="video">Videos</option><option value="image">Photo posts</option></select></label>}</div>
      {contentActionError && <p className="status-message" role="alert">{contentActionError}</p>}
      {contentLoading ? <p className="muted">Loading your posts and videos…</p> : contentError ? <p className="status-message" role="alert">Your content could not be loaded: {contentError}</p> : filteredContent.length === 0 ? <p className="muted">{content.length ? 'No content matches this filter.' : 'You have not published any posts or videos yet.'}</p> : <div className="creator-content-list">{filteredContent.map(post => {
        const preview = post.thumbnail_url || post.media_url || post.media_urls?.[0] || '';
        const item = stats.get(post.id);
        return <article className="creator-content-item" key={post.id}>
          <button type="button" className="creator-content-open" onClick={() => onOpenContent(post)} aria-label={`Open ${post.media_type === 'video' ? 'reel' : 'post'}: ${post.content || 'No caption'}`}>
            {preview ? <img className="creator-content-preview" src={preview} alt={post.alt_text || (post.media_type === 'video' ? 'Video thumbnail' : 'Post media')} /> : <div className="creator-content-preview creator-content-placeholder">{post.media_type === 'video' ? 'Video' : 'Post'}</div>}
            <div className="creator-content-copy"><div className="creator-content-meta"><span>{post.media_type === 'video' ? 'Video' : 'Photo post'}</span><span>{new Date(post.created_at).toLocaleDateString()}</span><span>{post.visibility === 'only_me' ? 'Only me' : post.visibility === 'private' ? 'Followers' : 'Public'}</span></div><p>{post.content || 'No caption'}</p><div className="creator-content-stats">{post.media_type === 'video' && <span>{item?.views ?? 0} views</span>}<span>{item?.likes ?? 0} likes</span><span>{item?.comments ?? 0} comments</span><span>{item?.shares ?? 0} shares</span><span>{item?.saves ?? 0} saves</span>{post.media_type === 'video' && <span>{percent(item ? rate(item) : null)} engagement</span>}</div></div>
          </button>
          {post.media_type === 'video' && <button type="button" className="text-button ca-more" aria-expanded={detailId === post.id} onClick={() => setDetailId(id => id === post.id ? '' : post.id)}>Analytics</button>}
          {detailId === post.id && <div className="ca-detail">{!item?.watchers ? <p className="muted">No watch data for this period.</p> : <>
            <div className="kpi-grid">{[['Viewers with watch data', item.watchers], ['Average watch time', `${item.avg_watch}s`], ['Total watch time', `${item.total_watch}s`], ['Completion rate', percent(item.completion)]].map(([label, value]) => <article className="kpi-card" key={label}><span>{label}</span><strong>{value}</strong></article>)}</div>
            <h4>Audience retention</h4>{([['25%', item.r25], ['50%', item.r50], ['75%', item.r75], ['End', item.completion]] as const).map(([label, value]) => <div className="ca-retention" key={label}><span>{label}</span><i><b style={{ width: `${value ?? 0}%` }} /></i><span>{percent(value)}</span></div>)}
            <p className="muted small">Watch time is the furthest point each viewer reached; replays are not added.</p></>}</div>}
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
    </div>}
  </section>;
}
