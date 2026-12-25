'use client';

import { useEffect, useMemo, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type MetricDay = { day: string; total_followers: number; followers_gained: number; followers_lost: number; net_follower_growth: number; published_posts: number; reel_posts: number; photo_posts: number; content_views: number; video_views: number; likes: number; comments: number; reposts: number; saves: number; profile_views: number };

export function CreatorAnalytics({ db }: { db: SupabaseClient }) {
  const [days, setDays] = useState(30);
  const [rows, setRows] = useState<MetricDay[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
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

  const totals = useMemo(() => rows.reduce((sum, row) => ({
    posts: sum.posts + Number(row.published_posts), reels: sum.reels + Number(row.reel_posts), photos: sum.photos + Number(row.photo_posts),
    followers: Math.max(sum.followers, Number(row.total_followers)), gained: sum.gained + Number(row.followers_gained), lost: sum.lost + Number(row.followers_lost),
    views: sum.views + Number(row.content_views), videoViews: sum.videoViews + Number(row.video_views), likes: Math.max(sum.likes, Number(row.likes)), comments: Math.max(sum.comments, Number(row.comments)), reposts: Math.max(sum.reposts, Number(row.reposts)), saves: Math.max(sum.saves, Number(row.saves)),
    profileViews: sum.profileViews + Number(row.profile_views),
  }), { posts: 0, reels: 0, photos: 0, followers: 0, gained: 0, lost: 0, views: 0, videoViews: 0, likes: 0, comments: 0, reposts: 0, saves: 0, profileViews: 0 }), [rows]);

  return <section className="stack creator-analytics">
    <div className="card row creator-analytics-heading"><div className="grow"><h2>Creator analytics</h2><p className="muted">Results from your published content and profile activity.</p></div><label className="field-label">Period<select value={days} onChange={event => setDays(Number(event.target.value))}><option value={7}>Last 7 days</option><option value={30}>Last 30 days</option><option value={90}>Last 90 days</option></select></label></div>
    {loading ? <div className="card muted">Loading your analytics…</div> : error ? <div className="card status-message" role="alert">Analytics could not be loaded: {error}</div> : <>
      <div className="kpi-grid"><article className="kpi-card"><span>Total followers</span><strong>{totals.followers.toLocaleString()}</strong></article><article className="kpi-card"><span>Followers gained</span><strong>{totals.gained.toLocaleString()}</strong></article><article className="kpi-card"><span>Followers lost</span><strong>{totals.lost.toLocaleString()}</strong></article><article className="kpi-card"><span>Net follower growth</span><strong>{(totals.gained - totals.lost).toLocaleString()}</strong><small>Tracked since analytics rollout</small></article><article className="kpi-card"><span>Published posts</span><strong>{totals.posts}</strong></article><article className="kpi-card"><span>Reels</span><strong>{totals.reels}</strong></article><article className="kpi-card"><span>Photo posts</span><strong>{totals.photos}</strong></article><article className="kpi-card"><span>Content views</span><strong>{totals.views.toLocaleString()}</strong><small>Lifetime views on posts published in this period</small></article><article className="kpi-card"><span>Video views</span><strong>{totals.videoViews.toLocaleString()}</strong></article><article className="kpi-card"><span>Likes</span><strong>{totals.likes.toLocaleString()}</strong></article><article className="kpi-card"><span>Comments</span><strong>{totals.comments.toLocaleString()}</strong></article><article className="kpi-card"><span>Reposts</span><strong>{totals.reposts.toLocaleString()}</strong></article><article className="kpi-card"><span>Saves</span><strong>{totals.saves.toLocaleString()}</strong></article><article className="kpi-card"><span>Profile views</span><strong>{totals.profileViews.toLocaleString()}</strong><small>Unique viewers per day</small></article></div>
      <div className="card stack"><h3>Audience growth</h3><p className="muted small">Daily follower changes collected since analytics rollout.</p><div className="creator-growth-chart" role="img" aria-label={`Follower growth by day over the selected ${days}-day period`}>{rows.map(row => { const max = Math.max(1, ...rows.map(day => Math.max(Number(day.followers_gained), Number(day.followers_lost)))); const gained = Number(row.followers_gained); const lost = Number(row.followers_lost); return <span className="creator-growth-column" key={row.day} title={`${row.day}: +${gained} gained, ${lost} lost`}><i className="creator-growth-gained" style={{ height: `${Math.max(gained ? 3 : 0, gained / max * 100)}%` }} /><i className="creator-growth-lost" style={{ height: `${Math.max(lost ? 3 : 0, lost / max * 100)}%` }} /></span>; })}</div><div className="row"><span className="muted tiny">Earlier</span><span className="muted tiny">Recent</span></div><div className="table-wrap"><table className="data-table"><thead><tr><th>Date</th><th>Followers gained</th><th>Followers lost</th><th>Posts</th><th>Reels</th><th>Photos</th><th>Profile views</th></tr></thead><tbody>{rows.map(row => <tr key={row.day}><td>{new Date(`${row.day}T12:00:00Z`).toLocaleDateString()}</td><td>{row.followers_gained}</td><td>{row.followers_lost}</td><td>{row.published_posts}</td><td>{row.reel_posts}</td><td>{row.photo_posts}</td><td>{row.profile_views}</td></tr>)}</tbody></table></div><p className="muted tiny">Views, likes, and comments are lifetime totals on posts published within the selected period. Impression history, story viewer history, and engagement timestamps are not collected, so reach, impressions, and a time-window engagement rate are unavailable.</p></div>
    </>}
  </section>;
}
