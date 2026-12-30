'use client';

import { useEffect, useMemo, useState } from 'react';
import { Megaphone } from 'lucide-react';
import { CollabInvites } from './Social';
import type { SupabaseClient } from '@supabase/supabase-js';
import { StoredAvatar } from './StoredAvatar';
import { WebPushSettings } from './WebPushSettings';
import { getCachedSignedStorageUrl } from '../lib/signed-media';
import type { FollowRequestRecord, NotificationRecord } from '../lib/types';

type Props = {
  db: SupabaseClient | null;
  userId?: string;
  notifications: NotificationRecord[];
  profilesById?: Record<string, { name: string; username: string; avatar_url: string | null }>;
  followRequests: FollowRequestRecord[];
  followingIds?: string[];
  onFollowBack?: (id: string) => void;
  onMarkRead: (id: string) => void;
  onMarkAllRead: () => void;
  onRespondFollowRequest: (requesterId: string, accept: boolean) => void;
  onOpenTarget: (notif: NotificationRecord) => void;
  onDelete?: (id: string) => void;
  onLoadOlder?: () => void;
};

type DisplayItem = { notification: NotificationRecord; grouped: NotificationRecord[]; actorIds: string[] };

function shortTime(value: string) {
  const elapsed = Math.max(0, Date.now() - new Date(value).getTime());
  const minutes = Math.floor(elapsed / 60_000);
  if (minutes < 1) return 'now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d`;
  return `${Math.floor(days / 7)}w`;
}

function dateGroup(value: string) {
  const now = new Date();
  const date = new Date(value);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  if (date.getTime() >= today) return 'Today';
  if (date.getTime() >= today - 6 * 86_400_000) return 'This week';
  return 'Earlier';
}

