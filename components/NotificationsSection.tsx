'use client';

import { useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { StoredAvatar } from './StoredAvatar';

import type { FollowRequestRecord, NotificationRecord } from '../lib/types';

type Props = {
  db: SupabaseClient | null;
  notifications: NotificationRecord[];
  profilesById?: Record<string, { name: string; username: string; avatar_url: string | null }>;
  followRequests: FollowRequestRecord[];
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onRespondFollowRequest: (requesterId: string, accept: boolean) => void;
  onOpenTarget: (notif: NotificationRecord) => void;
};

export function NotificationsSection({
  db,
  notifications,
  profilesById = {},
  followRequests,
  onMarkRead,
  onMarkAllRead,
  onRespondFollowRequest,
  onOpenTarget,
}: Props) {
  const [filter, setFilter] = useState<'all' | 'follows' | 'engagement'>('all');
  const unreadCount = notifications.filter(n => !n.is_read).length;
  const visibleNotifications = notifications.filter(notification => {
    if (filter === 'follows') return ['new_follower', 'follow_request', 'follow_accepted'].includes(notification.kind);
    if (filter === 'engagement') return ['post_like', 'post_comment', 'comment_reply'].includes(notification.kind);
    return true;
  });

  return (
    <section className="stack">
      <div className="row">
        <div className="grow">
          <h2>Activity & Alerts</h2>
          <p className="muted small">{unreadCount} unread notifications</p>
        </div>
        {unreadCount > 0 && (
          <button type="button" className="button button-outline button-small" onClick={onMarkAllRead}>
            Mark all as read
          </button>
        )}
      </div>

      <div className="activity-filters" role="tablist" aria-label="Activity filters">
        {([['all', 'All activity'], ['follows', 'Follows'], ['engagement', 'Likes & comments']] as const).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={filter === key} className={filter === key ? 'activity-filter-active' : ''} onClick={() => setFilter(key)}>{label}</button>
        ))}
      </div>

      {followRequests.length > 0 && (
        <div className="card stack">
          <h3>Follow Requests ({followRequests.length})</h3>
          {followRequests.map(req => (
            <div className="row" key={req.requester} style={{ paddingTop: 8, borderTop: '1px solid var(--line)' }}>
              <div className="grow">
                <strong>{req.requester_name ?? 'Member'}</strong>
                {req.requester_username && <span className="muted small"> @{req.requester_username}</span>}
              </div>
              <button type="button" className="button button-small" onClick={() => onRespondFollowRequest(req.requester, true)}>Accept</button>
              <button type="button" className="button button-outline button-small" onClick={() => onRespondFollowRequest(req.requester, false)}>Reject</button>
            </div>
          ))}
        </div>
      )}

      <div className="card" style={{ padding: 0, overflow: 'hidden' }}>
        {!visibleNotifications.length ? (
          <div className="empty-state">
            <span className="empty-icon">◈</span>
            <h2>{notifications.length ? 'No activity in this filter' : 'You&apos;re all caught up'}</h2>
            <p className="muted">{notifications.length ? 'Try another activity filter.' : 'Followers, likes, comments, messages, orders, bookings, and applications will appear here in real time.'}</p>
          </div>
        ) : (
          visibleNotifications.map(n => (
            <div className={`notif-row ${n.is_read ? '' : 'unread'}`} key={n.id}>
              {!n.is_read && <span className="notif-dot" aria-hidden="true" />}
              {n.actor_id && <span className="notif-actor-avatar">{profilesById[n.actor_id]?.avatar_url && db
                ? <StoredAvatar db={db} src={profilesById[n.actor_id].avatar_url} name={profilesById[n.actor_id]?.name ?? n.title} />
                : (profilesById[n.actor_id]?.name ?? n.title).slice(0, 1).toUpperCase()}</span>}
              <div className="grow" style={{ cursor: n.target_type ? 'pointer' : 'default' }} onClick={() => { if (!n.is_read) onMarkRead(n.id); onOpenTarget(n); }}>
                <strong>{n.title}</strong>
                {n.actor_id && profilesById[n.actor_id]?.username && <p className="muted tiny" style={{ margin: '2px 0 0' }}>@{profilesById[n.actor_id].username}</p>}
                {n.body && <p className="muted small" style={{ margin: '3px 0 0' }}>{n.body}</p>}
                <span className="muted tiny">{new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(n.created_at))}</span>
              </div>
              {!n.is_read && (
                <button type="button" className="text-button" onClick={() => onMarkRead(n.id)}>Mark read</button>
              )}
            </div>
          ))
        )}
      </div>
    </section>
  );
}
