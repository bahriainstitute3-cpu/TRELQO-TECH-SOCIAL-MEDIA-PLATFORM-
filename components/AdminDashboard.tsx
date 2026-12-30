'use client';

import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { VerifiedActivityAdmin } from './VerifiedActivityAdmin';
import { AdminScreenTime } from './AdminScreenTime';
import { ListingReviewAdmin } from './ListingReviewAdmin';
import { VerificationApplicationsAdmin } from './VerificationApplicationsAdmin';
import { AdminPerson } from './AdminPerson';
import { SupportCenter } from './SupportCenter';
import { RewardsAdminPanel } from './RewardsAdminPanel';
import { NewYearCountdownAdmin } from './NewYearCountdown';
import { AdminBroadcasts } from './AdminBroadcasts';
import { AdminPlatformSettings } from './AdminPlatformSettings';
import {
  ADMIN_EMAIL,
  AdminLogRecord,
  AdminOverview,
  ApplicationStatus,
  BookingStatus,
  JobApplicationRecord,
  OrderRecord,
  OrderStatus,
  ReportRecord,
  ServiceBookingRecord,
  safeHttpUrl,
} from '../lib/types';

type AdminUserRow = {
  id: string;
  username: string;
  name: string;
  role: string;
  account_status: 'active' | 'suspended' | 'deactivated' | 'pending_deletion';
  is_private: boolean;
  verification_badge: string | null;
  created_at: string;
  email: string;
  follower_count: number;
  following_count: number;
  post_count: number;
  content_views: number;
  like_count: number;
  last_active_at: string | null;
};

type AdminAdCampaign = {
  id: string;
  owner: string;
  title: string;
  content: string;
  media_url: string | null;
  media_type: 'image' | 'video' | null;
  audience: string;
  budget: number;
  spent: number;
  status: string;
  review_status: string;
  destination_url: string | null;
  placements: string[];
  rejection_reason: string | null;
};

type AdminTab = 'listings' | 'business' | 'overview' | 'users' | 'verified' | 'verification-applications' | 'screen-time' | 'orders' | 'bookings' | 'applications' | 'ads' | 'reports' | 'support' | 'logs' | 'rewards' | 'new-year-countdown' | 'notifications' | 'platform-settings';

type Props = {
  db: SupabaseClient;
  onNotify: (msg: string) => void;
  onOpenProfile: (userId: string) => void;
};

