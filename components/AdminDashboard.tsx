'use client';

import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { VerifiedActivityAdmin } from './VerifiedActivityAdmin';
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
  account_status: 'active' | 'suspended';
  is_private: boolean;
  created_at: string;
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

type AdminTab = 'overview' | 'users' | 'verified' | 'orders' | 'bookings' | 'applications' | 'ads' | 'reports' | 'logs';

type Props = {
  db: SupabaseClient;
  onNotify: (msg: string) => void;
};

export function AdminDashboard({ db, onNotify }: Props) {
  const [verified, setVerified] = useState<boolean | null>(null);
  const [tab, setTab] = useState<AdminTab>('overview');
  const [overview, setOverview] = useState<AdminOverview | null>(null);
  const [users, setUsers] = useState<AdminUserRow[]>([]);
  const [userSearch, setUserSearch] = useState('');
  const [orders, setOrders] = useState<OrderRecord[]>([]);
  const [bookings, setBookings] = useState<ServiceBookingRecord[]>([]);
  const [applications, setApplications] = useState<JobApplicationRecord[]>([]);
  const [adCampaigns, setAdCampaigns] = useState<AdminAdCampaign[]>([]);
  const [adAnalytics, setAdAnalytics] = useState<{ campaign_id: string; impressions: number; clicks: number; spent: number }[]>([]);
  const [reports, setReports] = useState<ReportRecord[]>([]);
  const [messageReports, setMessageReports] = useState<{ id: string; reason: string; reported_user_id: string; message_id: string | null; created_at: string }[]>([]);
  const [reviewedMessage, setReviewedMessage] = useState<{ report_id: string; message_id: string; sender_name: string; message_type: string; content: string; created_at: string } | null>(null);
  const [reviewingMessageId, setReviewingMessageId] = useState('');
  const [logs, setLogs] = useState<AdminLogRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const refreshTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function loadAllUsers() {
    const allUsers: AdminUserRow[] = [];
    const pageSize = 500;
    for (let offset = 0; ; offset += pageSize) {
      const { data, error } = await db.from('profiles')
        .select('id,username,name,role,account_status,is_private,created_at')
        .order('created_at', { ascending: false })
        .range(offset, offset + pageSize - 1);
      if (error) return { data: null, error };
      const page = (data ?? []) as AdminUserRow[];
      allUsers.push(...page);
      if (page.length < pageSize) return { data: allUsers, error: null };
    }
  }

  async function verifyAndLoad() {
    setLoading(true);
    const { data: isAdmin, error } = await db.rpc('is_admin');
    if (error || !isAdmin) {
      setVerified(false);
      setLoading(false);
      return;
    }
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
      db.from('message_reports').select('id,reason,reported_user_id,message_id,created_at').order('created_at', { ascending: false }).limit(100),
      db.from('admin_logs').select('*').order('created_at', { ascending: false }).limit(150),
    ]);

    if (ovRes.data) setOverview(ovRes.data as AdminOverview);
    if (uRes.data) setUsers(uRes.data as AdminUserRow[]);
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
    if (mrRes.data) setMessageReports(mrRes.data as { id: string; reason: string; reported_user_id: string; message_id: string | null; created_at: string }[]);
    if (lRes.data) setLogs(lRes.data as AdminLogRecord[]);
    setLoading(false);
  }

  useEffect(() => {
    void verifyAndLoad();
  }, []);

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
    const reason = window.prompt(`${nextStatus === 'suspended' ? 'Suspend' : 'Restore'} @${user.username}? Optional reason:`, '') ?? '';
    const { error } = await db.rpc('admin_set_user_status', { target_user: user.id, new_status: nextStatus, reason });
    if (error) onNotify(error.message);
    else {
      onNotify(`User @${user.username} is now ${nextStatus}.`);
      await verifyAndLoad();
    }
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

  async function reviewAdCampaign(campaign: AdminAdCampaign, decision: 'approved' | 'rejected' | 'suspended') {
    const reason = decision === 'approved' ? '' : window.prompt(`${decision === 'rejected' ? 'Rejection' : 'Suspension'} reason for "${campaign.title}":`, '');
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
    const note = window.prompt('Resolution note:', '') ?? '';
    const { error } = await db.rpc('admin_review_report', { target_report: reportId, new_status: status, note });
    if (error) onNotify(error.message);
    else {
      onNotify(`Report marked ${status}.`);
      await verifyAndLoad();
    }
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

  const filteredUsers = users.filter(u =>
    !userSearch.trim() || `${u.name} ${u.username}`.toLowerCase().includes(userSearch.trim().toLowerCase()),
  );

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
          ['users', `Users (${users.length})`],
          ['verified', 'Verified Activity'],
          ['orders', `Orders (${orders.length})`],
          ['bookings', `Bookings (${bookings.length})`],
          ['applications', `Applications (${applications.length})`],
          ['ads', `Ads (${adCampaigns.filter(campaign => campaign.review_status === 'submitted').length} pending)`],
          ['reports', `Reports (${reports.filter(r => r.status === 'open').length})`],
          ['logs', 'Audit Logs'],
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
          <input value={userSearch} onChange={e => setUserSearch(e.target.value)} placeholder="Search users by name or username…" />
          <div className="table-wrap">
            <table className="data-table">
              <thead><tr><th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Action</th></tr></thead>
              <tbody>
                {filteredUsers.map(u => (
                  <tr key={u.id}>
                    <td>{u.name}</td>
                    <td>@{u.username}</td>
                    <td>{u.role}</td>
                    <td><span className={`status-badge ${u.account_status}`}>{u.account_status}</span></td>
                    <td>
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
        </div>
      )}

      {tab === 'verified' && <VerifiedActivityAdmin db={db} onNotify={onNotify} />}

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
              <p className="muted small">Advertiser: {campaign.owner} · Budget Rs {Number(campaign.budget).toLocaleString()} · Spent Rs {Number(stats?.spent ?? campaign.spent).toLocaleString()}</p>
              {campaign.media_url && (campaign.media_type === 'video' ? <video className="campaign-preview" src={campaign.media_url} controls muted playsInline preload="metadata" /> : <img className="campaign-preview" src={campaign.media_url} alt={campaign.title} />)}
              <p>{campaign.content}</p>
              {campaign.destination_url && <a href={safeHttpUrl(campaign.destination_url) ?? undefined} target="_blank" rel="noopener noreferrer">{campaign.destination_url}</a>}
              {campaign.rejection_reason && <p className="status-message">Review note: {campaign.rejection_reason}</p>}
              <p className="muted tiny">Impressions {Number(stats?.impressions ?? 0).toLocaleString()} · Clicks {Number(stats?.clicks ?? 0).toLocaleString()}</p>
              <div className="row">
                {campaign.review_status !== 'approved' && <button type="button" className="button button-small" onClick={() => void reviewAdCampaign(campaign, 'approved')}>Approve</button>}
                {campaign.review_status === 'submitted' && <button type="button" className="button button-outline button-small" onClick={() => void reviewAdCampaign(campaign, 'rejected')}>Reject</button>}
                {campaign.review_status === 'approved' && <button type="button" className="text-button danger" onClick={() => void reviewAdCampaign(campaign, 'suspended')}>Suspend</button>}
              </div>
            </article>;
          })}
        </div>
      )}

      {tab === 'reports' && (
        <div className="stack">
          <div className="card stack">
            <h3>Platform Reports ({reports.length})</h3>
            {!reports.length && <p className="muted small">No platform reports.</p>}
            {reports.map(r => (
              <div className="spec-row" key={r.id}>
                <div>
                  <span className="eyebrow">{r.target_type}</span>
                  <div>{r.reason}</div>
                  {r.resolution_note && <div className="muted tiny">Note: {r.resolution_note}</div>}
                </div>
                <div className="row">
                  <span className={`status-badge ${r.status}`}>{r.status}</span>
                  <select value={r.status} onChange={e => void reviewReport(r.id, e.target.value as ReportRecord['status'])}>
                    {['open', 'reviewed', 'resolved', 'dismissed'].map(st => <option key={st} value={st}>{st}</option>)}
                  </select>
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
                  <span className="muted tiny">Reported user: {mr.reported_user_id} · {new Date(mr.created_at).toLocaleString()}</span>
                </div>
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
    </section>
  );
}