export function NotificationsSection({
  db, userId, notifications, profilesById = {}, followRequests, followingIds = [], onFollowBack,
  onMarkRead, onMarkAllRead, onRespondFollowRequest, onOpenTarget, onDelete, onLoadOlder,
}: Props) {
  const [filter, setFilter] = useState<'all' | 'follows' | 'engagement' | 'announcements'>('all');
  const [thumbnails, setThumbnails] = useState<Record<string, string>>({});
  const unreadCount = notifications.filter(item => !item.is_read).length;

  const visibleNotifications = useMemo(() => notifications.filter(notification => {
    if (filter === 'follows') return ['new_follower', 'follow_request', 'follow_accepted'].includes(notification.kind);
    if (filter === 'engagement') return ['post_like', 'post_comment', 'comment_reply'].includes(notification.kind);
    if (filter === 'announcements') return notification.kind === 'announcement';
    return true;
  }), [filter, notifications]);

  const displayItems = useMemo(() => {
    const result: DisplayItem[] = [];
    const likeGroups = new Map<string, DisplayItem>();
    for (const notification of visibleNotifications) {
      if (notification.kind === 'post_like' && notification.target_id) {
        const key = notification.target_id;
        const existing = likeGroups.get(key);
        if (existing) {
          existing.grouped.push(notification);
          if (notification.actor_id && !existing.actorIds.includes(notification.actor_id)) existing.actorIds.push(notification.actor_id);
        } else {
          const item = { notification, grouped: [notification], actorIds: notification.actor_id ? [notification.actor_id] : [] };
          likeGroups.set(key, item);
          result.push(item);
        }
      } else result.push({ notification, grouped: [notification], actorIds: notification.actor_id ? [notification.actor_id] : [] });
    }
    return result;
  }, [visibleNotifications]);

  useEffect(() => {
    if (!db) return;
    const ids = [...new Set(displayItems.filter(item => ['post_like', 'post_comment', 'comment_reply'].includes(item.notification.kind))
      .map(item => item.notification.target_id).filter(Boolean))];
    if (!ids.length) { setThumbnails({}); return; }
    let active = true;
    void (async () => {
      const { data } = await db.from('posts').select('id,thumbnail_url,media_url').in('id', ids);
      if (!active) return;
      const next: Record<string, string> = {};
      for (const post of (data ?? []) as { id: string; thumbnail_url: string | null; media_url: string | null }[]) {
        const source = post.thumbnail_url || post.media_url;
        if (!source) continue;
        const match = source.match(/\/storage\/v1\/object\/(?:public|sign)\/(posts|videos)\/(.+?)(?:\?.*)?$/);
        if (match) {
          const signed = await getCachedSignedStorageUrl(db, match[1], decodeURIComponent(match[2]));
          if (signed) next[post.id] = signed;
        } else next[post.id] = source;
      }
      if (active) setThumbnails(next);
    })();
    return () => { active = false; };
  }, [db, displayItems]);

  function activate(item: DisplayItem) {
    for (const notification of item.grouped) if (!notification.is_read) onMarkRead(notification.id);
    onOpenTarget(item.notification);
  }

  const groups = ['Today', 'This week', 'Earlier'].map(label => ({
    label,
    items: displayItems.filter(item => dateGroup(item.notification.created_at) === label),
  })).filter(group => group.items.length);

  return (
    <section className="notifications-page stack">
      <div className="notifications-heading row">
        <div className="grow"><h2>Notifications</h2><p className="muted small">{unreadCount} unread notifications</p></div>
        {unreadCount > 0 && <button type="button" className="button button-outline button-small" onClick={onMarkAllRead}>Mark all as read</button>}
      </div>

      {db && userId && <WebPushSettings db={db} userId={userId} />}
      {db && userId && <CollabInvites db={db} userId={userId} />}

      <div className="activity-filters" role="tablist" aria-label="Activity filters">
        {([['all', 'All activity'], ['follows', 'Follows'], ['engagement', 'Likes & comments'], ['announcements', 'Announcements']] as const).map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={filter === key} className={filter === key ? 'activity-filter-active' : ''} onClick={() => setFilter(key)}>{label}</button>
        ))}
      </div>

      {followRequests.length > 0 && <div className="card notifications-requests">
        <h3>Follow Requests ({followRequests.length})</h3>
        {followRequests.map(req => <div className="notifications-request-row" key={req.requester}>
          <div className="grow"><strong>{req.requester_name ?? 'Member'}</strong>{req.requester_username && <span className="muted small"> @{req.requester_username}</span>}</div>
          <button type="button" className="button button-small" onClick={() => onRespondFollowRequest(req.requester, true)}>Accept</button>
          <button type="button" className="button button-outline button-small" onClick={() => onRespondFollowRequest(req.requester, false)}>Reject</button>
        </div>)}
      </div>}

      {!displayItems.length ? <div className="card empty-state"><h2>{notifications.length ? 'No activity in this filter' : 'You’re all caught up'}</h2><p className="muted">{notifications.length ? 'Try another activity filter.' : 'New follows, likes, comments, and messages will appear here.'}</p></div> : (
        <div className="notifications-feed">
          {groups.map(group => <section className="notifications-group" key={group.label}>
            <h3>{group.label}</h3>
            {group.items.map(item => {
              const n = item.notification;
              if (n.kind === 'announcement') return <div className={`announcement-item ${n.is_read ? '' : 'unread'}`} key={n.id}>
                <span className="announcement-icon" aria-hidden="true">{n.image_url ? <img src={n.image_url} alt="" loading="lazy" /> : <Megaphone size={20} />}</span>
                <div>
                  <button type="button" className="notification-main" onClick={() => activate(item)}><span className="notification-copy"><strong>{n.title}</strong><p>{n.body}</p><span className="notification-time">{new Date(n.created_at).toLocaleString()} · {n.is_read ? 'Read' : 'Unread'}</span></span></button>
                  <div className="ap-actions">
                    {n.action_label && <button type="button" className="button button-small" onClick={() => activate(item)}>{n.action_label}</button>}
                    {!n.is_read && <button type="button" className="text-button" onClick={() => onMarkRead(n.id)}>Mark as read</button>}
                    {onDelete && <button type="button" className="text-button danger" onClick={() => onDelete(n.id)}>Delete</button>}
                  </div>
                </div>
              </div>;
              const actor = n.actor_id ? profilesById[n.actor_id] : undefined;
              const firstName = actor?.name?.trim() || n.title || 'Member';
              const title = n.kind === 'post_like' && item.actorIds.length > 1
                ? `${firstName} and ${item.actorIds.length - 1} ${item.actorIds.length === 2 ? 'other' : 'others'} liked your post`
                : n.kind === 'new_follower' ? `${firstName} started following you`
                : n.kind === 'post_comment' ? `${firstName} commented on your post`
                : n.kind === 'comment_reply' ? `${firstName} replied to your comment`
                : n.title;
              const canFollowBack = n.kind === 'new_follower' && n.actor_id && !followingIds.includes(n.actor_id);
              const preview = n.target_type === 'post' ? thumbnails[n.target_id] : undefined;
              return <div className={`notification-item ${n.is_read ? '' : 'notification-item-unread'}`} key={n.id}>
                <button type="button" className="notification-main" onClick={() => activate(item)} aria-label={`${title}, ${shortTime(n.created_at)}`}>
                  {n.actor_id && db ? <StoredAvatar db={db} src={actor?.avatar_url ?? null} name={firstName} className="notification-avatar" /> : <span className="notification-avatar">{firstName.slice(0, 1).toUpperCase()}</span>}
                  <span className="notification-copy"><span className="notification-line"><strong>{title}</strong>{n.body && !['new_follower', 'post_like', 'post_comment', 'comment_reply'].includes(n.kind) ? ` ${n.body}` : ''}</span><span className="notification-time">{shortTime(n.created_at)}</span></span>
                </button>
                {canFollowBack && onFollowBack ? <button type="button" className="button button-small notification-follow-back" onClick={() => onFollowBack(n.actor_id!)}>Follow back</button>
                  : preview ? <button type="button" className="notification-thumbnail" onClick={() => activate(item)} aria-label="Open related post"><img src={preview} alt="" loading="lazy" decoding="async" /></button> : null}
                {!n.is_read && <span className="notification-unread-dot" aria-label="Unread" />}
                {onDelete && <button type="button" className="text-button danger" aria-label="Delete notification" onClick={() => item.grouped.forEach(row => onDelete(row.id))}>✕</button>}
              </div>;
            })}
          </section>)}
        </div>
      )}
      {onLoadOlder && <button type="button" className="button button-outline button-small" onClick={onLoadOlder}>Load older notifications</button>}
    </section>
  );
}