export function AdminDashboard({ db, onNotify, onOpenProfile }: Props) {
  const [verified, setVerified] = useState<boolean | null>(null);
  const [adminId, setAdminId] = useState('');
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [userStatusFilter, setUserStatusFilter] = useState('all');
  const [userVerifiedFilter, setUserVerifiedFilter] = useState('all');
  const [userPrivacyFilter, setUserPrivacyFilter] = useState('all');
  const [userSort, setUserSort] = useState('recent');
  const [userDescending, setUserDescending] = useState(true);
  const [userPage, setUserPage] = useState(0);
  const [userMinFollowers, setUserMinFollowers] = useState('');
  const [userMaxFollowers, setUserMaxFollowers] = useState('');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [bookings, setBookings] = useState<ServiceBookingRecord[]>([]);
  const [applications, setApplications] = useState<JobApplicationRecord[]>([]);
  const [adCampaigns, setAdCampaigns] = useState<AdminAdCampaign[]>([]);
  const [advertisers, setAdvertisers] = useState<{ id: string; name: string | null; username: string | null; avatar_url: string | null; email: string }[]>([]);
  useEffect(() => {
    void db.rpc('admin_ad_advertisers').then(({ data, error }) => { if (error) onNotify(error.message); else setAdvertisers(data ?? []); });
  }, [db, adCampaigns]);
  const [adAnalytics, setAdAnalytics] = useState<{ campaign_id: string; impressions: number; clicks: number; spent: number }[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [reportSearch, setReportSearch] = useState('');
  const [reportStatus, setReportStatus] = useState('open');
  const [detailUser, setDetailUser] = useState<AdminUserRow | null>(null);
  const [detailLogs, setDetailLogs] = useState<AdminLogRecord[]>([]);
  const [detailReports, setDetailReports] = useState<ReportRecord[]>([]);
  const [detailLoading, setDetailLoading] = useState(false);
  const [messageReports, setMessageReports] = useState<{ id: string; reason: string; reporter_id: string; reported_user_id: string; message_id: string | null; created_at: string }[]>([]);
  const [reviewedMessage, setReviewedMessage] = useState<{ report_id: string; message_id: string; sender_name: string; message_type: string; content: string; created_at: string } | null>(null);
  const [reviewingMessageId, setReviewingMessageId] = useState('');
  const [logs, setLogs] = useState<AdminLogRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [userLoadError, setUserLoadError] = useState('');
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function loadAllUsers() {
    const { data, error } = await db.rpc('admin_search_users', {
      search_text: userSearch.trim(), status_filter: userStatusFilter,
      verified_filter: userVerifiedFilter, privacy_filter: userPrivacyFilter,
      minimum_followers: userMinFollowers === '' ? null : Number(userMinFollowers),
      maximum_followers: userMaxFollowers === '' ? null : Number(userMaxFollowers),
      sort_key: userSort, descending: userDescending, page_limit: 50, page_offset: userPage * 50,
    });
    return { data: (data ?? null) as AdminUserRow[] | null, error };
  }

  async function verifyAndLoad() {
    setLoading(true);
    const { data: isAdmin, error } = await db.rpc('is_admin');
    if (error || !isAdmin) {
      setVerified(false);
      setLoading(false);
      return;
    }
    const { data: authData } = await db.auth.getUser();
    setAdminId(authData.user?.id ?? '');
    setVerified(true);
    const [ovRes, uRes, oRes, bRes, aRes, adRes, adAnalyticsRes, rRes, mrRes, lRes] = await Promise.all([
      db.rpc('admin_get_overview'),
      loadAllUsers(),
      db.from('orders').select('*, order_items(*)').order('created_at', { ascending: false }).limit(200),
      db.from('service_bookings').select('*, services_catalog(title)').order('created_at', { ascending: false }).limit(200),
      db.from('job_applications').select('*, jobs(title)').order('created_at', { ascending: false }).limit(200),
      db.from('ad_campaigns').select('*').order('created_at', { ascending: false }).limit(200),
      db.rpc('get_admin_ad_analytics'),
      db.from('reports').select('*').order('created_at', { ascending: false }).limit(200),
      db.from('message_reports').select('id,reason,reporter_id,reported_user_id,message_id,created_at').order('created_at', { ascending: false }).limit(100),
      db.from('admin_logs').select('*').order('created_at', { ascending: false }).limit(150),
    ]);

    if (ovRes.data) setOverview(ovRes.data as AdminOverview);
    if (uRes.error) {
      setUserLoadError(`Users could not be loaded: ${uRes.error.message}`);
      onNotify(`Users could not be loaded: ${uRes.error.message}`);
    } else {
      setUserLoadError('');
      setUsers(uRes.data ?? []);
    }
    if (oRes.data) setOrders((oRes.data as (OrderRecord & { order_items?: OrderRecord['items'] })[]).map(o => ({ ...o, items: o.order_items ?? [] })));
    if (bRes.data) setBookings((bRes.data as (ServiceBookingRecord & { services_catalog?: { title?: string } | null })[]).map(b => ({ ...b, service_title: b.services_catalog?.title ?? 'Service' })));
    if (aRes.data) setApplications((aRes.data as (JobApplicationRecord & { jobs?: { title?: string } | null })[]).map(a => ({ ...a, job_title: a.jobs?.title ?? 'Job' })));
    if (adRes.data) {
      const rows = adRes.data as AdminAdCampaign[];
      setAdCampaigns(rows);
      const paths = [...new Set(rows.flatMap(campaign => {
        const marker = '/storage/v1/object/public/trelqo-media/';
        const index = (campaign.media_url ?? '').indexOf(marker);
        if (index < 0) return [];
        try { return [decodeURIComponent(campaign.media_url!.slice(index + marker.length).split('?')[0])]; }
        catch { return [campaign.media_url!.slice(index + marker.length).split('?')[0]]; }
      }))];
      if (paths.length) void db.storage.from('trelqo-media').createSignedUrls(paths, 3600).then(({ data }) => {
        const signed = new Map((data ?? []).flatMap(item => item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : []));
        setAdCampaigns(current => current.map(campaign => {
          const marker = '/storage/v1/object/public/trelqo-media/';
          const index = (campaign.media_url ?? '').indexOf(marker);
          if (index < 0) return campaign;
          let path = campaign.media_url!.slice(index + marker.length).split('?')[0];
          try { path = decodeURIComponent(path); } catch { /* keep the raw storage path */ }
          return signed.has(path) ? { ...campaign, media_url: signed.get(path)! } : campaign;
        }));
      });
    }
    if (adAnalyticsRes.data) setAdAnalytics(adAnalyticsRes.data as { campaign_id: string; impressions: number; clicks: number; spent: number }[]);
    if (rRes.data) setReports(rRes.data as ReportRecord[]);
    if (mrRes.data) setMessageReports(mrRes.data as { id: string; reason: string; reporter_id: string; reported_user_id: string; message_id: string | null; created_at: string }[]);
    if (lRes.data) setLogs(lRes.data as AdminLogRecord[]);
    setLoading(false);
  }

  useEffect(() => {
    void verifyAndLoad();
  }, []);

  useEffect(() => {
  }, [verified, tab]);

  useEffect(() => {
    if (!verified || tab !== 'users') return;
    const timer = window.setTimeout(() => { void loadAllUsers().then(result => {
      if (result.error) {
        setUserLoadError(`User search failed: ${result.error.message}`);
        onNotify(`User search failed: ${result.error.message}`);
      } else {
        setUserLoadError('');
        setUsers(result.data ?? []);
      }
    }); }, 250);
    return () => window.clearTimeout(timer);
  }, [userSearch, userStatusFilter, userVerifiedFilter, userPrivacyFilter, userSort, userDescending, userPage, userMinFollowers, userMaxFollowers, verified, tab]);

  useEffect(() => {
    const scheduleRefresh = () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      refreshTimerRef.current = setTimeout(() => {
        refreshTimerRef.current = null;
        void verifyAndLoad();
      }, 500);
    };
    const channel = db.channel('trelqo-admin-dashboard-live')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_likes' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'post_comments' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reports' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reports' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'orders' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'service_bookings' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'job_applications' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ad_campaigns' }, scheduleRefresh)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'ad_reviews' }, scheduleRefresh)
      .subscribe();
    return () => {
      if (refreshTimerRef.current) clearTimeout(refreshTimerRef.current);
      void db.removeChannel(channel);
    };
  }, [db]);

  if (verified === null) return <div className="card"><p className="muted">Verifying administrator permissions on server…</p></div>;
  if (!verified) {
    return (
      <div className="card empty-state">
        <span className="empty-icon">🔒</span>
        <h2>Access Denied</h2>
        <p className="muted">The Admin Dashboard is strictly restricted by backend RBAC to the verified administrator account ({ADMIN_EMAIL}).</p>
      </div>
    );
  }

  async function toggleUserStatus(user: AdminUserRow) {
    const nextStatus = user.account_status === 'suspended' ? 'active' : 'suspended';
    if (!window.confirm(`${nextStatus === 'suspended' ? 'Suspend' : 'Restore'} @${user.username}? This changes the account's access.`)) return;
    const reason = window.prompt(`${nextStatus === 'suspended' ? 'Suspend' : 'Restore'} @${user.username}? Optional reason:`, '') ?? '';
    const { error } = await db.rpc('admin_set_user_access', { target_user: user.id, action: nextStatus === 'suspended' ? 'suspend' : 'restore', reason });
    if (error) onNotify(error.message);
    else {
      onNotify(`User @${user.username} is now ${nextStatus}.`);
      await verifyAndLoad();
    }
  }

  async function openUserDetails(user: AdminUserRow) {
    setDetailUser(user);
    setDetailLoading(true);
    const [history, reportsForUser] = await Promise.all([
      db.from('admin_logs').select('*').eq('target_id', user.id).order('created_at', { ascending: false }).limit(30),
      db.from('reports').select('*').eq('reported_user_id', user.id).order('created_at', { ascending: false }).limit(30),
    ]);
    if (history.error || reportsForUser.error) onNotify(history.error?.message ?? reportsForUser.error?.message ?? 'Could not load account history.');
    setDetailLogs((history.data ?? []) as AdminLogRecord[]);
    setDetailReports((reportsForUser.data ?? []) as ReportRecord[]);
    setDetailLoading(false);
  }

  async function updateOrder(orderId: string, status: OrderStatus) {
    const { error } = await db.rpc('admin_update_order_status', { target_order: orderId, new_status: status });
    if (error) onNotify(error.message);
    else {
      onNotify(`Order status updated to ${status}.`);
      await verifyAndLoad();
    }
  }

  async function updateBooking(bookingId: string, status: BookingStatus) {
    const note = window.prompt(`Add optional note for "${status}":`, '') ?? '';
    const { error } = await db.rpc('admin_update_booking', { target_booking: bookingId, new_status: status, note });
    if (error) onNotify(error.message);
    else {
      onNotify(`Booking marked ${status}.`);
      await verifyAndLoad();
    }
  }

  async function updateApplication(appId: string, status: ApplicationStatus) {
    const note = window.prompt(`Add optional note for candidate (${status}):`, '') ?? '';
    const { error } = await db.rpc('admin_update_application_status', { target_application: appId, new_status: status, note });
    if (error) onNotify(error.message);
    else {
      onNotify(`Application updated to ${status}.`);
      await verifyAndLoad();
    }
  }

  async function reviewAdCampaign(campaign: AdminAdCampaign, decision: 'approved' | 'rejected' | 'suspended' | 'changes_requested' | 'stopped') {
    const reason = decision === 'approved' ? '' : window.prompt(`${{ rejected: 'Rejection', suspended: 'Pause', changes_requested: 'Changes needed', stopped: 'Stop' }[decision]} reason for "${campaign.title}":`, '');
    if (reason === null) return;
    const { error } = await db.rpc('review_ad_campaign', {
      p_campaign_id: campaign.id,
      p_decision: decision,
      p_reason: reason,
    });
    if (error) onNotify(error.message);
    else {
      onNotify(`Ad campaign ${decision}.`);
      await verifyAndLoad();
    }
  }

  async function reviewReport(reportId: string, status: ReportRecord['status']) {
    const note = window.prompt('Resolution note (optional):', '');
    if (note === null) return;
    const { error } = await db.rpc('admin_review_report', { target_report: reportId, new_status: status, note });
    if (error) onNotify(error.message);
    else {
      onNotify(`Report marked ${status}.`);
      await verifyAndLoad();
    }
  }

  async function removeReport(table: 'reports' | 'message_reports', reportId: string) {
    if (!window.confirm('Remove this report permanently?')) return;
    const { data, error } = await db.from(table).delete().eq('id', reportId).select('id');
    if (error || !data?.length) onNotify(`Remove failed: ${error?.message ?? 'Nothing was deleted. Check admin session and migration 081.'}`);
    else {
      onNotify('Report removed.');
      if (reviewedMessage?.report_id === reportId) setReviewedMessage(null);
      await verifyAndLoad();
    }
  }

  async function deleteReportedPost(postId: string) {
    if (!window.confirm('Delete the reported post permanently?')) return;
    const { data, error } = await db.rpc('admin_delete_post', { target_post: postId });
    if (error) { onNotify(error.message); return; }
    for (const link of (data ?? []) as string[]) {
      const match = link.match(/\/storage\/v1\/object\/(?:public|sign)\/([^/]+)\/([^?]+)/);
      if (match) await db.storage.from(match[1]).remove([decodeURIComponent(match[2])]);
    }
    onNotify('Post deleted.');
    await verifyAndLoad();
  }

  async function reviewReportedMessage(reportId: string) {
    setReviewingMessageId(reportId);
    const { data, error } = await db.rpc('admin_get_reported_message', { target_report: reportId });
    setReviewingMessageId('');
    if (error) {
      onNotify(error.message);
      return;
    }
    const row = Array.isArray(data) ? data[0] : null;
    if (!row) {
      onNotify('The reported message was deleted or is no longer available.');
      return;
    }
    setReviewedMessage({ ...row, report_id: reportId } as {
      report_id: string; message_id: string; sender_name: string; message_type: string; content: string; created_at: string;
    });
  }

  const filteredUsers = users;
  const filteredReports = reports.filter(report => (reportStatus === 'all' || report.status === reportStatus)
    && (!reportSearch.trim() || `${report.target_type} ${report.target_id} ${report.reported_user_id ?? ''} ${report.category ?? ''} ${report.reason} ${report.explanation ?? ''}`.toLowerCase().includes(reportSearch.trim().toLowerCase())));

  return (
    <section className="stack">
      <div className="row">
        <div className="grow">
          <span className="admin-pill">Backend Verified Admin</span>
          <p className="muted small" style={{ margin: '4px 0 0' }}>User, post, report and marketplace activity refreshes live. Private DMs and personal block lists stay private; moderation actions are audited.</p>
        </div>
        <button type="button" className="button button-outline button-small" disabled={loading} onClick={() => void verifyAndLoad()}>
          {loading ? 'Refreshing…' : 'Refresh'}
        </button>
      </div>

      <div className="admin-tabs" role="tablist">
        {([
          ['overview', 'Overview'],
          ['notifications', 'Custom Notifications'],
          ['platform-settings', 'Platform Settings'],
          ['users', `Users (${users.length})`],
          ['verified', 'Verified Activity'],
          ['verification-applications', 'Verification applications'],
          ['listings', 'Pending listings'],
          ['screen-time', 'User Analytics · Screen Time'],
          ['orders', `Orders (${orders.length})`],
          ['bookings', `Bookings (${bookings.length})`],
          ['applications', `Applications (${applications.length})`],
          ['ads', `Ads (${adCampaigns.filter(campaign => campaign.review_status === 'submitted').length} pending)`],
          ['reports', `Reports (${reports.filter(r => r.status === 'open').length})`],
          ['support', 'Help & Support'],
          ['logs', 'Audit Logs'],
          ['rewards', 'Rewards Management'],
          ['new-year-countdown', 'New Year Countdown'],
        ] as [AdminTab, string][]).map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {tab === 'overview' && overview && (
        <div className="kpi-grid">
          <div className="kpi-card"><span>Total Users</span><strong>{overview.total_users}</strong></div>
          <div className="kpi-card"><span>Suspended</span><strong>{overview.suspended_users}</strong></div>
          <div className="kpi-card"><span>Posts</span><strong>{overview.total_posts}</strong></div>
          <div className="kpi-card"><span>Reels</span><strong>{overview.total_reels}</strong></div>
          <div className="kpi-card"><span>Total Views</span><strong>{overview.total_views}</strong></div>
          <div className="kpi-card"><span>Total Likes</span><strong>{overview.total_likes}</strong></div>
          <div className="kpi-card"><span>Comments</span><strong>{overview.total_comments}</strong></div>
          <div className="kpi-card"><span>Products</span><strong>{overview.total_products}</strong></div>
          <div className="kpi-card"><span>Services</span><strong>{overview.total_services}</strong></div>
          <div className="kpi-card"><span>Orders</span><strong>{overview.total_orders}</strong></div>
          <div className="kpi-card"><span>Revenue</span><strong>Rs {Number(overview.total_revenue).toLocaleString()}</strong></div>
          <div className="kpi-card"><span>Bookings</span><strong>{overview.total_bookings}</strong></div>
          <div className="kpi-card"><span>Jobs</span><strong>{overview.total_jobs}</strong></div>
          <div className="kpi-card"><span>Applications</span><strong>{overview.total_applications}</strong></div>
          <div className="kpi-card"><span>Open Reports</span><strong>{overview.open_reports}</strong></div>
          <div className="kpi-card"><span>DM Stats</span><strong>{overview.total_conversations} chats</strong></div>
          <div className="kpi-card"><span>DM Messages</span><strong>{overview.total_messages}</strong></div>
          <div className="kpi-card"><span>DM Reports</span><strong>{overview.message_reports}</strong></div>
        </div>
      )}

      {tab === 'users' && (
        <div className="card stack">
          {userLoadError && <p className="status-message" role="alert">{userLoadError}</p>}
          <div className="kpi-grid admin-screen-time-kpis">
            <article className="kpi-card"><span>Accounts on this page</span><strong>{users.length}</strong></article>
            <article className="kpi-card"><span>Active</span><strong>{users.filter(user => user.account_status === 'active').length}</strong></article>
            <article className="kpi-card"><span>Deactivated</span><strong>{users.filter(user => user.account_status === 'deactivated').length}</strong></article>
            <article className="kpi-card"><span>Pending deletion</span><strong>{users.filter(user => user.account_status === 'pending_deletion').length}</strong></article>
          </div>
          <input value={userSearch} onChange={e => setUserSearch(e.target.value)} placeholder="Search users by name or username…" />
          <div className="form-grid three-col"><label className="field-label">Account status<select value={userStatusFilter} onChange={event => { setUserPage(0); setUserStatusFilter(event.target.value); }}><option value="all">All accounts</option><option value="active">Active</option><option value="suspended">Suspended</option><option value="deactivated">Deactivated</option><option value="pending_deletion">Pending deletion</option></select></label><label className="field-label">Verification<select value={userVerifiedFilter} onChange={event => { setUserPage(0); setUserVerifiedFilter(event.target.value); }}><option value="all">All users</option><option value="verified">Verified</option><option value="unverified">Unverified</option></select></label><label className="field-label">Privacy<select value={userPrivacyFilter} onChange={event => { setUserPage(0); setUserPrivacyFilter(event.target.value); }}><option value="all">All profiles</option><option value="public">Public</option><option value="private">Private</option></select></label></div>
          <div className="form-grid two-col"><label className="field-label">Sort<select value={userSort} onChange={event => { setUserPage(0); setUserSort(event.target.value); }}><option value="recent">Recently registered</option><option value="oldest">Oldest registered</option><option value="followers">Followers</option><option value="following">Following</option><option value="posts">Posts</option><option value="views">Views</option><option value="likes">Likes</option><option value="active">Last sign-in</option></select></label><button className="button button-outline button-small self-end" onClick={() => setUserDescending(value => !value)}>{userDescending ? 'Descending' : 'Ascending'} order</button></div>
          <div className="form-grid two-col"><label className="field-label">Minimum followers<input type="number" min="0" value={userMinFollowers} onChange={event => { setUserPage(0); setUserMinFollowers(event.target.value); }} /></label><label className="field-label">Maximum followers<input type="number" min="0" value={userMaxFollowers} onChange={event => { setUserPage(0); setUserMaxFollowers(event.target.value); }} /></label></div>
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Name / Email / ID</th><th>Username</th><th>Followers / Following</th><th>Posts / Views / Likes</th><th>Verification</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {filteredUsers.map(u => (
                  <tr key={u.id}>
                    <td><strong>{u.name}</strong><div className="muted tiny">{u.email}</div><div className="muted tiny">{u.id}</div></td>
                    <td>@{u.username}<div className="muted tiny">{u.role} · {u.is_private ? 'Private' : 'Public'}</div></td>
                    <td>{Number(u.follower_count).toLocaleString()} / {Number(u.following_count).toLocaleString()}</td>
                    <td>{Number(u.post_count).toLocaleString()} / {Number(u.content_views).toLocaleString()} / {Number(u.like_count).toLocaleString()}</td>
                    <td>{u.verification_badge ?? 'Unverified'}</td>
                    <td><span className={`status-badge ${u.account_status}`}>{u.account_status}</span></td>
                    <td>
                      <button type="button" className="text-button" onClick={() => void openUserDetails(u)}>Details</button>
                      <AdminPerson db={db} userId={u.id} label="Manage" onOpenProfile={onOpenProfile} onChanged={() => void verifyAndLoad()} />
                      {u.role !== 'admin' && (
                        <button type="button" className="text-button danger" onClick={() => void toggleUserStatus(u)}>
                          {u.account_status === 'suspended' ? 'Restore' : 'Suspend'}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="row"><button className="button button-outline button-small" disabled={userPage === 0} onClick={() => setUserPage(page => Math.max(0, page - 1))}>Previous</button><span className="muted small">Page {userPage + 1} · {users.length} users loaded</span><button className="button button-outline button-small" disabled={users.length < 50} onClick={() => setUserPage(page => page + 1)}>Next</button></div>
        </div>
      )}

      {tab === 'notifications' && <AdminBroadcasts db={db} onNotify={onNotify} />}
      {tab === 'platform-settings' && <AdminPlatformSettings db={db} onNotify={onNotify} onOpenProfile={onOpenProfile} />}
      {tab === 'verified' && <VerifiedActivityAdmin db={db} onNotify={onNotify} />}
      {tab === 'listings' && <ListingReviewAdmin db={db} onNotify={onNotify} />}
      {tab === 'verification-applications' && <VerificationApplicationsAdmin db={db} onNotify={onNotify} onOpenProfile={onOpenProfile} />}
      {tab === 'screen-time' && <AdminScreenTime db={db} />}
      {tab === 'support' && adminId && <SupportCenter db={db} userId={adminId} isAdmin onOpenProfile={onOpenProfile} />}

      {tab === 'orders' && (
        <div className="card table-wrap">
          <table className="data-table">
            <thead><tr><th>Order</th><th>Customer</th><th>Total</th><th>Status</th><th>Update</th></tr></thead>
            <tbody>
              {orders.map(o => (
                <tr key={o.id}>
                  <td><strong>{o.order_number}</strong></td>
                  <td>{o.shipping_name}<div className="muted tiny">{o.shipping_city} · {o.shipping_phone}</div></td>
                  <td>Rs {Number(o.total).toLocaleString()}</td>
                  <td><span className={`status-badge ${o.status}`}>{o.status}</span></td>
                  <td>
                    <select value={o.status} onChange={e => void updateOrder(o.id, e.target.value as OrderStatus)}>
                      {['pending', 'confirmed', 'processing', 'shipped', 'delivered', 'cancelled', 'returned'].map(st => <option key={st} value={st}>{st}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'bookings' && (
        <div className="card table-wrap">
          <table className="data-table">
            <thead><tr><th>Service</th><th>Customer</th><th>Date & Time</th><th>Status</th><th>Update</th></tr></thead>
            <tbody>
              {bookings.map(b => (
                <tr key={b.id}>
                  <td>{b.service_title}</td>
                  <td>{b.customer_name}<div className="muted tiny">{b.customer_phone} · {b.customer_city}</div></td>
                  <td>{b.booking_date} {b.booking_time}</td>
                  <td><span className={`status-badge ${b.status}`}>{b.status}</span></td>
                  <td>
                    <select value={b.status} onChange={e => void updateBooking(b.id, e.target.value as BookingStatus)}>
                      {['pending', 'accepted', 'rejected', 'rescheduled', 'completed', 'cancelled'].map(st => <option key={st} value={st}>{st}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'applications' && (
        <div className="card table-wrap">
          <table className="data-table">
            <thead><tr><th>Candidate</th><th>Job</th><th>Links</th><th>Status</th><th>Update</th></tr></thead>
            <tbody>
              {applications.map(a => (
                <tr key={a.id}>
                  <td><strong>{a.full_name}</strong><div className="muted tiny">{a.email} · {a.city} · {a.experience}</div></td>
                  <td>{a.job_title}</td>
                  <td>
                    <div className="row" style={{ flexWrap: 'wrap', gap: 6 }}>
                      {a.portfolio_url && <a href={safeHttpUrl(a.portfolio_url) ?? undefined} target="_blank" rel="noreferrer">Portfolio</a>}
                      {a.linkedin_url && <a href={safeHttpUrl(a.linkedin_url) ?? undefined} target="_blank" rel="noreferrer">LinkedIn</a>}
                      {a.github_url && <a href={safeHttpUrl(a.github_url) ?? undefined} target="_blank" rel="noreferrer">GitHub</a>}
                    </div>
                  </td>
                  <td><span className={`status-badge ${a.status}`}>{a.status.replace('_', ' ')}</span></td>
                  <td>
                    <select value={a.status} onChange={e => void updateApplication(a.id, e.target.value as ApplicationStatus)}>
                      {['submitted', 'under_review', 'shortlisted', 'interview', 'accepted', 'rejected'].map(st => <option key={st} value={st}>{st.replace('_', ' ')}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {tab === 'ads' && (
        <div className="stack">
          {!adCampaigns.length && <div className="card empty-state"><h2>No ad campaigns</h2><p className="muted">Submitted advertiser campaigns will appear here for moderation.</p></div>}
          {adCampaigns.map(campaign => {
            const stats = adAnalytics.find(item => item.campaign_id === campaign.id);
            return <article className="card stack" key={campaign.id}>
              <div className="row"><div className="grow"><span className="eyebrow">{campaign.audience} · {campaign.placements.join(', ')}</span><h3>{campaign.title}</h3></div><span className={`status-badge ${campaign.review_status}`}>{campaign.review_status}</span></div>
              {(() => {
                const person = advertisers.find(item => item.id === campaign.owner);
                const extra = campaign as AdminAdCampaign & { contact_name?: string; contact_type?: string; contact_country_code?: string; contact_phone?: string; daily_budget?: number; starts_at?: string; ends_at?: string; created_at?: string; call_to_action?: string; payment_status?: string };
                const date = (value?: string) => value ? new Date(value).toLocaleString() : '—';
                return <>
                  <div className="row">{person?.avatar_url && <img src={person.avatar_url} alt="" width={44} height={44} style={{ borderRadius: '50%', objectFit: 'cover' }} />}<div className="grow"><strong>{person?.name ?? 'Unnamed'}</strong><div className="muted small">@{person?.username ?? '—'} · {person?.email ?? '—'}</div></div><button type="button" className="text-button" onClick={() => onOpenProfile(campaign.owner)}>View profile</button></div>
                  <p className="muted small">Contact: {extra.contact_name ?? '—'} · {extra.contact_phone ? `${extra.contact_country_code} ${extra.contact_phone} (${extra.contact_type === 'whatsapp' ? 'WhatsApp' : 'Mobile'})` : 'No number'}</p>
                  <p className="muted small">Daily limit: {extra.daily_budget ? `Rs ${Number(extra.daily_budget).toLocaleString()}` : 'None'} · Runs {date(extra.starts_at)} to {date(extra.ends_at)} · CTA: {extra.call_to_action} · Submitted {date(extra.created_at)} · Payment: {extra.payment_status}</p>
                  {extra.payment_status !== 'paid' && campaign.review_status !== 'stopped' && <button type="button" className="button button-outline button-small self-start" onClick={async () => {
                    if (!window.confirm('Confirm that payment has been received for this campaign?')) return;
                    const { error } = await db.rpc('admin_mark_ad_paid', { p_id: campaign.id });
                    if (error) onNotify(error.message); else { onNotify('Payment confirmed.'); await verifyAndLoad(); }
                  }}>Mark as paid</button>}
                </>;
              })()}
              <p className="muted small">Budget Rs {Number(campaign.budget).toLocaleString()} · Spent Rs {Number(stats?.spent ?? campaign.spent).toLocaleString()}</p>
              {campaign.media_url && (campaign.media_type === 'video' ? <video preload="none" className="campaign-preview" src={campaign.media_url} controls muted playsInline /> : <img className="campaign-preview" src={campaign.media_url} alt={campaign.title} loading="lazy" decoding="async" />)}
              <p>{campaign.content}</p>
              {campaign.destination_url && <a href={safeHttpUrl(campaign.destination_url) ?? undefined} target="_blank" rel="noopener noreferrer">{campaign.destination_url}</a>}
              {campaign.rejection_reason && <p className="status-message">Review note: {campaign.rejection_reason}</p>}
              <p className="muted tiny">Impressions {Number(stats?.impressions ?? 0).toLocaleString()} · Clicks {Number(stats?.clicks ?? 0).toLocaleString()}</p>
              <div className="row">
                {['submitted', 'rejected'].includes(campaign.review_status) && <button type="button" className="button button-small" onClick={() => void reviewAdCampaign(campaign, 'approved')}>Approve</button>}
                {campaign.review_status === 'suspended' && <button type="button" className="button button-small" onClick={() => void reviewAdCampaign(campaign, 'approved')}>Resume</button>}
                {campaign.review_status === 'submitted' && <button type="button" className="button button-outline button-small" onClick={() => void reviewAdCampaign(campaign, 'changes_requested')}>Request changes</button>}
                {['approved', 'suspended'].includes(campaign.review_status) && <button type="button" className="text-button danger" onClick={() => void reviewAdCampaign(campaign, 'stopped')}>Stop campaign</button>}
                {campaign.review_status === 'submitted' && <button type="button" className="button button-outline button-small" onClick={() => void reviewAdCampaign(campaign, 'rejected')}>Reject</button>}
                {campaign.review_status === 'approved' && <button type="button" className="text-button danger" onClick={() => void reviewAdCampaign(campaign, 'suspended')}>Pause</button>}
              </div>
            </article>;
          })}
        </div>
      )}

      {tab === 'reports' && (
        <div className="stack">
          <div className="card stack">
            <h3>Platform Reports ({filteredReports.length})</h3>
            <div className="form-grid two-col"><label className="field-label">Status<select value={reportStatus} onChange={event => setReportStatus(event.target.value)}><option value="open">Pending review</option><option value="reviewed">Reviewed</option><option value="resolved">Resolved</option><option value="dismissed">Dismissed</option><option value="all">All reports</option></select></label><label className="field-label">Search reports<input value={reportSearch} onChange={event => setReportSearch(event.target.value)} placeholder="Category, account ID, content ID, or details" /></label></div>
            {!filteredReports.length && <p className="muted small">No reports match this filter.</p>}
            {filteredReports.map(r => (
              <div className="spec-row" key={r.id}>
                <div>
                  <span className="eyebrow">{r.category || r.target_type} · {r.subcategory || r.target_type}</span>
                  <div>{r.explanation || r.reason}</div>
                  <div className="muted tiny">Target {r.target_type} · {r.target_id} · {new Date(r.created_at).toLocaleString()}</div>
                  <AdminPerson db={db} userId={r.reporter_id} label="Reported by" onOpenProfile={onOpenProfile} onChanged={() => void verifyAndLoad()} />
                  {r.reported_user_id && <AdminPerson db={db} userId={r.reported_user_id} label="Reported user" onOpenProfile={onOpenProfile} onChanged={() => void verifyAndLoad()} />}
                  {(r.target_type === 'post' || r.target_type === 'reel') && <button type="button" className="text-button danger" onClick={() => void deleteReportedPost(r.target_id)}>Delete reported post</button>}
                  {r.resolution_note && <div className="muted tiny">Note: {r.resolution_note}</div>}
                </div>
                <div className="row">
                  <span className={`status-badge ${r.status}`}>{r.status}</span>
                  <select value={r.status} onChange={e => void reviewReport(r.id, e.target.value as ReportRecord['status'])}>
                    {['open', 'reviewed', 'resolved', 'dismissed'].map(st => <option key={st} value={st}>{st}</option>)}
                  </select>
                  <button type="button" className="button button-small" disabled={r.status === 'resolved'} onClick={() => void reviewReport(r.id, 'resolved')}>Accept</button>
                  <button type="button" className="button button-outline button-small danger" disabled={r.status === 'dismissed'} onClick={() => void reviewReport(r.id, 'dismissed')}>Reject</button>
                  <button type="button" className="text-button danger" onClick={() => void removeReport('reports', r.id)}>Remove</button>
                </div>
              </div>
            ))}
          </div>
          <div className="card stack">
            <h3>DM Abuse Report Metadata ({messageReports.length})</h3>
            <p className="muted small">Private conversation messages are not exposed here for privacy.</p>
            {messageReports.map(mr => (
              <div className="spec-row" key={mr.id}>
                <div className="stack" style={{ gap: 6 }}>
                  <span>{mr.reason}</span>
                  <span className="muted tiny">{new Date(mr.created_at).toLocaleString()}</span>
                  <AdminPerson db={db} userId={mr.reporter_id} label="Reported by" onOpenProfile={onOpenProfile} />
                  <AdminPerson db={db} userId={mr.reported_user_id} label="Reported user" onOpenProfile={onOpenProfile} />
                </div>
                <button type="button" className="text-button danger" onClick={() => void removeReport('message_reports', mr.id)}>Remove</button>
                {mr.message_id && <button type="button" className="button button-outline button-small" disabled={reviewingMessageId === mr.id} onClick={() => void reviewReportedMessage(mr.id)}>{reviewingMessageId === mr.id ? 'Loading…' : 'Review reported text'}</button>}
              </div>
            ))}
            {reviewedMessage && <div className="request-review" role="region" aria-label="Reported message review">
              <div className="profile-section-heading"><strong>Reported message text</strong><button type="button" className="text-button" onClick={() => setReviewedMessage(null)}>Close</button></div>
              <p className="muted small">From {reviewedMessage.sender_name} · {reviewedMessage.message_type} · {new Date(reviewedMessage.created_at).toLocaleString()}</p>
              <p className="post-content">{reviewedMessage.content}</p>
              <p className="muted tiny">This access was recorded in Admin Audit Logs. Only this user-reported message is shown.</p>
            </div>}
          </div>
        </div>
      )}

      {tab === 'logs' && (
        <div className="card table-wrap">
          <table className="data-table">
            <thead><tr><th>Action</th><th>Target</th><th>Details</th><th>Time</th></tr></thead>
            <tbody>
              {logs.map(l => (
                <tr key={l.id}>
                  <td><strong>{l.action}</strong></td>
                  <td>{l.target_type}</td>
                  <td className="muted tiny">{JSON.stringify(l.details)}</td>
                  <td className="muted tiny">{new Date(l.created_at).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {tab === 'rewards' && <RewardsAdminPanel db={db} />}
      {tab === 'new-year-countdown' && <NewYearCountdownAdmin db={db} />}
      {detailUser && <div className="modal-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setDetailUser(null); }}><section className="modal-card admin-user-detail" role="dialog" aria-modal="true" aria-labelledby="admin-user-detail-title"><div className="row"><div className="grow"><p className="eyebrow">ACCOUNT DETAILS</p><h2 id="admin-user-detail-title">{detailUser.name} (@{detailUser.username})</h2></div><button className="icon-button" aria-label="Close account details" onClick={() => setDetailUser(null)}>×</button></div><div className="detail-grid"><div><strong>Email</strong><span>{detailUser.email}</span></div><div><strong>User ID</strong><span>{detailUser.id}</span></div><div><strong>Status</strong><span>{detailUser.account_status}</span></div><div><strong>Profile</strong><span>{detailUser.is_private ? 'Private' : 'Public'}</span></div><div><strong>Verification</strong><span>{detailUser.verification_badge ?? 'Unverified'}</span></div><div><strong>Registered</strong><span>{new Date(detailUser.created_at).toLocaleString()}</span></div><div><strong>Followers / following</strong><span>{Number(detailUser.follower_count).toLocaleString()} / {Number(detailUser.following_count).toLocaleString()}</span></div><div><strong>Posts / views / likes</strong><span>{Number(detailUser.post_count).toLocaleString()} / {Number(detailUser.content_views).toLocaleString()} / {Number(detailUser.like_count).toLocaleString()}</span></div><div><strong>Last sign-in</strong><span>{detailUser.last_active_at ? new Date(detailUser.last_active_at).toLocaleString() : 'Not available'}</span></div></div><div className="row"><button className="button button-outline" onClick={() => onOpenProfile(detailUser.id)}>View profile</button><button className="button button-outline" onClick={() => { setReportStatus('all'); setReportSearch(detailUser.id); setTab('reports'); setDetailUser(null); }}>Review related reports</button></div>{detailLoading ? <p className="muted">Loading moderation history…</p> : <><div><h3>Moderation history</h3>{detailLogs.length ? detailLogs.map(log => <p className="muted small" key={log.id}>{log.action} · {JSON.stringify(log.details)} · {new Date(log.created_at).toLocaleString()}</p>) : <p className="muted small">No moderation actions recorded.</p>}</div><div><h3>Reports about this account</h3>{detailReports.length ? detailReports.map(report => <p className="muted small" key={report.id}>{report.category || report.target_type} · {report.status} · {report.reason} · {new Date(report.created_at).toLocaleString()}</p>) : <p className="muted small">No reports found.</p>}</div></>}</section></div>}
    </section>
  );
}
