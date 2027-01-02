'use client';
import { DailyLimit, CollabLine, CollabPicker, inviteCollaborators, MentionField } from '../components/Social';
import { ProfileCompletion, ProfileDetailsEditor } from '../components/ProfileAbout';
import { VerifiedSeal } from '../components/VerifiedSeal';
import { ProfileCategory } from '../components/ProfileCategory';
import { ProfileLinksEditor, ProfileLinksView } from '../components/ProfileLinks';
import { profileLinkLimit, readProfileLinks, serializeProfileLink, toSafeUrl } from '../lib/profile-links';
import MediaEditor from '../components/studio/MediaEditor';
import CameraCapture from '../components/studio/CameraCapture';
import { PostPoll, PollCreate } from '../components/PostPoll';
import TextPost from '../components/TextPost';
import { isAdmin as isAdminEmail } from '../lib/admins';
import { createPortal } from 'react-dom';
import { MobileDrawer } from '../components/MobileDrawer';
import { ReelComments } from '../components/ReelComments';
import { AppForm, FormInput, FormSelect, FormTextarea } from '../components/FormControls';
import { uploadMedia as uploadToCloudinary } from '../lib/uploadMedia';
import { SEO } from '../lib/seo';
import { compressVideo } from '../lib/compressVideo';
import { useLayoutEffect, ChangeEvent, FormEvent, Fragment, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MouseEvent as ReactMouseEvent, type TouchEvent as ReactTouchEvent, type VideoHTMLAttributes } from 'react';
import { createClient, RealtimeChannel, Session, SupabaseClient } from '@supabase/supabase-js';
import { Upload } from 'tus-js-client';
import {
  ALLOWED_IMAGE_TYPES,
  ALLOWED_POST_MEDIA_TYPES,
  DeviceAccount,
  MAX_DM_ATTACHMENT_BYTES,
  MAX_PROFILE_IMAGE_BYTES,
  activeDeviceAccountStorageKey,
  deviceAccountsStorageKey,
  escapeIlikePattern,
  extractAuthErrorFromUrl,
  getAccountAuthClient,
  getAccountConfirmationUrl,
  getAppRedirectUrl,
  parseDeviceAccounts,
  safeFileExtension,
  sanitizeFileName,
  storeDeviceAccounts,
  supabaseKey,
  supabaseUrl,
} from '../lib/supabase';
import { safeHttpUrl, type FollowRequestRecord, type JobRecord, type NotificationRecord, type ProductRecord, type ServiceCatalogRecord } from '../lib/types';
import { detectUserLocation, readStoredCity, readStoredCountry, writeStoredLocation } from '../lib/location';
import { MarketplaceSection } from '../components/MarketplaceSection';
import { JobsSection } from '../components/JobsSection';
import { NotificationsSection } from '../components/NotificationsSection';
import { SavedSection } from '../components/SavedSection';
import { AdminDashboard } from '../components/AdminDashboard';
import { VerificationHub } from '../components/VerificationHub';
import { CreatorAnalytics, type CreatorContent } from '../components/CreatorAnalytics';
import { ReportDialog } from '../components/ReportDialog';
import { hasNextPage, mergePageById, pageCursor, type PageCursor } from '../lib/pagination';
import { matchesExactCatalogLocation } from '../lib/catalog-location';
import { COUNTRIES } from '../lib/countries';
import { GlobalLeaderboard } from '../components/GlobalLeaderboard';
import { SupportCenter } from '../components/SupportCenter';
import { RewardsPanel } from '../components/RewardsPanel';
import { RewardsHub } from '../components/RewardsHub';
import { NewYearCountdownBanner } from '../components/NewYearCountdown';
import { removeCurrentPushSubscription, WebPushSettings } from '../components/WebPushSettings';
import { AccountSecurityCenter } from '../components/AccountSecurityCenter';
import { SuperAdminAccess } from '../components/SuperAdminAccess';
import { Icon, type IconName } from '../components/Icon';
import { Tooltip } from '../components/Tooltip';
import { AVATAR_VARIANT_WIDTHS, createImageVariants, responsiveImageSizes, responsiveImageVariantPaths, responsiveImageVariantUrls } from '../lib/media-variants';
import { getCachedSignedStorageUrl, getCachedSignedStorageUrls } from '../lib/signed-media';
import { useSaveCount } from '../lib/save-counts';
import { TotalLikes } from '../components/TotalLikes';
import CreatorStudio from '../components/studio/CreatorStudio';

const url = supabaseUrl;
const key = supabaseKey;
const ALLOWED_DM_DOCUMENT_TYPES = [
  'application/pdf', 'text/plain', 'text/csv', 'application/rtf',
  'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint', 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
] as const;
const createMainClient = () => createClient(url!, key!, { auth: { experimental: { recoveryCodes: true } } });
const globalForDb = globalThis as unknown as { trelqoDb?: ReturnType<typeof createMainClient> };
const db = url && key ? (globalForDb.trelqoDb ??= createMainClient()) : null;
type ListingKind = 'product' | 'service' | 'job' | 'business' | 'event' | 'community';
type CreateKind = Exclude<ListingKind, 'event'> | 'post' | 'story' | 'ad';
type Profile = {
  id: string;
  username: string;
  name: string;
  headline: string;
  bio: string;
  skills: string;
  location: string;
  city?: string;
  is_private?: boolean;
  account_status?: 'active' | 'suspended';
  role?: 'user' | 'admin';
  avatar_url: string | null;
  cover_url: string | null;
  website: string;
  instagram_url: string;
  linkedin_url: string;
  youtube_url: string;
  links: string[];
  message_privacy: 'everyone' | 'followers' | 'following' | 'nobody';
  app_language?: string;
  reduced_motion?: boolean;
  font_scale?: number;
  verification_badge?: 'golden' | 'blue' | 'black' | 'silver' | 'white' | 'red' | null;
  reward_badge?: 'diamond' | null;
};
type Post = {
  id: string;
  owner: string;
  owner_name: string;
  owner_username?: string;
  owner_avatar_url: string | null;
  owner_verification_badge?: Profile['verification_badge'];
  owner_reward_badge?: Profile['reward_badge'];
  content: string;
  media_url: string | null;
  media_urls?: string[] | null;
  thumbnail_url?: string | null;
  media_type: 'image' | 'video';
  created_at: string;
  like_count: number;
  view_count: number;
  visibility?: 'public' | 'private' | 'only_me';
  allow_download?: boolean;
  allow_comments?: boolean;
  comment_audience?: string;
  allow_sharing?: boolean;
  allow_repost?: boolean;
  hide_like_count?: boolean;
  location?: string;
  alt_text?: string;
};
type DraftMedia = { bucket: 'posts' | 'videos'; path: string; url: string; media_type: 'image' | 'video'; name: string; thumbnail_url?: string | null };
type PostDraft = {
  id: string;
  owner: string;
  content: string;
  visibility: 'public' | 'private' | 'only_me';
  allow_comments: boolean;
  comment_audience?: string;
  allow_sharing: boolean;
  allow_repost: boolean;
  allow_download: boolean;
  hide_like_count: boolean;
  location: string;
  alt_text: string;
  media: DraftMedia[];
  cover_url?: string | null;
  created_at: string;
  updated_at: string;
};
type Story = {
  id: string;
  owner: string;
  owner_name: string;
  owner_avatar_url: string | null;
  caption: string;
  media_url: string | null;
  media_type: 'image' | 'video' | null;
  audio_url: string | null;
  shared_post_id?: string | null;
  shared_reel?: { id: string; owner_name: string; content: string; media_url: string | null; thumbnail_url: string | null } | null;
  created_at: string;
  expires_at: string;
};
type CatalogSearchResult = {
  id: string;
  title: string;
  subtitle: string;
  kind: 'product' | 'service';
  city: string;
  country: string;
};
type SearchTab = 'top' | 'people' | 'posts' | 'reels' | 'hashtags' | 'communities' | 'marketplace' | 'services';
type SearchPersonResult = ConnectionPerson & { bio: string; is_private: boolean; created_at: string; followers: number };
type SearchHashtagResult = { tag: string; posts: number; recentAt: string };
type SearchCommunityResult = { id: string; owner: string; title: string; description: string; category: string; city: string; created_at: string };
type ProfileStats = { followers: number; following: number; posts: number; reels: number };
type ProfileTab = 'posts' | 'reels' | 'reposted' | 'saved' | 'tagged';

function describeSupabaseFailure(cause: unknown) {
  if (!cause || typeof cause !== 'object') return String(cause || 'Unknown Supabase error');
  const failure = cause as { code?: string; message?: string; details?: string; hint?: string; status?: number };
  return [
    failure.code ? `code ${failure.code}` : '',
    typeof failure.status === 'number' ? `HTTP ${failure.status}` : '',
    failure.message ?? 'Supabase request failed',
    failure.details ? `Details: ${failure.details}` : '',
    failure.hint ? `Hint: ${failure.hint}` : '',
  ].filter(Boolean).join(' · ');
}
type Comment = { id: string; owner: string; owner_name: string; owner_username?: string; owner_avatar_url?: string | null; owner_verification_badge?: Profile['verification_badge']; owner_reward_badge?: Profile['reward_badge']; content: string; parent_id?: string | null; mentioned_user_ids?: string[]; created_at: string };
type CommentLikeSummary = { count: number; liked: boolean };
type MentionProfile = Pick<Profile, 'id' | 'username' | 'name' | 'avatar_url'>;
type Listing = {
  id: string;
  owner: string;
  owner_name: string;
  owner_avatar_url: string | null;
  kind: ListingKind;
  title: string;
  description: string;
  category: string;
  city: string;
  price: number;
  details: Record<string, string>;
  created_at: string;
  legacy?: boolean;
};
type Campaign = {
  id: string;
  title: string;
  content: string;
  budget: number;
  audience: string;
  status: 'draft' | 'active' | 'paused';
  review_status: 'draft' | 'submitted' | 'approved' | 'rejected' | 'suspended';
  media_url: string | null;
  media_type: 'image' | 'video' | null;
  destination_url: string | null;
  call_to_action: string;
  placements: string[];
  starts_at: string;
  ends_at: string | null;
  spent: number;
  rejection_reason: string | null;
};
type DeliveredAd = {
  id: string;
  title: string;
  content: string;
  media_url: string | null;
  media_type: 'image' | 'video' | null;
  destination_url: string;
  call_to_action: string;
  owner: string;
};
type Conversation = {
  id: string;
  other_id: string;
  other_name: string;
  other_username: string;
  other_avatar_url: string | null;
  listing_id: string | null;
  is_group: boolean;
  title: string;
  status: 'pending' | 'accepted' | 'declined';
  inbox_category: 'primary' | 'general';
  last_message: string;
  last_message_at: string;
  unread_count: number;
};
type Message = {
  id: string;
  conversation_id: string;
  sender: string;
  content: string;
  message_type: 'text' | 'image' | 'video' | 'voice' | 'file' | 'post' | 'reel' | 'link';
  attachment_path: string | null;
  attachment_mime: string | null;
  attachment_url?: string | null;
  duration_seconds: number | null;
  reply_to: string | null;
  shared_post_id: string | null;
  shared_profile_id?: string | null;
  forwarded_from: string | null;
  forwarded_from_name?: string | null;
  edited_at: string | null;
  created_at: string;
};
type ConversationMember = { conversation_id: string; user_id: string; role: 'admin' | 'member'; status: 'pending' | 'accepted' | 'declined'; inbox_category: 'primary' | 'general'; last_read_at: string | null };
type MessageReaction = { message_id: string; user_id: string; reaction: string };
type MessageReceipt = { message_id: string; user_id: string; delivered_at: string | null; read_at: string | null };
type MessageProfile = { id: string; username: string; name: string; avatar_url: string | null };
type PostRepost = { post_id: string; user_id: string; created_at: string };
type ConnectionPerson = { id: string; username: string; name: string; avatar_url: string | null; verification_badge?: Profile['verification_badge']; reward_badge?: Profile['reward_badge'] };
type RecentJoinee = { id: string; username: string; name: string; avatar_url: string | null; is_private: boolean; created_at: string; follower_count: number; verification_badge?: Profile['verification_badge'] };

const navigation = [
  { path: '/search', label: 'Search', icon: '⌕' },
  { path: '/leaderboard', label: 'Leaderboard', icon: '★' },
  { path: '/rewards', label: 'Rewards Hub', icon: '✦' },
  { path: '/', label: 'Home', icon: '⌂' },
  { path: '/explore', label: 'Explore', icon: '⌕' },
  { path: '/reels', label: 'Reels', icon: '▷' },
  { path: '/marketplace', label: 'Marketplace', icon: '▦' },
  { path: '/jobs', label: 'Jobs', icon: '▣' },
  { path: '/notifications', label: 'Notifications', icon: '◈' },
  { path: '/messages', label: 'Inbox', icon: '◌' },
  { path: '/saved', label: 'Saved', icon: '♡' },
  { path: '/drafts', label: 'Drafts', icon: '▤' },
  { path: '/profile', label: 'Profile', icon: '◉' },
  { path: '/verified', label: 'Verification', icon: '✓' },
  { path: '/analytics', label: 'Creator analytics', icon: '◫' },
  { path: '/ads', label: 'Ads Manager', icon: '↗' },
  { path: '/settings', label: 'Settings', icon: '⚙' },
  { path: '/support', label: 'Support', icon: '?' },
  { path: '/admin', label: 'Admin', icon: '⛨' },
];

type SidebarAction = 'search' | 'create' | 'upload-post' | 'upload-reel' | 'story' | 'more';
type SidebarEntry = { label: string; icon: IconName; path?: string; action?: SidebarAction };
const sidebarGroups: { title: string; items: SidebarEntry[] }[] = [
  { title: 'MAIN', items: [
    { path: '/', label: 'Home', icon: 'home' }, { path: '/explore', label: 'Explore', icon: 'search' },
    { path: '/reels', label: 'Reels', icon: 'clapperboard' },
    { path: '/messages', label: 'Inbox', icon: 'message' },
    { action: 'create', label: 'Create', icon: 'plus' },
    { action: 'more', label: 'More', icon: 'more' },
  ] },
  { title: 'COMMUNITY', items: [
    { path: '/rewards', label: 'Rewards Hub', icon: 'gift' },
    { path: '/leaderboard', label: 'Leaderboard', icon: 'trophy' },
    { action: 'story', label: 'Create story', icon: 'camera' }, { path: '/saved', label: 'Saved collections', icon: 'bookmark' },
  ] },
  

  { title: 'DISCOVER', items: [
    { path: '/marketplace', label: 'Marketplace', icon: 'shopping-bag' },
    { path: '/jobs', label: 'Jobs', icon: 'briefcase' },
  ] },
  { title: 'CREATOR TOOLS', items: [
    { path: '/drafts', label: 'Drafts', icon: 'bookmark' },
    { path: '/verified', label: 'Verification', icon: 'shield' },
    { path: '/analytics', label: 'Creator analytics', icon: 'megaphone' },
    { path: '/ads', label: 'Ads manager', icon: 'megaphone' }, { path: '/settings', label: 'Content preferences', icon: 'heart' },
  ] },
  { title: 'ACCOUNT', items: [
    { path: '/settings', label: 'Settings', icon: 'settings' },
    { path: '/support', label: 'Help & support / Report a problem', icon: 'life-buoy' }, { path: '/admin', label: 'Admin', icon: 'shield' },
  ] },
];

const settingsCategories: { label: string; detail: string; icon: IconName; target: string; searchTerms?: string }[] = [
  { label: 'Security and account', detail: 'Two-step verification, sessions, exports and account status', icon: 'shield', target: '#settings-security', searchTerms: 'security two factor 2fa authenticator recovery sessions devices export deactivate delete' },
  { label: 'Accounts center', detail: 'Accounts on this device and sign-in', icon: 'users', target: '#settings-accounts', searchTerms: 'switch add sign in logout account' },
  { label: 'Edit profile', detail: 'Photos, name, bio and links', icon: 'user', target: '#settings-profile', searchTerms: 'username cover avatar photo website' },
  { label: 'Privacy', detail: 'Account visibility and blocked users', icon: 'shield', target: '#settings-privacy', searchTerms: 'private public blocked' },
  { label: 'Blocked accounts', detail: 'See and unblock people', icon: 'shield', target: '#settings-blocked', searchTerms: 'block unblock blocked users' },
  { label: 'Messages', detail: 'Who can start a conversation', icon: 'message', target: '#settings-messages', searchTerms: 'requests chat inbox' },
  { label: 'Content and reels', detail: 'Recommendations and hidden topics', icon: 'clapperboard', target: '#settings-content', searchTerms: 'reels autoplay topics creators' },
  { label: 'Notifications', detail: 'Activity and follow requests', icon: 'bell', target: '/notifications', searchTerms: 'likes comments follows alerts' },
  { label: 'Browser push notifications', detail: 'Enable or disable push for this device', icon: 'bell', target: '#settings-push', searchTerms: 'web push browser device permission' },
  { label: 'Saved content', detail: 'Your saved posts and listings', icon: 'bookmark', target: '/saved' },
  { label: 'Language and region', detail: 'Interface language and direction', icon: 'link', target: '#settings-language' },
  { label: 'Appearance', detail: 'Theme and device preferences', icon: 'sun', target: '#settings-appearance', searchTerms: 'dark light theme' },
  { label: 'Screen time', detail: 'Daily and weekly Qlipzagram usage', icon: 'trophy', target: '#settings-screen-time', searchTerms: 'activity usage time limit reminder' },
  { label: 'Leaderboard and rewards', detail: 'Rankings, activity and coin balance', icon: 'trophy', target: '#settings-rewards', searchTerms: 'coins badge verification' },
  { label: 'Creator tools', detail: 'Professional analytics', icon: 'megaphone', target: '/analytics' },
  { label: 'Marketplace and services', detail: 'Products, services and jobs', icon: 'shopping-bag', target: '/marketplace' },
  { label: 'Help and support', detail: 'Guides and report a problem', icon: 'life-buoy', target: '/support' },
];

const createOptions: { kind: CreateKind; label: string }[] = [
  { kind: 'post', label: 'Create a post' },
  { kind: 'story', label: 'Add a story / status' },
  { kind: 'product', label: 'List a product' },
  { kind: 'service', label: 'Offer a service' },
  { kind: 'job', label: 'Create a job' },
  { kind: 'business', label: 'Create a business page' },
  { kind: 'community', label: 'Create a community' },
  { kind: 'ad', label: 'Create an ad campaign' },
];

const categories = ['Business', 'Design', 'Marketing', 'Technology', 'Home & Living', 'Education', 'Other'];

function initials(name: string) {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map(part => part[0]).join('').toUpperCase() || 'T';
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value));
}

function formatMessageTime(value: string) {
  const date = new Date(value);
  const now = new Date();
  const isToday = date.toDateString() === now.toDateString();
  return isToday
    ? new Intl.DateTimeFormat(undefined, { timeStyle: 'short' }).format(date)
    : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(date);
}

function formatMessageDay(value: string) {
  const date = new Date(value);
  const today = new Date();
  const yesterday = new Date(today);
  yesterday.setDate(today.getDate() - 1);
  if (date.toDateString() === today.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return new Intl.DateTimeFormat(undefined, { weekday: 'long', month: 'short', day: 'numeric', year: date.getFullYear() === today.getFullYear() ? undefined : 'numeric' }).format(date);
}

const MEDIA_BUCKETS = ['avatars', 'posts', 'videos', 'trelqo-media'] as const;
type MediaBucket = typeof MEDIA_BUCKETS[number];

function storageBucketFromUrl(mediaUrl: string | null): MediaBucket | null {
  if (!mediaUrl) return null;
  for (const bucket of MEDIA_BUCKETS) {
    if (mediaUrl.includes(`/storage/v1/object/public/${bucket}/`) || mediaUrl.includes(`/storage/v1/object/sign/${bucket}/`)) return bucket;
  }
  return null;
}

function storagePathFromPublicUrl(publicUrl: string | null, bucket = 'trelqo-media'): string | null {
  if (!publicUrl) return null;
  const markers = [`/storage/v1/object/public/${bucket}/`, `/storage/v1/object/sign/${bucket}/`];
  const marker = markers.find(item => publicUrl.includes(item));
  const index = marker ? publicUrl.indexOf(marker) : -1;
  if (index === -1 || !marker) return null;
  const rawPath = publicUrl.slice(index + marker.length).split('?')[0];
  try {
    return rawPath ? decodeURIComponent(rawPath) : null;
  } catch {
    return rawPath || null;
  }
}

async function cachedSignedImageUrls(bucket: MediaBucket, paths: Iterable<string>) {
  return db ? getCachedSignedStorageUrls(db, bucket, paths) : new Map<string, string>();
}

function cachedSignedImageUrl(bucket: MediaBucket, path: string) {
  return db ? getCachedSignedStorageUrl(db, bucket, path) : Promise.resolve(null);
}

const reactionOptions = ['❤️', '😂', '👍', '😮', '😢', '🙏'] as const;

function formatMediaTime(value: number) {
  if (!Number.isFinite(value) || value < 0) return '0:00';
  const minutes = Math.floor(value / 60);
  const seconds = Math.floor(value % 60).toString().padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function safeLink(value: string) {
  try {
    const url = new URL(value);
    return (url.protocol === 'http:' || url.protocol === 'https:') && Boolean(url.hostname) && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

async function optimizePhotoForUpload(file: File, maxDimension = 1080, forceWebp = false): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, maxDimension / Math.max(bitmap.width, bitmap.height));
    // Animated WebP ko canvas se guzarne par animation khatam ho jati hai
    if (file.type === 'image/webp' && (await file.slice(0, 64).text()).includes('ANIM')) {
      bitmap.close();
      return file;
    }
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const context = canvas.getContext('2d');
    if (!context) { bitmap.close(); return file; }
    context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close();
    const encode = (type: string) => new Promise<Blob | null>(resolve => canvas.toBlob(resolve, type, 0.8));
    let blob = await encode('image/webp');
    // Kuch browsers (Safari) WebP nahi banate; JPEG photo ko JPEG mein hi compress karo
    if (blob?.type !== 'image/webp' && file.type === 'image/jpeg') blob = await encode('image/jpeg');
    if (!blob || blob.size >= file.size) return file;
    const extension = blob.type === 'image/jpeg' ? 'jpg' : blob.type === 'image/png' ? 'png' : 'webp';
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.${extension}`, { type: blob.type, lastModified: file.lastModified });
  } catch {
    return file;
  }
}

async function createVideoThumbnail(file: File): Promise<File | null> {
  const source = URL.createObjectURL(file);
  const video = document.createElement('video');
  video.muted = true;
  video.playsInline = true;
  video.preload = 'metadata';
  try {
    video.src = source;
    await new Promise<void>((resolve, reject) => {
      const timer = window.setTimeout(() => reject(new Error('Video thumbnail timed out.')), 12000);
      video.onloadedmetadata = () => {
        video.currentTime = Math.min(0.5, Math.max(0, video.duration * 0.1));
      };
      video.onseeked = () => { window.clearTimeout(timer); resolve(); };
      video.onerror = () => { window.clearTimeout(timer); reject(new Error('Could not read this video.')); };
      video.load();
    });
    const maxWidth = 960;
    const scale = Math.min(1, maxWidth / video.videoWidth);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(video.videoWidth * scale));
    canvas.height = Math.max(1, Math.round(video.videoHeight * scale));
    const context = canvas.getContext('2d');
    if (!context) return null;
    context.drawImage(video, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.78));
    return blob ? new File([blob], `${file.name.replace(/\.[^.]+$/, '')}-thumbnail.webp`, { type: 'image/webp' }) : null;
  } catch {
    return null;
  } finally {
    video.removeAttribute('src');
    video.load();
    URL.revokeObjectURL(source);
  }
}

function normalizeLink(value: string | null | undefined) {
  const trimmed = (value ?? '').trim();
  if (!trimmed) return '';
  return safeLink(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
}

function normalizeSearchText(value: string) {
  return value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim().replace(/^@/, '').replace(/\s+/g, ' ');
}

function searchRelevance(query: string, candidate: string) {
  const normalizedQuery = normalizeSearchText(query);
  const normalizedCandidate = normalizeSearchText(candidate);
  if (!normalizedQuery || !normalizedCandidate) return 0;
  if (normalizedCandidate === normalizedQuery) return 1000;
  if (normalizedCandidate.startsWith(normalizedQuery)) return 800;
  if (normalizedCandidate.includes(normalizedQuery)) return 600;
  const queryWords = normalizedQuery.split(/\s+/);
  const candidateWords = normalizedCandidate.split(/\s+/);
  const matchedWords = queryWords.filter(word => candidateWords.some(candidateWord =>
    candidateWord.startsWith(word) || candidateWord.includes(word),
  )).length;
  return matchedWords === queryWords.length ? 400 : matchedWords ? matchedWords * 100 : 0;
}

function errorText(error: unknown) {
  if (error && typeof error === 'object' && 'message' in error) return String(error.message);
  return String(error);
}

function publishErrorMessage(error: unknown) {
  const details = errorText(error);
  const code = error && typeof error === 'object' && 'code' in error ? String(error.code) : '';
  const name = error instanceof Error ? error.name : '';
  console.error('Trelqo media publish failed', { name, code, message: details });
  if (/daily image\/video posting limit/.test(details)) return details;
  if (name === 'TypeError' && /fetch|network|failed to fetch/i.test(details)) return 'Network connection failed during upload. Check your connection and try again.';
  if (code === '42501' || /row-level security|permission denied|not authorized/i.test(details)) return 'Supabase denied this upload or publish. Check that the latest post and story storage migrations are applied and that your account is active.';
  if (/jwt|token.*expired|session.*expired/i.test(details)) return 'Your sign-in session expired. Sign in again before uploading.';
  if (/\b413\b|maximum size exceeded/i.test(details)) {
    return 'Supabase rejected this file because it exceeds the project upload limit. Reduce the file size or raise the global limit in Supabase Storage settings.';
  }
  return `Publish failed: ${details}`;
}

function uploadResumableMedia(
  file: File,
  path: string,
  accessToken: string,
  onProgress: (percent: number) => void,
  bucket = 'trelqo-media',
  signal?: AbortSignal,
  cacheControl = '31536000',
) {
  if (!url || !key) return Promise.reject(new Error('Supabase is not configured.'));
  return new Promise<void>((resolve, reject) => {
    let settled = false;
    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      signal?.removeEventListener('abort', handleAbort);
      callback();
    };
    let upload: Upload | null = null;
    const handleAbort = () => {
      void upload?.abort(true);
      finish(() => reject(new DOMException('Upload cancelled.', 'AbortError')));
    };
    upload = new Upload(file, {
      endpoint: `${url}/storage/v1/upload/resumable`,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: { authorization: `Bearer ${accessToken}`, apikey: key },
      metadata: {
        bucketName: bucket,
        objectName: path,
        contentType: file.type,
        cacheControl,
      },
      chunkSize: 6 * 1024 * 1024,
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      onProgress: (uploaded, total) => onProgress(Math.floor((uploaded / total) * 100)),
      onError: error => finish(() => reject(error)),
      onSuccess: () => finish(resolve),
    });
    signal?.addEventListener('abort', handleAbort, { once: true });
    if (signal?.aborted) { handleAbort(); return; }
    upload.start();
  });
}

async function uploadStorageObject(
  client: SupabaseClient,
  bucket: MediaBucket,
  path: string,
  file: File,
  accessToken: string,
  onProgress?: (percent: number) => void,
) {
  if (file.size > 6 * 1024 * 1024) {
    await uploadResumableMedia(file, path, accessToken, percent => onProgress?.(percent), bucket);
    return;
  }
  let lastError: Error | null = null;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const { error } = await client.storage.from(bucket).upload(path, file, {
      contentType: file.type,
      cacheControl: '31536000',
      upsert: true,
    });
    if (!error) { onProgress?.(100); return; }
    lastError = error;
    if (attempt < 2) await new Promise(resolve => window.setTimeout(resolve, 350 * (attempt + 1)));
  }
  throw lastError ?? new Error('Upload failed. Please try again.');
}

async function uploadResponsiveImage(
  client: SupabaseClient,
  bucket: MediaBucket,
  basePath: string,
  file: File,
  accessToken: string,
  onProgress?: (percent: number) => void,
  variantWidths?: readonly number[],
): Promise<{ primaryPath: string; paths: string[] }> {
  const variants = await createImageVariants(file, variantWidths);
  if (!variants.length) {
    await uploadStorageObject(client, bucket, basePath, file, accessToken, onProgress);
    return { primaryPath: basePath, paths: [basePath] };
  }
  const prefix = basePath.replace(/\.[^/.]+$/, '');
  const uploaded: string[] = [];
  try {
    for (const [index, variant] of variants.entries()) {
      const path = `${prefix}.w${variant.width}.webp`;
      await uploadStorageObject(client, bucket, path, variant.file, accessToken, percent => {
        onProgress?.(Math.floor(((index + percent / 100) / variants.length) * 100));
      });
      uploaded.push(path);
    }
    const largest = variants.reduce((best, item) => item.width > best.width ? item : best, variants[0]);
    return { primaryPath: `${prefix}.w${largest.width}.webp`, paths: uploaded };
  } catch (error) {
    if (uploaded.length) await client.storage.from(bucket).remove(uploaded);
    throw error;
  }
}

function extractHashtags(content: string | null | undefined): string[] {
  return Array.from(new Set((content?.match(/#([A-Za-z0-9_]+)/g) ?? []).map(tag => tag.slice(1).toLowerCase())));
}

function SignedImage({ src, alt, className, onError }: { src?: string | null; alt: string; className?: string; onError?: () => void }) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [signedSrcSet, setSignedSrcSet] = useState<string | undefined>();
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  const [nearViewport, setNearViewport] = useState(false);
  const placeholderRef = useRef<HTMLSpanElement>(null);
  const isAvatar = Boolean(className?.split(/\s+/).includes('avatar-image'));
  useEffect(() => {
    if (!placeholderRef.current || typeof IntersectionObserver === 'undefined') {
      setNearViewport(true);
      return;
    }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) {
        setNearViewport(true);
        observer.disconnect();
      }
    }, { rootMargin: isAvatar ? '160px' : '320px' });
    observer.observe(placeholderRef.current);
    return () => observer.disconnect();
  }, [isAvatar, src]);
  useEffect(() => {
    setFailed(false);
    setSignedUrl(null);
    setSignedSrcSet(undefined);
    if (!src) {
      return;
    }
    const bucket = storageBucketFromUrl(src);
    const path = bucket ? storagePathFromPublicUrl(src, bucket) : null;
    if (!path) {
      setSignedUrl(src);
      return;
    }
    if (!nearViewport) return;
    let active = true;
    void (async () => {
      if (!db) {
        setSignedUrl(src);
        return;
      }
      const variantPaths = responsiveImageVariantPaths(path, isAvatar);
      const signedVariants = await cachedSignedImageUrls(bucket!, variantPaths);
      if (!active) return;
      const signed = signedVariants.get(path) ?? null;
      if (!signed) {
        setFailed(true);
        setSignedUrl(null);
        onError?.();
      } else {
        setSignedUrl(signed);
        if (variantPaths.length > 1) {
          const candidates = variantPaths.flatMap(variantPath => {
            const url = signedVariants.get(variantPath);
            const width = Number(variantPath.match(/\.w(\d+)\.webp$/i)?.[1] ?? 0);
            return url && width ? [`${url} ${width}w`] : [];
          });
          setSignedSrcSet(candidates.length > 1 ? candidates.join(', ') : undefined);
        }
      }
    })();
    return () => {
      active = false;
    };
  }, [src, retryCount, isAvatar, nearViewport]);
  if (failed) {
    return <span className={`media-unavailable ${className ?? ''}`} role="button" tabIndex={0} aria-label="Image unavailable. Activate to retry." onClick={() => setRetryCount(value => value + 1)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') setRetryCount(value => value + 1); }} />;
  }
  if (!signedUrl) return <span ref={placeholderRef} className={`media-loading ${className ?? ''}`} role="status" aria-label={alt} />;
  return <img src={signedUrl} srcSet={signedSrcSet} sizes={isAvatar ? '48px' : responsiveImageSizes()} alt={alt} className={className} loading={isAvatar ? 'eager' : 'lazy'} decoding="async" fetchPriority={isAvatar ? 'high' : 'auto'} onError={() => { setFailed(true); onError?.(); }} />;
}

function SignedVideo({ src, className, ...props }: { src?: string | null; className?: string } & Omit<VideoHTMLAttributes<HTMLVideoElement>, 'src'>) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [signFailed, setSignFailed] = useState(false);
  const [nearViewport, setNearViewport] = useState(false);
  const placeholderRef = useRef<HTMLSpanElement>(null);
  const [signedPoster, setSignedPoster] = useState<string | undefined>(undefined);
  const poster = props.poster;
  useEffect(() => {
    setSignedPoster(undefined);
    if (!poster || !nearViewport) return;
    const bucket = storageBucketFromUrl(poster);
    const path = bucket ? storagePathFromPublicUrl(poster, bucket) : null;
    if (!path) { setSignedPoster(poster); return; }
    let active = true;
    void cachedSignedImageUrl(bucket!, path).then(url => { if (active) setSignedPoster(url ?? undefined); });
    return () => { active = false; };
  }, [poster, nearViewport]);
  useEffect(() => {
    setNearViewport(false);
    if (!placeholderRef.current || typeof IntersectionObserver === 'undefined') { setNearViewport(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setNearViewport(true); observer.disconnect(); }
    }, { rootMargin: '300px' });
    observer.observe(placeholderRef.current);
    return () => observer.disconnect();
  }, [src]);
  useEffect(() => {
    setSignFailed(false);
    setSignedUrl(null);
    if (!src) {
      return;
    }
    const bucket = storageBucketFromUrl(src);
    const path = bucket ? storagePathFromPublicUrl(src, bucket) : null;
    if (!path) {
      setSignedUrl(src);
      return;
    }
    if (!nearViewport) return;
    let active = true;
    void (async () => {
      if (!db) {
        setSignedUrl(src);
        return;
      }
      const url = await cachedSignedImageUrl(bucket!, path);
      if (!active) return;
      if (!url) {
        setSignFailed(true);
        setSignedUrl(null);
      } else setSignedUrl(url);
    })();
    return () => {
      active = false;
    };
  }, [src, nearViewport]);
  if (signFailed) return <span className={`media-unavailable ${className ?? ''}`} role="img" aria-label="Video unavailable" />;
  if (!signedUrl) return <span ref={placeholderRef} className={`media-loading ${className ?? ''}`} role="status" aria-label="Loading video" />;
  return <video preload="none" {...props} poster={signedPoster} src={signedUrl} className={className} />;
}

const feedVideoVisibility = new Map<HTMLVideoElement, number>();

type FeedVolumePreference = { volume: number; muted: boolean };
const HOME_FEED_VOLUME_STORAGE_KEY = 'trelqo:home-feed-volume:v1';
const DEFAULT_HOME_FEED_VOLUME: FeedVolumePreference = { volume: 1, muted: true };
let homeFeedVolumePreference = DEFAULT_HOME_FEED_VOLUME;
let homeFeedVolumeInitialized = false;
const homeFeedVolumeListeners = new Set<() => void>();

function subscribeHomeFeedVolume(listener: () => void) {
  homeFeedVolumeListeners.add(listener);
  return () => homeFeedVolumeListeners.delete(listener);
}

function getHomeFeedVolumeSnapshot() {
  return homeFeedVolumePreference;
}

function initializeHomeFeedVolume() {
  if (homeFeedVolumeInitialized) return;
  homeFeedVolumeInitialized = true;
  try {
    const stored = window.localStorage.getItem(HOME_FEED_VOLUME_STORAGE_KEY);
    if (stored) {
      const parsed = JSON.parse(stored) as Partial<FeedVolumePreference>;
      const volume = typeof parsed.volume === 'number' && Number.isFinite(parsed.volume)
        ? Math.max(0, Math.min(1, parsed.volume))
        : DEFAULT_HOME_FEED_VOLUME.volume;
      homeFeedVolumePreference = { volume, muted: typeof parsed.muted === 'boolean' ? parsed.muted || volume === 0 : volume === 0 };
    }
  } catch {
    homeFeedVolumePreference = DEFAULT_HOME_FEED_VOLUME;
  }
  homeFeedVolumeListeners.forEach(listener => listener());
}

function setHomeFeedVolumePreference(preference: FeedVolumePreference) {
  homeFeedVolumeInitialized = true;
  const volume = Math.max(0, Math.min(1, preference.volume));
  homeFeedVolumePreference = { volume, muted: preference.muted || volume === 0 };
  homeFeedVolumeListeners.forEach(listener => listener());
  try {
    window.localStorage.setItem(HOME_FEED_VOLUME_STORAGE_KEY, JSON.stringify(homeFeedVolumePreference));
  } catch {
    // Keep the in-memory setting for this session when storage is unavailable.
  }
}

function updateFeedVideoPlayback(video: HTMLVideoElement, ratio: number) {
  if (ratio > 0) feedVideoVisibility.set(video, ratio);
  else { feedVideoVisibility.delete(video); video.dataset.active = 'false'; video.pause(); }
  const activeVideo = [...feedVideoVisibility.entries()]
    .filter(([, visibility]) => visibility >= 0.5)
    .sort((left, right) => right[1] - left[1])[0]?.[0];
  feedVideoVisibility.forEach((_, candidate) => {
    candidate.dataset.active = String(candidate === activeVideo);
    if (candidate !== activeVideo) candidate.pause();
    else if (candidate.paused) setTimeout(() => {
      if (candidate.dataset.active === 'true' && feedVideoVisibility.has(candidate)) void candidate.play().catch(() => {});
    }, 1000);
  });
}

type VideoVolumeControlProps = {
  volume: number;
  muted: boolean;
  label: string;
  onToggleMute: () => void;
  onVolumeChange: (volume: number) => void;
  className?: string;
  expanded?: boolean;
  onExpandedChange?: (expanded: boolean) => void;
  controlRef?: (element: HTMLDivElement | null) => void;
};

function VideoVolumeControl({ volume, muted, label, onToggleMute, onVolumeChange, className = '', expanded, onExpandedChange, controlRef }: VideoVolumeControlProps) {
  const [localExpanded, setLocalExpanded] = useState(false);
  const isExpanded = expanded ?? localExpanded;
  const setExpanded = onExpandedChange ?? setLocalExpanded;
  const hoverAvailable = () => typeof window !== 'undefined' && window.matchMedia('(hover: hover) and (pointer: fine)').matches;
  const level = muted ? 0 : Math.round(volume * 100);
  return <div
    ref={controlRef}
    className={`video-volume-control ${isExpanded ? 'is-expanded' : ''} ${className}`}
    role="group"
    aria-label={`${label} volume control`}
    onMouseEnter={() => { if (hoverAvailable()) setExpanded(true); }}
    onMouseLeave={() => { if (hoverAvailable()) setExpanded(false); }}
    onPointerDown={event => event.stopPropagation()}
    onClick={event => event.stopPropagation()}
    onKeyDown={event => event.stopPropagation()}
  >
    <div className="video-volume-panel" role="group" aria-label={`${label} volume`} aria-hidden={!isExpanded}>
      <input
        type="range"
        min="0"
        max="1"
        step="0.01"
        value={level / 100}
        disabled={!isExpanded}
        aria-label={`${label} volume`}
        style={{ '--volume-level': `${level}%` } as React.CSSProperties}
        onChange={event => onVolumeChange(event.currentTarget.valueAsNumber)}
      />
      <output aria-live="off">{level}%</output>
    </div>
    <button
      type="button"
      className="video-volume-button"
      aria-label={`${label}: ${muted || volume === 0 ? 'muted' : `${level}%`}. ${hoverAvailable() ? 'Click to mute or unmute.' : isExpanded ? 'Tap to close volume slider.' : 'Tap to adjust volume.'}`}
      aria-pressed={muted || volume === 0}
      aria-expanded={isExpanded}
      title={muted || volume === 0 ? 'Sound off' : `${level}% volume`}
      onClick={() => { if (hoverAvailable()) onToggleMute(); else setExpanded(!isExpanded); }}
    >
      <Icon name={muted || volume === 0 ? 'volume-x' : volume < 0.5 ? 'volume-low' : 'volume'} size={18} />
    </button>
  </div>;
}

function FeedAutoVideo({ src, poster, className, homeFeed = false }: { src: string; poster?: string | null; className?: string; homeFeed?: boolean }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const [muted, setMuted] = useState(true);
  const [volume, setVolume] = useState(1);
  const sharedVolume = useSyncExternalStore(subscribeHomeFeedVolume, getHomeFeedVolumeSnapshot, () => DEFAULT_HOME_FEED_VOLUME);
  const activeVolume = homeFeed ? sharedVolume.volume : volume;
  const activeMuted = homeFeed ? sharedVolume.muted : muted;

  useEffect(() => {
    if (homeFeed) initializeHomeFeedVolume();
  }, [homeFeed]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    video.volume = activeVolume;
    video.muted = activeMuted;
  }, [activeMuted, activeVolume, homeFeed, src]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    const observer = new IntersectionObserver(entries => {
      const entry = entries[0];
      updateFeedVideoPlayback(video, entry?.isIntersecting ? entry.intersectionRatio : 0);
    }, { threshold: [0, 0.5, 0.75] });
    observer.observe(video);
    return () => {
      observer.disconnect();
      updateFeedVideoPlayback(video, 0);
    };
  }, []);

  return <div className="feed-autoplay-video-wrap">
    <video preload="none" ref={videoRef} className={className} src={src} poster={poster ?? undefined} muted={activeMuted} playsInline loop />
    <VideoVolumeControl
      className="feed-video-volume-control"
      label={homeFeed ? 'Home feed video' : 'Video'}
      volume={activeVolume}
      muted={activeMuted}
      onToggleMute={() => {
        if (homeFeed) setHomeFeedVolumePreference({ ...sharedVolume, muted: !sharedVolume.muted, volume: sharedVolume.muted && sharedVolume.volume === 0 ? 0.7 : sharedVolume.volume });
        else {
          const shouldUnmute = muted || volume === 0;
          if (shouldUnmute && volume === 0) setVolume(0.7);
          setMuted(!shouldUnmute);
        }
      }}
      onVolumeChange={nextVolume => {
        if (homeFeed) setHomeFeedVolumePreference({ ...sharedVolume, volume: nextVolume, muted: nextVolume === 0 });
        else { setVolume(nextVolume); setMuted(nextVolume === 0); }
      }}
    />
  </div>;
}

function SignedAudio({ src }: { src: string }) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  useEffect(() => {
    const path = storagePathFromPublicUrl(src, 'trelqo-media');
    if (!path || !db) { setSignedUrl(src); return; }
    let active = true;
    void db.storage.from('trelqo-media').createSignedUrl(path, 3600).then(({ data }) => {
      if (active) setSignedUrl(data?.signedUrl ?? src);
    });
    return () => { active = false; };
  }, [src]);
  return signedUrl ? <audio controls preload="metadata" src={signedUrl} /> : <span className="muted small">Loading audio…</span>;
}

function emptyProfile(id: string): Profile {
  return {
    id, username: '', name: 'Member', headline: '', bio: '', skills: '', location: '',
    avatar_url: null, cover_url: null, website: '', instagram_url: '',
    linkedin_url: '', youtube_url: '', links: [], message_privacy: 'everyone',
  };
}

function Avatar({ name, src, size = 'normal', className: extraClass = '' }: { name: string; src?: string | null; size?: 'normal' | 'large'; className?: string }) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [src]);
  const className = `avatar ${size === 'large' ? 'avatar-large' : ''} ${extraClass}`.trim();
  return src && !imageFailed
    ? <SignedImage src={src} alt="" className={`${className} avatar-image`} onError={() => setImageFailed(true)} />
    : <span className={className} aria-hidden="true">{initials(name)}</span>;
}

function RecentJoineesRail({ db, userId, following, pending, busyIds, onFollow, onProfile }: {
  db: SupabaseClient;
  userId: string;
  following: Set<string>;
  pending: Set<string>;
  busyIds: Set<string>;
  onFollow: (person: RecentJoinee) => void;
  onProfile: (userId: string) => void;
}) {
  const [people, setPeople] = useState<RecentJoinee[]>([]);
  const [hasMore, setHasMore] = useState(true);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [unfollowOpenId, setUnfollowOpenId] = useState('');
  const railRef = useRef<HTMLDivElement>(null);
  const loadingRef = useRef(false);
  const cursorRef = useRef<{ created_at: string; id: string } | null>(null);
  const hasMoreRef = useRef(true);
  const dragRef = useRef<{ x: number; left: number; moved: boolean } | null>(null);

  const loadMore = useCallback(async () => {
    if (loadingRef.current || !hasMoreRef.current) return;
    loadingRef.current = true;
    setLoading(true);
    setError('');
    const { data, error: loadError } = await db.rpc('get_recent_joinees_page', {
      before_created_at: cursorRef.current?.created_at ?? null,
      before_user_id: cursorRef.current?.id ?? null,
      page_limit: 12,
    });
    if (loadError) setError(loadError.message);
    else {
      const result = data as { items?: RecentJoinee[]; hasMore?: boolean; nextCursor?: { created_at: string; id: string } | null };
      const incoming = (result.items ?? []).filter(person => person.id !== userId);
      setPeople(current => [...current, ...incoming.filter(person => !current.some(item => item.id === person.id))]);
      cursorRef.current = result.nextCursor ?? null;
      hasMoreRef.current = Boolean(result.hasMore);
      setHasMore(hasMoreRef.current);
    }
    loadingRef.current = false;
    setLoading(false);
  }, [db, userId]);

  useEffect(() => { void loadMore(); }, [loadMore]);
  const scroll = (direction: -1 | 1) => railRef.current?.scrollBy({ left: direction * Math.max(280, (railRef.current?.clientWidth ?? 350) * .8), behavior: 'smooth' });
  const maybeLoadNext = () => {
    const rail = railRef.current;
    if (rail && rail.scrollWidth - rail.scrollLeft - rail.clientWidth < 380 && hasMoreRef.current) void loadMore();
  };
  const visiblePeople = people;

  return <section className="card recent-joinees-section" aria-labelledby="recent-joinees-heading">
      <DailyLimit db={db} kind="follow" refresh={following.size + pending.size} />
    <div className="recent-joinees-heading"><div><p className="eyebrow">NEW TO Qlipzagram</p><h2 id="recent-joinees-heading">Recent Joinees</h2><p className="muted small">Say hello to people you do not follow yet, including members who joined earlier.</p></div><div className="recent-joinees-arrows"><button type="button" aria-label="Scroll recent joinees left" onClick={() => scroll(-1)}>←</button><button type="button" aria-label="Scroll recent joinees right" onClick={() => scroll(1)}>→</button></div></div>
    {error && <p className="status-message" role="status">Recent members could not load: {error} <button className="text-button" onClick={() => void loadMore()}>Retry</button></p>}
    {loading && !people.length && <div className="recent-joinees-track" aria-label="Loading recent members">{[0, 1, 2, 3].map(item => <div className="recent-joinee-skeleton" key={item} />)}</div>}
    {!loading && !error && !visiblePeople.length && <p className="muted small">No new members to suggest right now.</p>}
    {!!visiblePeople.length && <div className="recent-joinees-track" ref={railRef} onScroll={maybeLoadNext} onMouseDown={event => {
      if (event.button !== 0 || (event.target as HTMLElement).closest('button')) return;
      dragRef.current = { x: event.clientX, left: event.currentTarget.scrollLeft, moved: false };
    }} onMouseMove={event => {
      if (!dragRef.current) return;
      const delta = event.clientX - dragRef.current.x;
      if (Math.abs(delta) > 4) dragRef.current.moved = true;
      event.currentTarget.scrollLeft = dragRef.current.left - delta;
    }} onMouseUp={() => { if (!dragRef.current?.moved) dragRef.current = null; }} onMouseLeave={() => { if (!dragRef.current?.moved) dragRef.current = null; }} onClickCapture={event => {
      if (dragRef.current?.moved) { event.preventDefault(); event.stopPropagation(); dragRef.current = null; }
    }}>
      {visiblePeople.map(person => {
        const isFollowing = following.has(person.id);
        const isPending = pending.has(person.id);
        const busy = busyIds.has(person.id);
        return <article className="recent-joinee-card" key={person.id}>
          <button type="button" className="recent-joinee-identity" onClick={() => onProfile(person.id)}><Avatar name={person.name} src={person.avatar_url} size="large"/><span className="recent-joinee-welcome">Welcome</span><strong>{person.name}<VerifiedMark badge={person.verification_badge} /></strong><small>@{person.username}</small><small className="muted">{Number(person.follower_count).toLocaleString()} followers</small></button>
          {isFollowing ? (
            <div className="recent-joinee-follow-actions">
              <button type="button" className="button button-small button-outline" disabled={busy} onClick={() => setUnfollowOpenId(current => current === person.id ? '' : person.id)}>Following⌄</button>
              {unfollowOpenId === person.id && <button type="button" className="text-button danger" disabled={busy} onClick={() => { if (window.confirm(`Unfollow @${person.username}?`)) onFollow(person); setUnfollowOpenId(''); }}>Unfollow</button>}
            </div>
          ) : isPending ? (
            <div className="recent-joinee-follow-actions">
              <button type="button" className="button button-small button-outline" disabled={busy} onClick={() => setUnfollowOpenId(current => current === person.id ? '' : person.id)}>Requested⌄</button>
              {unfollowOpenId === person.id && <button type="button" className="text-button" disabled={busy} onClick={() => { onFollow(person); setUnfollowOpenId(''); }}>Cancel request</button>}
            </div>
          ) : (
            <button type="button" className="button button-small" disabled={busy} onClick={() => onFollow(person)}>{busy ? 'Saving…' : person.is_private ? 'Request to follow' : 'Follow'}</button>
          )}
        </article>;
      })}
      {loading && people.length > 0 && <div className="recent-joinee-loading">Loading more…</div>}
    </div>}
    {hasMore && !error && <button type="button" className="text-button recent-joinees-load-more" disabled={loading} onClick={() => void loadMore()}>{loading ? 'Loading members…' : 'Load more members'}</button>}
  </section>;
}

function VerifiedMark({ badge, rewardBadge }: { badge?: Profile['verification_badge']; rewardBadge?: Profile['reward_badge'] }) {
  const title = badge ? `${badge[0].toUpperCase()}${badge.slice(1)} verified` : '';
  return <>{badge && <VerifiedSeal colour={badge} title={title} />}{rewardBadge === 'diamond' && <span className="verified-badge verified-diamond-reward" role="img" aria-label="Diamond collectible reward badge; not identity verification" title="Diamond collectible reward">◆</span>}</>;
}

function ReelCaption({ text, expanded, onToggle, onHashtag, onMention }: { text: string; expanded: boolean; onToggle: () => void; onHashtag: (tag: string) => void; onMention: (username: string) => void }) {
  const long = text.length > 100 || text.split('\n').length > 2;
  const shown = long && !expanded ? `${text.slice(0, 100).split('\n').slice(0, 2).join('\n').trimEnd()}…` : text;
  return <p className={expanded ? 'expanded' : ''}>
    {shown.split(/((?<![\w.])[#@][A-Za-z0-9_]+)/g).map((part, index) => /^[#@]\w+$/.test(part)
      ? <button type="button" key={index} className="reel-link" onClick={() => part.startsWith('#') ? onHashtag(part) : onMention(part.slice(1))}>{part}</button>
      : <span key={index}>{part}</span>)}
    {long && <button type="button" className="caption-expand" onClick={onToggle}>{expanded ? ' less' : ' more'}</button>}
  </p>;
}

function CaptionWithHashtags({ content, onHashtag }: { content: string; onHashtag?: (tag: string) => void }) {
  const parts = content.split(/(#[a-zA-Z0-9_]+)/g);

  return (
    <p className="post-content">
      {parts.map((part, index) =>
        /^#[a-zA-Z0-9_]+$/.test(part) && onHashtag ? (
          <button key={index} type="button" className="hashtag" onClick={() => onHashtag(part)}>
            {part}
          </button>
        ) : (
          <span key={index}>{part}</span>
        ),
      )}
    </p>
  );
}

function PostMediaGallery({ post }: { post: Post }) {
  const media = [...new Set([...(post.media_urls ?? []), ...(post.media_url ? [post.media_url] : [])])];
  if (!media.length) return null;
  return <div className={`post-carousel ${media.length === 1 ? 'post-carousel-single' : ''}`} aria-label={`${media.length} post ${media.length === 1 ? 'image' : 'images'}`}>
    {media.map((src, index) => <SignedImage key={`${post.id}-${index}`} className="post-media" src={src} alt={`Post image ${index + 1} of ${media.length}`} />)}
  </div>;
}

// One request per author per minute, shared by all of that author's post cards.
const cosmeticsCache = new Map<string, { at: number; keys: Promise<string[]> }>();
function useCosmetics(ownerId: string) {
  const [keys, setKeys] = useState<string[]>([]);
  useEffect(() => {
    if (!db) return;
    let active = true;
    let entry = cosmeticsCache.get(ownerId);
    if (!entry || Date.now() - entry.at > 60_000) {
      entry = { at: Date.now(), keys: Promise.resolve(db.rpc('get_profile_cosmetics', { target_user: ownerId })).then(({ data, error }) => error ? [] : (data ?? []) as string[]) };
      cosmeticsCache.set(ownerId, entry);
    }
    void entry.keys.then(next => { if (active) setKeys(next); });
    return () => { active = false; };
  }, [ownerId]);
  return keys;
}

function PostCard({
  post, comments, commentCount, commentsLoaded, commentsLoading, hasMoreComments, onLoadComments, liked, saved, following, canFollow, isOwner, currentUserId,
  onLike, onSave, onFollow, onComment, onDeletePost, onDeleteComment, onEditComment, onProfile, onOpenReel,
  onShare, onShowLikes, onReport, onHashtag, onRecommendationFeedback, onEditPost, onCopyLink, onAddToStory, onDownload, homeFeedPost = false,
  onToggleComments, onBlock,
}: {
  post: Post;
  comments: Comment[];
  commentCount: number | null;
  commentsLoaded: boolean;
  commentsLoading: boolean;
  hasMoreComments: boolean;
  onLoadComments: () => void;
  liked: boolean;
  saved: boolean;
  following: boolean;
  canFollow: boolean;
  isOwner: boolean;
  currentUserId: string;
  onLike: () => void;
  onSave: () => void;
  onFollow: () => void;
  onComment: (content: string, parentId?: string | null) => Promise<boolean>;
  onDeletePost: () => void;
  onDeleteComment: (commentId: string) => void;
  onEditComment?: (commentId: string, content: string) => Promise<boolean>;
  onProfile: (profileId: string) => void;
  onOpenReel: (postId: string) => void;
  onShare?: () => void;
  onShowLikes?: () => void;
  onReport?: () => void;
  onHashtag?: (tag: string) => void;
  onRecommendationFeedback?: (post: Post, feedback: 'not_interested' | 'less_like_this' | 'more_like_this' | 'hide_creator' | 'mute_hashtag', hashtag?: string) => void;
  onEditPost?: (post: Post, step?: number) => void;
  onCopyLink?: (post: Post) => void;
  onAddToStory?: (post: Post) => void;
  onDownload?: (post: Post) => void;
  homeFeedPost?: boolean;
  onToggleComments?: (post: Post) => void;
  onBlock?: (userId: string) => void;
}) {
  const saveCount = useSaveCount(db, post.id, saved);
  const [showComments, setShowComments] = useState(false);
  const [comment, setComment] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [editingCommentText, setEditingCommentText] = useState('');
  const [savingCommentEdit, setSavingCommentEdit] = useState(false);
  const [sending, setSending] = useState(false);
  const [postMenuOpen, setPostMenuOpen] = useState(false);
  const postMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!postMenuOpen) return;
    const closeOutside = (event: PointerEvent) => {
      if (!postMenuRef.current?.contains(event.target as Node)) setPostMenuOpen(false);
    };
    const closeEscape = (event: KeyboardEvent) => { if (event.key === 'Escape') setPostMenuOpen(false); };
    window.addEventListener('pointerdown', closeOutside);
    window.addEventListener('keydown', closeEscape);
    return () => {
      window.removeEventListener('pointerdown', closeOutside);
      window.removeEventListener('keydown', closeEscape);
    };
  }, [postMenuOpen]);

  const rootComments = comments.filter(c => !c.parent_id);
  const repliesByParent = new Map<string, Comment[]>();
  comments.filter(c => c.parent_id).forEach(c => {
    const list = repliesByParent.get(c.parent_id!) ?? [];
    list.push(c);
    repliesByParent.set(c.parent_id!, list);
  });

  async function submitComment(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!comment.trim()) return;
    setSending(true);
    if (await onComment(comment.trim(), null)) setComment('');
    setSending(false);
  }

  async function submitReply(event: FormEvent<HTMLFormElement>, parentId: string) {
    event.preventDefault();
    if (!replyText.trim()) return;
    setSending(true);
    if (await onComment(replyText.trim(), parentId)) {
      setReplyText('');
      setReplyingTo(null);
    }
    setSending(false);
  }

  async function submitCommentEdit(event: FormEvent<HTMLFormElement>, commentId: string) {
    event.preventDefault();
    const content = editingCommentText.trim();
    if (!content || !onEditComment) return;
    setSavingCommentEdit(true);
    if (await onEditComment(commentId, content)) setEditingCommentId(null);
    setSavingCommentEdit(false);
  }


  const ownerCosmetics = useCosmetics(post.owner);

  return (
    <article className={`card post-card ${ownerCosmetics.includes('special_post_decorations') ? 'reward-post-decoration' : ''}`}>
      <div className="post-header">
        <CollabLine db={db} postId={post.id} onProfile={onProfile} renderAvatar={(name, src) => <Avatar name={name} src={src} />} owner={{ id: post.owner, username: post.owner_username ?? '', name: post.owner_name ?? null, avatar_url: post.owner_avatar_url ?? null }}>
        <button className="identity-button" onClick={() => onProfile(post.owner)}>
          <Avatar name={post.owner_name} src={post.owner_avatar_url} className={ownerCosmetics.includes('animated_border') ? 'reward-animated-border' : ownerCosmetics.includes('profile_frame') ? 'reward-profile-frame-active' : ''} />
          <span className="grow">
            <strong className={ownerCosmetics.includes('neon_username') ? 'neon-post-name' : ''}>{post.owner_name} <VerifiedMark badge={post.owner_verification_badge} rewardBadge={post.owner_reward_badge} />{ownerCosmetics.includes('profile_decoration') && <span className="reward-decoration">✦</span>}</strong>
            <span className="muted small">{post.owner_username ? `@${post.owner_username} · ` : ''}{formatDate(post.created_at)}</span>
          </span>
        </button>
        </CollabLine>
        {canFollow && <button className={`text-button ${following ? 'following' : ''}`} onClick={onFollow}>
          {following ? 'Following' : 'Follow'}
        </button>}
        <div className="post-menu-wrap" ref={postMenuRef}>
          <button type="button" className="post-menu-trigger" aria-label="Post options" aria-haspopup="menu" aria-expanded={postMenuOpen} onClick={() => setPostMenuOpen(open => !open)}><Icon name="more" /></button>
          {postMenuOpen && <div className="post-context-menu" role="menu" aria-label="Post options">
            {isOwner ? <>
              <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onEditPost?.(post, 1); }}>Edit post</button>
              <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onDeletePost(); }}>Delete post</button>
              <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onSave(); }}>{saved ? 'Unsave post' : 'Save post'}</button>
              {onCopyLink && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onCopyLink(post); }}>Copy link</button>}
              {onShare && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onShare(); }}>Share</button>}
              {post.media_type === 'video' && onDownload && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onDownload(post); }}>Download video</button>}
              {post.media_type === 'image' && (post.media_url || post.media_urls?.length) && onDownload && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onDownload(post); }}>Download image</button>}
              {onAddToStory && post.media_type === 'video' && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onAddToStory(post); }}>Add to Story</button>}
              {onToggleComments && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onToggleComments(post); }}>{post.allow_comments === false ? 'Turn comments on' : 'Turn comments off'}</button>}
              <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onEditPost?.(post, 2); }}>Manage audience</button>
            </> : <>
              <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onSave(); }}>{saved ? 'Unsave post' : 'Save post'}</button>
              {onCopyLink && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onCopyLink(post); }}>Copy link</button>}
              {onShare && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onShare(); }}>Share</button>}
              {post.media_type === 'video' && onDownload && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onDownload(post); }}>Download video</button>}
              {post.media_type === 'image' && (post.media_url || post.media_urls?.length) && onDownload && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onDownload(post); }}>Download image</button>}
              {onAddToStory && post.media_type === 'video' && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onAddToStory(post); }}>Add to Story</button>}
              {onReport && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onReport(); }}>Report post</button>}
              {onRecommendationFeedback && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onRecommendationFeedback(post, 'not_interested'); }}>Not interested</button>}
              {onRecommendationFeedback && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onRecommendationFeedback(post, 'less_like_this'); }}>Show less like this</button>}
              {onBlock && <button type="button" role="menuitem" className="post-menu-danger" onClick={() => { setPostMenuOpen(false); onBlock(post.owner); }}>Block user</button>}
            </>}
          </div>}
        </div>
      </div>
      {!homeFeedPost && <CaptionWithHashtags content={post.content} onHashtag={onHashtag} />}
      {post.visibility === 'private' && isOwner && <span className="post-visibility">Private · followers only</span>}
      {(post.media_url || post.media_urls?.length) && (post.media_type === 'video'
        ? <div className={homeFeedPost ? 'home-feed-video-preview' : 'reel-preview'} role="button" tabIndex={0} onClick={() => onOpenReel(post.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpenReel(post.id); } }} aria-label="Open reel">
          <FeedAutoVideo className="post-media" src={post.media_url!} poster={post.thumbnail_url} homeFeed={homeFeedPost} />
          {!homeFeedPost && <span><Icon name="play" /> Open reel</span>}
        </div>
        : <PostMediaGallery post={post} />)}
      {db && <PostPoll key={post.id} db={db} postId={post.id} userId={currentUserId} isOwner={isOwner} />}
      <div className="post-actions">
        <button className={liked ? 'action active' : 'action'} onClick={onLike}><Icon name="heart" /> {!post.hide_like_count && <span>{post.like_count}</span>}</button>
        <button className="action" onClick={() => { const opening = !showComments; setShowComments(opening); if (opening && !commentsLoaded) onLoadComments(); }}><Icon name="message" /> <span>{post.allow_comments === false ? 'Comments off' : commentCount === null ? 'Comments' : `${commentCount} comments`}</span></button>
        {onShare && <button className="action" onClick={onShare}><Icon name="send" /> Share</button>}
        <button className={saved ? 'action active' : 'action'} onClick={onSave}><Icon name="bookmark" /> {!!saveCount && <span>{saveCount}</span>} {saved ? 'Saved' : 'Save'}</button>
      </div>
      {!post.hide_like_count && post.like_count > 0 && onShowLikes && <button type="button" className="liked-by-line" onClick={onShowLikes}>{liked ? (post.like_count > 1 ? <>Liked by <b>you</b> and <b>{post.like_count - 1} others</b></> : <>Liked by <b>you</b></>) : <>Liked by <b>{post.like_count} {post.like_count > 1 ? 'people' : 'person'}</b></>}</button>}
      {homeFeedPost && <div className="home-feed-post-caption">
        {post.owner_username && <strong>@{post.owner_username}</strong>}
        <CaptionWithHashtags content={post.content} onHashtag={onHashtag} />
      </div>}
      {showComments && (
        <div className="comment-list">
          {!commentsLoaded && commentsLoading && <p className="muted small">Loading comments…</p>}
          {rootComments.map(item => (
            <div className="stack" key={item.id} style={{ gap: 6 }}>
              <div className="comment comment-row">
                {editingCommentId === item.id ? <AppForm className="reply-form" onSubmit={event => void submitCommentEdit(event, item.id)}>
                  <FormInput autoFocus value={editingCommentText} onChange={event => setEditingCommentText(event.target.value)} maxLength={1000} aria-label="Edit comment" />
                  <button type="submit" className="button button-small" disabled={savingCommentEdit || !editingCommentText.trim()}>{savingCommentEdit ? 'Saving…' : 'Save'}</button>
                  <button type="button" className="text-button" onClick={() => setEditingCommentId(null)}>Cancel</button>
                </AppForm> : <span className="comment-body"><Avatar name={item.owner_name} src={item.owner_avatar_url} /><strong>{item.owner_name} <VerifiedMark badge={item.owner_verification_badge} rewardBadge={item.owner_reward_badge} /></strong> {item.content}</span>}
                <span className="row" style={{ gap: 6 }}>
                  <button type="button" className="text-button comment-delete" onClick={() => { setReplyingTo(replyingTo === item.id ? null : item.id); setReplyText(''); }}>Reply</button>
                  {item.owner === currentUserId && (
                    <button type="button" className="text-button comment-delete" onClick={() => { setEditingCommentId(item.id); setEditingCommentText(item.content); }}>Edit</button>
                  )}
                  {item.owner === currentUserId && (
                    <button type="button" className="text-button danger comment-delete" onClick={() => onDeleteComment(item.id)}>Delete</button>
                  )}
                </span>
              </div>
              {(repliesByParent.get(item.id) ?? []).length > 0 && (
                <div className="comment-replies">
                  {(repliesByParent.get(item.id) ?? []).map(reply => (
                    <div className="comment comment-row" key={reply.id}>
                      {editingCommentId === reply.id ? <AppForm className="reply-form" onSubmit={event => void submitCommentEdit(event, reply.id)}>
                        <FormInput autoFocus value={editingCommentText} onChange={event => setEditingCommentText(event.target.value)} maxLength={1000} aria-label="Edit reply" />
                        <button type="submit" className="button button-small" disabled={savingCommentEdit || !editingCommentText.trim()}>{savingCommentEdit ? 'Saving…' : 'Save'}</button>
                        <button type="button" className="text-button" onClick={() => setEditingCommentId(null)}>Cancel</button>
                      </AppForm> : <span className="comment-body"><Avatar name={reply.owner_name} src={reply.owner_avatar_url} /><strong>{reply.owner_name} <VerifiedMark badge={reply.owner_verification_badge} rewardBadge={reply.owner_reward_badge} /></strong> {reply.content}</span>}
                      {reply.owner === currentUserId && (
                        <button type="button" className="text-button comment-delete" onClick={() => { setEditingCommentId(reply.id); setEditingCommentText(reply.content); }}>Edit</button>
                      )}
                      {reply.owner === currentUserId && (
                        <button type="button" className="text-button danger comment-delete" onClick={() => onDeleteComment(reply.id)}>Delete</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {replyingTo === item.id && (
                <AppForm className="reply-form" onSubmit={e => void submitReply(e, item.id)}>
                  <FormInput autoFocus value={replyText} onChange={e => setReplyText(e.target.value)} placeholder={`Reply to ${item.owner_name}…`} maxLength={1000} />
                  <button className="button button-small" disabled={sending || !replyText.trim()}>Reply</button>
                </AppForm>
              )}
            </div>
          ))}
          {!rootComments.length && <p className="muted small">Be the first to comment.</p>}
          {commentsLoaded && hasMoreComments && <button type="button" className="text-button self-start" disabled={commentsLoading} onClick={onLoadComments}>{commentsLoading ? 'Loading…' : 'Load more comments'}</button>}
          {post.allow_comments !== false ? <AppForm className="inline-form" onSubmit={submitComment}>
            <MentionField db={db} value={comment} onChange={(event: any) => setComment(event.target.value)} placeholder="Write a comment" maxLength={1000} />
            <button className="button button-small" disabled={sending || !comment.trim()}>{sending ? 'Sending...' : 'Send'}</button>
          </AppForm> : <p className="muted small">The creator turned comments off for this post.</p>}
        </div>
      )}
    </article>
  );
}

function ListingCard({
  listing, saved, action, isOwner, onSave, onAction, onContact, onDelete, onProfile,
}: {
  listing: Listing;
  saved: boolean;
  action: string | null;
  isOwner: boolean;
  onSave: () => void;
  onAction: (action: 'apply' | 'attend' | 'join') => void;
  onContact: () => void;
  onDelete: () => void;
  onProfile: (profileId: string) => void;
}) {
  const actionName = listing.kind === 'job' ? 'apply' : listing.kind === 'event' ? 'attend' : 'join';
  const actionLabel = listing.kind === 'job'
    ? (action ? 'Applied' : 'Apply now')
    : listing.kind === 'event'
      ? (action ? 'Attending' : 'Attend')
      : (action ? 'Joined' : 'Join');


  return (
    <article className="card listing-card">
      <div className="listing-meta">
        <span className="eyebrow">{listing.category || listing.kind}</span>
        <span className="muted small">{listing.city || 'Remote'}</span>
      </div>
      <h3>{listing.title}</h3>
      <p className="listing-description">{listing.description}</p>
      {listing.details.job_type && <span className="tag">{listing.details.job_type}</span>}
      {listing.details.event_date && <span className="tag">{listing.details.event_date}</span>}
      <div className="listing-footer">
        <button className="identity-button" onClick={() => onProfile(listing.owner)}>
          <Avatar name={listing.owner_name} src={listing.owner_avatar_url} />
          <span><strong>{listing.owner_name}</strong><span className="muted small">{listing.price > 0 ? `Rs ${Number(listing.price).toLocaleString()}` : listing.kind}</span></span>
        </button>
        <div className="row listing-buttons">
          {(listing.kind === 'job' || listing.kind === 'event' || listing.kind === 'community') && !isOwner &&
            <button className="button button-small" onClick={() => onAction(actionName)}>{actionLabel}</button>}
          {!isOwner && <button className="button button-outline button-small" onClick={onContact}>Message</button>}
          {!listing.legacy && <button className={`icon-button ${saved ? 'active' : ''}`} aria-label={saved ? 'Unsave listing' : 'Save listing'} onClick={onSave}>{saved ? '♥' : '♡'}</button>}
          {isOwner && !listing.legacy && <button className="text-button danger" onClick={onDelete}>Delete</button>}
        </div>
      </div>
    </article>
  );
}

function ReelJobCard({ job, onOpen }: { job: JobRecord; onOpen: (jobId: string) => void }) {
  return <article className="reel-slide reel-job-slide">
    <div className="reel-job-card">
      <span className="eyebrow">OPEN ROLE · {job.work_mode.toUpperCase()}</span>
      <div className="reel-job-company">
        {job.company_logo ? <img src={job.company_logo} alt="" /> : <span>{job.company_name.slice(0, 2).toUpperCase()}</span>}
        <strong>{job.company_name}</strong>
      </div>
      <h2>{job.title}</h2>
      <p>{job.category} · {job.city} · {job.employment_type.replace('_', ' ')}</p>
      {job.salary_min !== null && <p className="reel-job-salary">{job.salary_currency} {Number(job.salary_min).toLocaleString()}{job.salary_max ? ` – ${Number(job.salary_max).toLocaleString()}` : '+'}</p>}
      <p className="reel-job-description">{job.description}</p>
      <button type="button" className="button" onClick={() => onOpen(job.id)}>View job & apply</button>
    </div>
    <span className="reel-job-label">Qlipzagram JOBS</span>
  </article>;
}

function SponsoredAdCard({ ad, placement, reelId, onOpenProfile, onReportAdvertiser }: {
  ad: DeliveredAd;
  placement: 'feed' | 'reels' | 'explore';
  reelId?: string;
  onOpenProfile?: (userId: string) => void;
  onReportAdvertiser?: (userId: string) => void;
}) {
  const cardRef = useRef<HTMLElement>(null);
  const adVideoRef = useRef<HTMLVideoElement>(null);
  const impressionRef = useRef('');
  const eventKeyRef = useRef('');
  const [trackingError, setTrackingError] = useState('');
  const [adVolume, setAdVolume] = useState(1);
  const [adMuted, setAdMuted] = useState(true);
  useEffect(() => {
    if (!adVideoRef.current) return;
    adVideoRef.current.volume = adVolume;
    adVideoRef.current.muted = adMuted;
  }, [adMuted, adVolume]);
  useEffect(() => {
    const video = adVideoRef.current;
    if (!video) return;
    const syncNativeVolume = () => {
      setAdVolume(video.volume);
      setAdMuted(video.muted || video.volume === 0);
    };
    video.addEventListener('volumechange', syncNativeVolume);
    return () => video.removeEventListener('volumechange', syncNativeVolume);
  }, []);
  useEffect(() => {
    if (!db || !cardRef.current) return;
    let active = true;
    let recorded = false;
    if (!eventKeyRef.current) eventKeyRef.current = crypto.randomUUID();
    const observer = new IntersectionObserver(entries => {
      if (recorded || !entries.some(entry => entry.isIntersecting && entry.intersectionRatio >= 0.6)) return;
      recorded = true;
      void db.rpc('record_ad_impression', { p_campaign_id: ad.id, p_placement: placement, p_event_key: eventKeyRef.current })
        .then(({ data, error }) => {
          if (!active) return;
          if (error) setTrackingError(error.message);
          else if (typeof data === 'string') impressionRef.current = data;
        });
    }, { threshold: [0.6] });
    observer.observe(cardRef.current);
    return () => { active = false; observer.disconnect(); };
  }, [ad.id, placement]);

  const destination = safeHttpUrl(ad.destination_url);
  const followClick = () => {
    if (db && impressionRef.current) void db.rpc('record_ad_click', { p_impression_id: impressionRef.current });
  };
  return <article ref={cardRef} data-reel-id={reelId} className={`card sponsored-ad-card ${placement === 'reels' ? 'sponsored-reel-card reel-slide' : ''}`}>
    <span className="sponsored-label">Sponsored</span>
    {ad.media_url && ad.media_type === 'video' ? placement === 'reels' ? <div className="sponsored-reel-video-wrap"><video ref={adVideoRef} preload="none" src={ad.media_url} controls muted={adMuted} playsInline />
      <VideoVolumeControl className="sponsored-reel-volume-control" label="Sponsored reel" volume={adVolume} muted={adMuted} onToggleMute={() => { const shouldUnmute = adMuted || adVolume === 0; if (shouldUnmute && adVolume === 0) setAdVolume(0.7); setAdMuted(!shouldUnmute); }} onVolumeChange={nextVolume => { setAdVolume(nextVolume); setAdMuted(nextVolume === 0); }} />
    </div> : <video preload="none" src={ad.media_url} controls muted playsInline />
      : ad.media_url ? <img src={ad.media_url} alt={ad.title} loading="lazy" decoding="async" /> : null}
    <div className="sponsored-copy"><h3>{ad.title}</h3><p>{ad.content}</p>
      {destination && <a className="button button-small self-start" href={destination} target="_blank" rel="noopener noreferrer" onClick={followClick}>{ad.call_to_action || 'Learn more'}</a>}
      {onOpenProfile && <button type="button" className="text-button self-start" onClick={() => onOpenProfile(ad.owner)}>View advertiser</button>}
      {onReportAdvertiser && <button type="button" className="text-button self-start" onClick={() => onReportAdvertiser(ad.owner)}>Report advertiser</button>}
      {trackingError && <span className="muted tiny">Ad tracking unavailable.</span>}
    </div>
  </article>;
}

function ReelsPhotoCard({ post, liked, saved, following, own, comments, commentCount, commentsLoaded, onLoadComments, onLike, onSave, onShare, onFollow, onComment, onOpenProfile, onOpenPost, onReport }: {
  post: Post;
  liked: boolean;
  saved: boolean;
  following: boolean;
  own: boolean;
  comments: Comment[];
  commentCount: number | string;
  commentsLoaded: boolean;
  onLoadComments: () => void;
  onLike: () => void;
  onSave: () => void;
  onShare: () => void;
  onFollow: () => void;
  onComment: (content: string) => Promise<boolean>;
  onOpenProfile: () => void;
  onOpenPost: () => void;
  onReport: () => void;
}) {
  const images = post.media_urls?.length ? post.media_urls : post.media_url ? [post.media_url] : [];
  const [imageIndex, setImageIndex] = useState(0);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [draft, setDraft] = useState('');
  const [sending, setSending] = useState(false);
  async function submitComment(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!draft.trim()) return;
    setSending(true);
    const ok = await onComment(draft.trim());
    if (ok) setDraft('');
    setSending(false);
  }
  return <article className="reels-photo-card">
    <div className="reels-photo-media"><button type="button" className="reels-photo-open" onClick={onOpenPost} aria-label="Open full photo post">{images.length > 0 && <SignedImage className="reels-photo-image" src={images[imageIndex] ?? images[0]} alt={post.alt_text || `Photo by ${post.owner_name}`} />}</button>{images.length > 1 && <div className="reels-photo-carousel"><button type="button" aria-label="Previous photo" disabled={imageIndex === 0} onClick={() => setImageIndex(index => Math.max(0, index - 1))}>‹</button><span>{imageIndex + 1} / {images.length}</span><button type="button" aria-label="Next photo" disabled={imageIndex >= images.length - 1} onClick={() => setImageIndex(index => Math.min(images.length - 1, index + 1))}>›</button></div>}</div>
    <div className="reels-photo-copy"><button type="button" className="identity-button reels-photo-creator" onClick={onOpenProfile}><Avatar name={post.owner_name} src={post.owner_avatar_url} /><span><strong>{post.owner_name} <VerifiedMark badge={post.owner_verification_badge} rewardBadge={post.owner_reward_badge} /></strong><small>@{post.owner_username}</small></span></button><p>{post.content}</p><div className="reels-photo-actions"><button type="button" className={liked ? 'active' : ''} onClick={onLike} aria-label="Like photo post">♥ <span>{post.like_count}</span></button><button type="button" onClick={() => { const open = !commentsOpen; setCommentsOpen(open); if (open && !commentsLoaded) onLoadComments(); }} aria-expanded={commentsOpen}>Comments <span>{commentCount}</span></button><button type="button" onClick={onShare}>Share</button><button type="button" className={saved ? 'active' : ''} onClick={onSave}>{saved ? 'Saved' : 'Save'}</button><button type="button" onClick={onOpenPost}>Open post</button>{!own && !following && <button type="button" onClick={onFollow}>Follow</button>}{!own && <button type="button" onClick={onReport}>Report</button>}</div>
      {commentsOpen && <div className="reels-photo-comments"><div className="reels-photo-comment-list">{comments.slice(-5).map(comment => <p key={comment.id}><strong>{comment.owner_name}</strong> {comment.content}</p>)}{!comments.length && <span className="muted small">No comments loaded yet.</span>}</div><AppForm onSubmit={event => void submitComment(event)}><FormInput value={draft} onChange={event => setDraft(event.target.value)} maxLength={1000} placeholder="Write a comment" aria-label="Write a comment on this photo"/><button type="submit" disabled={sending || !draft.trim()}>{sending ? 'Sending…' : 'Send'}</button></AppForm></div>}</div>
  </article>;
}

function ReelPhotoSlide({ post, liked, saved, reposted, repostCount, saveCount, following, pending, own, commentCount, commentsLoaded, onLoadComments, onLike, onSave, onRepost, onShare, onCopyLink, onDownload, onNotInterested, onFollow, onOpenProfile, onOpenPost, onReport, commentsPanel }: {
  post: Post;
  liked: boolean;
  saved: boolean;
  reposted: boolean;
  repostCount: number;
  saveCount: number;
  following: boolean;
  pending: boolean;
  own: boolean;
  commentCount: number | string;
  commentsLoaded: boolean;
  onLoadComments: () => void;
  onLike: () => void;
  onSave: () => void;
  onRepost: () => void;
  onShare: () => void;
  onCopyLink: () => void;
  onDownload: (source?: string) => void;
  onNotInterested: () => void;
  onFollow: () => void;
  onOpenProfile: () => void;
  onOpenPost: () => void;
  onReport: () => void;
  commentsPanel: (close: () => void) => React.ReactNode;
}) {
  const images = post.media_urls?.length ? post.media_urls : post.media_url ? [post.media_url] : [];
  const [imageIndex, setImageIndex] = useState(0);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const image = images[imageIndex] ?? images[0];

  function openComments() {
    const opening = !commentsOpen;
    setCommentsOpen(opening);
    if (opening && !commentsLoaded) onLoadComments();
  }

  return <article className="reel-slide reel-photo-slide" data-reel-id={post.id}>
    <div className="reel-frame reel-photo-frame" onDoubleClick={event => {
      if ((event.target as HTMLElement).closest('button')) return;
      if (!liked) onLike();
    }}>
      {image && <>
        <img className="reel-photo-backdrop" src={image} alt="" aria-hidden="true" />
        <img className="reel-photo-image" src={image} alt={post.alt_text || `Photo by ${post.owner_name}`} />
      </>}
      {images.length > 1 && <div className="reel-photo-carousel">
        <button type="button" data-photo-nav="previous" aria-label="Previous photo" disabled={imageIndex === 0} onClick={() => setImageIndex(index => index - 1)}><Icon name="arrow-left" size={18} /></button>
        <span>{imageIndex + 1} / {images.length}</span>
        <button type="button" data-photo-nav="next" aria-label="Next photo" disabled={imageIndex >= images.length - 1} onClick={() => setImageIndex(index => index + 1)}><Icon name="arrow-right" size={18} /></button>
      </div>}
      <div className="reel-caption reel-photo-caption">
        <div className="reel-photo-identity">
          <button type="button" className="identity-button reel-creator" onClick={onOpenProfile}><Avatar name={post.owner_name} src={post.owner_avatar_url} /><strong>{post.owner_name} <VerifiedMark badge={post.owner_verification_badge} rewardBadge={post.owner_reward_badge} />{post.owner_username && <span className="reel-creator-username"> @{post.owner_username}</span>}</strong></button>
          {!own && <button type="button" className={`reel-follow ${following || pending ? 'following' : ''}`} onClick={onFollow}>{following ? 'Following' : pending ? 'Requested' : 'Follow'}</button>}
        </div>
        <p>{post.content}</p>
      </div>
    </div>
    <div className="reel-action-rail">
      <button type="button" className={liked ? 'reel-action active' : 'reel-action'} onClick={onLike} aria-label="Like photo"><Icon name="heart" size={23} /><span>{post.like_count}</span></button>
      <button type="button" className="reel-action" onClick={openComments} aria-label="Show comments"><Icon name="message" size={23} /><span>{commentCount}</span></button>
      <button type="button" className="reel-action" onClick={onShare} aria-label="Share photo"><Icon name="share" size={23} /><span>Share</span></button>
      <button type="button" className={reposted ? 'reel-action active' : 'reel-action'} onClick={onRepost} aria-label="Repost photo"><Icon name="repeat" size={23} /><span>{repostCount}</span></button>
      <button type="button" className={saved ? 'reel-action active' : 'reel-action'} onClick={onSave} aria-label="Save photo"><Icon name="bookmark" size={23} /><span>{saveCount}</span></button>
      <button type="button" className="reel-action" onClick={() => setMoreOpen(value => !value)} aria-label="More photo options"><Icon name="more" size={23} /><span>More</span></button>
    </div>
    {moreOpen && <aside className="reel-feedback-menu reel-photo-more-menu" aria-label="Photo options">
      <button type="button" onClick={() => { onOpenPost(); setMoreOpen(false); }}>Open post</button>
      <button type="button" onClick={() => { onCopyLink(); setMoreOpen(false); }}>Copy link</button>
      <button type="button" onClick={() => { onDownload(image); setMoreOpen(false); }}>Download image</button>
      {!own && <button type="button" onClick={() => { onNotInterested(); setMoreOpen(false); }}>Not interested</button>}
      {!own && <button type="button" onClick={() => { onReport(); setMoreOpen(false); }}>Report</button>}
    </aside>}
    {commentsOpen && commentsPanel(() => setCommentsOpen(false))}
  </article>;
}
function ReelsViewer({
  posts, promotedJobs, sponsoredAds, onOpenJob, onFeedback, onTrack, onResetPreferences, comments, likedPosts, savedItems, following, pendingFollowTargets, reposts, currentUserId, startPostId, message, onDownloadVideo,
  commentCounts, commentsLoaded, commentsLoading, commentsHaveMore, onLoadComments,
  reelMode, recommendationError, hasMoreReels, loadingMoreReels, onReelModeChange, onLoadMoreReels,
  onClose, onLike, onSave, onFollow, onRepost, onShare, onComment, onDeleteComment, onProfile, onView, onError, onReport, onReportAdvertiser, onCopyLink, onMessage, onOpenContentPreferences, onOpenPost, isAdmin, startTime, onShareToStory, onBlock, onHashtag,
}: {
  posts: Post[];
  promotedJobs: JobRecord[];
  sponsoredAds: DeliveredAd[];
  onOpenJob: (jobId: string) => void;
  onFeedback: (post: Post, feedback: 'not_interested' | 'less_like_this' | 'more_like_this' | 'hide_creator' | 'mute_hashtag', hashtag?: string) => void;
  onTrack: (postId: string, event: 'watch' | 'complete' | 'rewatch' | 'skip', watchMs: number, completionPct: number, eventContext?: string) => void;
  onResetPreferences: () => void;
  comments: Record<string, Comment[]>;
  likedPosts: Set<string>;
  savedItems: Set<string>;
  following: Set<string>;
  pendingFollowTargets: Set<string>;
  reposts: PostRepost[];
  currentUserId: string;
  startPostId: string;
  message: string;
  onDownloadVideo: (post: Post, sourceOverride?: string) => void;
  commentCounts: Record<string, number>;
  commentsLoaded: Set<string>;
  commentsLoading: Set<string>;
  commentsHaveMore: Record<string, boolean>;
  onLoadComments: (postId: string, reset?: boolean) => void;
  reelMode: 'forYou' | 'following' | 'trending' | 'newest';
  recommendationError: string;
  hasMoreReels: boolean;
  loadingMoreReels: boolean;
  onReelModeChange: (mode: 'forYou' | 'following' | 'trending' | 'newest') => void;
  onLoadMoreReels: () => void;
  onClose: () => void;
  onLike: (post: Post) => void | Promise<void>;
  onSave: (postId: string) => void;
  onFollow: (userId: string) => void;
  onRepost: (postId: string) => void;
  onShare: (post: Post) => void;
  onComment: (postId: string, content: string, parentId?: string | null) => Promise<boolean>;
  onDeleteComment: (postId: string, commentId: string) => void;
  onProfile: (userId: string, reelId: string, playbackTime: number) => void;
  onView: (postId: string) => void | Promise<void>;
  onError: (error: unknown) => void;
  onReport: (post: Post) => void;
  onReportAdvertiser: (userId: string) => void;
  onCopyLink: (post: Post) => void;
  onMessage: (text: string) => void;
  onOpenContentPreferences: () => void;
  onOpenPost: (post: Post) => void;
  isAdmin: boolean;
  startTime: number;
  onShareToStory: (post: Post) => void;
  onBlock: (userId: string) => void;
  onHashtag: (tag: string) => void;
}) {
  const feedPosts = posts.filter(post => post.media_type === 'video'
    ? Boolean(post.media_url)
    : Boolean(post.media_url || post.media_urls?.length));
  const scrollRef = useRef<HTMLDivElement>(null);
  const scrollPositionsByMode = useRef<Record<'forYou' | 'following' | 'trending' | 'newest', number>>({ forYou: 0, following: 0, trending: 0, newest: 0 });
  const appliedStartPostId = useRef('');
  const endReelRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const frameRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const viewedPosts = useRef<Set<string>>(new Set());
  const progressMilestones = useRef<Map<string, Set<number>>>(new Map());
  const playCounts = useRef<Map<string, number>>(new Map());
  const playAttemptRef = useRef(0);
  const previousActiveReel = useRef('');
  const [activeReelId, setActiveReelId] = useState(startPostId);
  const [commentPostId, setCommentPostId] = useState('');
  const [commentText, setCommentText] = useState('');
  const [replyToCommentId, setReplyToCommentId] = useState('');
  const [expandedCaptionId, setExpandedCaptionId] = useState('');
  const [sendingComment, setSendingComment] = useState(false);
  const [volume, setVolume] = useState(1);
  // Reel awaaz ke saath khulti hai; browser roke to neeche wala fallback mute kar deta hai
  const [muted, setMuted] = useState(false);
  const [volumeOpen, setVolumeOpen] = useState(false);
  const [autoScroll, setAutoScroll] = useState(false);
  const pendingAutoAdvance = useRef(false);
  const [reelPreferencesLoaded, setReelPreferencesLoaded] = useState(false);
  const [playbackRate, setPlaybackRate] = useState(1);
  const [captionsEnabled, setCaptionsEnabled] = useState(false);
  const [floatingPlayerId, setFloatingPlayerId] = useState('');
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playbackFeedback, setPlaybackFeedback] = useState<'play' | 'pause' | ''>('');
  const playbackFeedbackTimer = useRef<number | null>(null);
  const [videoLoading, setVideoLoading] = useState(true);
  const [videoError, setVideoError] = useState('');
  const [feedbackMenuId, setFeedbackMenuId] = useState('');
  const [reelCounts, setReelCounts] = useState<Record<string, { reposts: number; saves: number }>>({});
const reelIds = feedPosts.map(post => post.id).join(',');
useEffect(() => {
  if (!db || !reelIds) return;
  let active = true;
  void db.rpc('get_reel_counts', { target_posts: reelIds.split(',') }).then(({ data, error }) => {
    if (!active || error) return;
    const rows = (data ?? []) as { post_id: string; repost_count: number; save_count: number }[];
    setReelCounts(Object.fromEntries(rows.map(row => [row.post_id, { reposts: Number(row.repost_count), saves: Number(row.save_count) }])));
  });
  return () => { active = false; };
}, [reelIds, reposts, savedItems]);
  const lastVideoTap = useRef<{ time: number; x: number; y: number } | null>(null);
  const videoTapTimer = useRef<number | null>(null);
  const navigationLockUntil = useRef(0);
  const lastHorizontalTouch = useRef<{ x: number; y: number } | null>(null);
  const lastHorizontalMouse = useRef<{ x: number; y: number } | null>(null);
  const pendingHeartLikes = useRef(new Set<string>());
  const suppressVideoTapUntil = useRef(0);
  const resumedReelId = useRef('');
  const [heartBurst, setHeartBurst] = useState<{ id: number; postId: string; x: number; y: number } | null>(null);
  const [videoContextMenu, setVideoContextMenu] = useState<{ postId: string; x: number; y: number } | null>(null);
  const contextMenuRef = useRef<HTMLElement>(null);
  const volumeControlRef = useRef<HTMLDivElement>(null);
  const longPressTimer = useRef<number | null>(null);
  const longPressOrigin = useRef<{ x: number; y: number } | null>(null);
  const longPressMoved = useRef(false);

  useEffect(() => {
    try {
      const saved = window.localStorage.getItem('trelqo-reel-player-preferences');
      if (saved) {
        const preferences = JSON.parse(saved) as { volume?: number; muted?: boolean; autoScroll?: boolean; playbackRate?: number; captionsEnabled?: boolean };
        if (typeof preferences.volume === 'number') setVolume(Math.max(0, Math.min(1, preferences.volume)));
        if (typeof preferences.autoScroll === 'boolean') setAutoScroll(preferences.autoScroll);
        if ([0.75, 1, 1.25, 1.5, 2].includes(preferences.playbackRate ?? -1)) setPlaybackRate(preferences.playbackRate!);
        if (typeof preferences.captionsEnabled === 'boolean') setCaptionsEnabled(preferences.captionsEnabled);
      }
    } catch { /* Keep defaults if local storage is unavailable. */ }
    setReelPreferencesLoaded(true);
  }, []);

  useEffect(() => {
    if (!reelPreferencesLoaded) return;
    try {
      window.localStorage.setItem('trelqo-reel-player-preferences', JSON.stringify({ volume, muted, autoScroll, playbackRate, captionsEnabled }));
    } catch { /* Playback remains available if local storage is unavailable. */ }
  }, [volume, muted, autoScroll, playbackRate, captionsEnabled, reelPreferencesLoaded]);

  useEffect(() => {
    if (!startPostId || !scrollRef.current || appliedStartPostId.current === startPostId) return;
    const slide = Array.from(scrollRef.current.children).find(
      child => child.getAttribute('data-reel-id') === startPostId,
    );
    if (slide instanceof HTMLElement) {
      const root = scrollRef.current;
      root.scrollTo({ top: root.scrollTop + slide.getBoundingClientRect().top - root.getBoundingClientRect().top, behavior: 'auto' });
      appliedStartPostId.current = startPostId;
    }
  }, [startPostId, feedPosts.length]);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root || !feedPosts.length || (startPostId && appliedStartPostId.current !== startPostId)) return;
    root.scrollTop = scrollPositionsByMode.current[reelMode];
  }, [feedPosts.length, reelMode, startPostId]);

  useEffect(() => {
    if (!feedPosts.length) {
      setActiveReelId('');
      previousActiveReel.current = '';
      return;
    }
    if (startPostId && feedPosts.some(post => post.id === startPostId)) {
      setActiveReelId(startPostId);
      return;
    }
    setActiveReelId(current => (current && feedPosts.some(post => post.id === current) ? current : feedPosts[0].id));
  }, [startPostId, feedPosts]);

  useEffect(() => {
    const previousId = previousActiveReel.current;
    if (previousId && previousId !== activeReelId) {
      const previousPost = feedPosts.find(post => post.id === previousId);
      const video = videoRefs.current.get(previousId);
      if (previousPost?.media_type === 'video' && video && video.duration > 0 && video.currentTime / video.duration < 0.5) {
        const tag = extractHashtags(previousPost.content)[0];
        onTrack(previousPost.id, 'skip', Math.round(video.currentTime * 1000), video.currentTime / video.duration * 100, tag ? `#${tag}` : undefined);
      }
    }
    previousActiveReel.current = activeReelId;
  }, [activeReelId, feedPosts, onTrack]);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    const observer = new IntersectionObserver(entries => {
      const visibleSlide = entries
        .filter(entry => entry.isIntersecting)
        .sort((left, right) => right.intersectionRatio - left.intersectionRatio)[0];
      const visibleId = visibleSlide?.target.getAttribute('data-reel-id');
      if (visibleId) setActiveReelId(visibleId);
      else if (visibleSlide?.target.classList.contains('reel-job-slide')) setActiveReelId('');
    }, { root, threshold: [0.65, 0.85] });
    root.querySelectorAll('.reel-slide').forEach(slide => observer.observe(slide));

  return () => observer.disconnect();
  }, [feedPosts.length, promotedJobs.length, sponsoredAds.length, reelMode]);

  useEffect(() => {
    if (!pendingAutoAdvance.current || !autoScroll || !activeReelId) return;
    const index = feedPosts.findIndex(post => post.id === activeReelId);
    if (index < 0 || index >= feedPosts.length - 1) return;
    pendingAutoAdvance.current = false;
    scrollToReel(1);
  }, [activeReelId, autoScroll, feedPosts.length]);

  useEffect(() => {
    if (!hasMoreReels || loadingMoreReels) return;
    const root = scrollRef.current;
    const sentinel = endReelRef.current;
    if (!root || !sentinel) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) onLoadMoreReels();
    }, { root, rootMargin: '600px' });
    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hasMoreReels, loadingMoreReels, onLoadMoreReels, feedPosts.length]);

  useLayoutEffect(() => () => {
    playAttemptRef.current += 1;
    videoRefs.current.forEach(video => video.pause());
  }, []);

  useEffect(() => {
    const playAttempt = ++playAttemptRef.current;
    videoRefs.current.forEach((video, postId) => {
      if (postId !== activeReelId) {
        video.pause();
        return;
      }
      video.muted = muted;
      video.volume = volume;
      video.playbackRate = playbackRate;
      setCurrentTime(video.currentTime || 0);
      setDuration(video.duration || 0);
      setVideoLoading(video.readyState < 3);
      setVideoError('');
      if (document.visibilityState !== 'visible') {
        video.pause();
        return;
      }
      void video.play().catch(error => {
        if (playAttempt !== playAttemptRef.current || postId !== activeReelId) return;
        setIsPlaying(false);
        if (error instanceof DOMException && error.name === 'NotAllowedError') {
          video.muted = true;
          setMuted(true);
          void video.play().catch(() => setIsPlaying(false));
          return;
        }
        if (error instanceof DOMException && error.name === 'AbortError') return;
        onError(error);
      });
    });
  }, [activeReelId, onError]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (target && (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || target.isContentEditable || target.closest('[contenteditable="true"], [role="textbox"]'))) return;
      if (event.key === ' ' && target?.closest('button,[role="slider"],.reel-player-controls,.reel-volume-control')) return;
      if (event.key === 'Escape') {
        if (document.fullscreenElement) void document.exitFullscreen();
        else if (volumeOpen) setVolumeOpen(false);
        else if (videoContextMenu) setVideoContextMenu(null);
        else if (commentPostId) setCommentPostId('');
        else onClose();
        return;
      }
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        scrollToReel(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        scrollToReel(-1);
      } else if (event.key === ' ') {
        event.preventDefault();
        togglePlayback(activeReelId);
      } else if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        const activePost = feedPosts.find(post => post.id === activeReelId);
        if (activePost?.media_type === 'image') {
          const direction = event.key === 'ArrowLeft' ? 'previous' : 'next';
          const activeSlide = Array.from(scrollRef.current?.querySelectorAll<HTMLElement>('.reel-photo-slide') ?? [])
            .find(slide => slide.dataset.reelId === activeReelId);
          activeSlide?.querySelector<HTMLButtonElement>(`[data-photo-nav="${direction}"]:not(:disabled)`)?.click();
        } else {
          const video = videoRefs.current.get(activeReelId);
          if (video) video.currentTime = Math.max(0, Math.min(video.duration || Infinity, video.currentTime + (event.key === 'ArrowLeft' ? -5 : 5)));
        }
      } else if (event.key.toLowerCase() === 'm') {
        event.preventDefault();
        setMuted(current => !current);
      } else if (event.key.toLowerCase() === 'f') {
        event.preventDefault();
        void toggleFullscreen(activeReelId);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commentPostId, videoContextMenu, volumeOpen, onClose, activeReelId]);

  useEffect(() => {
    const root = scrollRef.current;
    if (!root) return;
    let accumulated = 0;
    const onWheel = (event: WheelEvent) => {
      if (Math.abs(event.deltaY) < Math.abs(event.deltaX) || event.target instanceof Element && event.target.closest('.reel-comments,.reel-feedback-menu,.reel-video-context-menu')) return;
      event.preventDefault();
      accumulated += event.deltaY;
      if (Math.abs(accumulated) < 42 || Date.now() < navigationLockUntil.current) return;
      const direction = accumulated > 0 ? 1 : -1;
      accumulated = 0;
      navigationLockUntil.current = Date.now() + 620;
      scrollToReel(direction);
    };
    root.addEventListener('wheel', onWheel, { passive: false });
    return () => root.removeEventListener('wheel', onWheel);
  }, [activeReelId, feedPosts]);

  useEffect(() => {
    const video = videoRefs.current.get(activeReelId);
    if (!video) return;
    video.muted = muted;
    video.volume = volume;
    video.playbackRate = playbackRate;
  }, [activeReelId, muted, playbackRate, volume]);

  useEffect(() => {
    const handleVisibility = () => {
      const video = videoRefs.current.get(activeReelId);
      if (!video) return;
      if (document.visibilityState !== 'visible') {
        playAttemptRef.current += 1;
        video.pause();
        return;
      }
      video.muted = muted;
      void video.play().catch(() => {
        video.muted = true;
        setMuted(true);
        void video.play().catch(() => setIsPlaying(false));
      });
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => document.removeEventListener('visibilitychange', handleVisibility);
  }, [activeReelId, muted]);

  useEffect(() => {
    if (!volumeOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!volumeControlRef.current?.contains(event.target as Node)) setVolumeOpen(false);
    };
    window.addEventListener('pointerdown', onPointerDown);
    return () => window.removeEventListener('pointerdown', onPointerDown);
  }, [volumeOpen]);

  function updateReelVolume(nextVolume: number) {
    const normalized = Math.max(0, Math.min(1, nextVolume));
    const nextMuted = normalized === 0;
    setVolume(normalized);
    setMuted(nextMuted);
    try {
      const key = 'trelqo-reel-player-preferences';
      const stored = JSON.parse(window.localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
      window.localStorage.setItem(key, JSON.stringify({ ...stored, volume: normalized, muted: nextMuted }));
    } catch { /* The current session still keeps the selected volume in React state. */ }
    const video = videoRefs.current.get(activeReelId);
    if (video) {
      video.volume = normalized;
      video.muted = nextMuted;
    }
  }

  function toggleReelSound() {
    const video = videoRefs.current.get(activeReelId);
    const shouldUnmute = muted || volume === 0;
    const nextVolume = volume > 0 ? volume : 0.7;
    const nextMuted = !shouldUnmute;
    setVolume(nextVolume);
    setMuted(nextMuted);
    try {
      const key = 'trelqo-reel-player-preferences';
      const stored = JSON.parse(window.localStorage.getItem(key) ?? '{}') as Record<string, unknown>;
      window.localStorage.setItem(key, JSON.stringify({ ...stored, volume: nextVolume, muted: nextMuted }));
    } catch { /* The current session still keeps the selected volume in React state. */ }
    if (video) {
      video.volume = nextVolume;
      video.muted = nextMuted;
    }
  }

  useEffect(() => {
    const video = videoRefs.current.get(activeReelId);
    if (!video) return;
    const tracks = Array.from(video.textTracks).filter(track => track.kind === 'captions' || track.kind === 'subtitles');
    tracks.forEach(track => { track.mode = captionsEnabled ? 'showing' : 'disabled'; });
  }, [activeReelId, captionsEnabled]);

  useEffect(() => {
    const video = videoRefs.current.get(activeReelId);
    if (!video) return;
    const onEnter = () => setFloatingPlayerId(activeReelId);
    const onLeave = () => setFloatingPlayerId(current => current === activeReelId ? '' : current);
    video.addEventListener('enterpictureinpicture', onEnter);
    video.addEventListener('leavepictureinpicture', onLeave);
    return () => {
      video.removeEventListener('enterpictureinpicture', onEnter);
      video.removeEventListener('leavepictureinpicture', onLeave);
    };
  }, [activeReelId]);

  useEffect(() => {
    if (!videoContextMenu) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!contextMenuRef.current?.contains(event.target as Node)) setVideoContextMenu(null);
    };
    const onResize = () => setVideoContextMenu(null);
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('resize', onResize);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('resize', onResize);
    };
  }, [videoContextMenu]);

  useEffect(() => {
    if (videoContextMenu && videoContextMenu.postId !== activeReelId) setVideoContextMenu(null);
  }, [activeReelId, videoContextMenu]);

  function scrollToReel(offset: number) {
    const index = feedPosts.findIndex(post => post.id === activeReelId);
    const target = feedPosts[index + offset];
    if (!target) {
      if (offset > 0 && hasMoreReels && !loadingMoreReels) onLoadMoreReels();
      return;
    }
    const slide = scrollRef.current?.querySelector<HTMLElement>(`[data-reel-id="${target.id}"]`);
    if (slide && scrollRef.current) {
      const root = scrollRef.current;
      root.scrollTo({ top: root.scrollTop + slide.getBoundingClientRect().top - root.getBoundingClientRect().top, behavior: 'smooth' });
    }
  }

  function switchReelMode(mode: 'forYou' | 'following' | 'trending' | 'newest') {
    if (mode === reelMode) return;
    if (scrollRef.current) scrollPositionsByMode.current[reelMode] = scrollRef.current.scrollTop;
    onReelModeChange(mode);
  }

  function openCreator(post: Post) {
    const video = videoRefs.current.get(post.id);
    onProfile(post.owner, post.id, video?.currentTime ?? (post.id === activeReelId ? currentTime : 0));
  }

  function handleVideoTap(event: ReactMouseEvent<HTMLVideoElement>, post: Post) {
    const now = Date.now();
    if (now < suppressVideoTapUntil.current) return;
    const previous = lastVideoTap.current;
    const isDoubleTap = Boolean(previous && now - previous.time <= 320 && Math.hypot(event.clientX - previous.x, event.clientY - previous.y) < 72);
    lastVideoTap.current = isDoubleTap ? null : { time: now, x: event.clientX, y: event.clientY };
    if (!isDoubleTap) {
      if (videoTapTimer.current !== null) window.clearTimeout(videoTapTimer.current);
      videoTapTimer.current = window.setTimeout(() => {
        videoTapTimer.current = null;
        if (post.id === activeReelId) togglePlayback(post.id);
      }, 330);
      return;
    }
    if (videoTapTimer.current !== null) window.clearTimeout(videoTapTimer.current);
    videoTapTimer.current = null;
    event.preventDefault();
    const frame = frameRefs.current.get(post.id);
    const rect = frame?.getBoundingClientRect();
    if (rect) setHeartBurst({ id: now, postId: post.id, x: event.clientX - rect.left, y: event.clientY - rect.top });
    if (!likedPosts.has(post.id) && !pendingHeartLikes.current.has(post.id)) {
      pendingHeartLikes.current.add(post.id);
      void Promise.resolve(onLike(post)).finally(() => pendingHeartLikes.current.delete(post.id));
    }
    window.setTimeout(() => setHeartBurst(current => current?.id === now ? null : current), 850);
  }

  function handleHorizontalGesture(event: ReactTouchEvent<HTMLDivElement>, phase: 'start' | 'end') {
    const touch = event.changedTouches[0];
    if (!touch) return;
    if (phase === 'start') {
      const target = event.target as HTMLElement;
      if (target.closest('button,input,select,textarea,.reel-player-controls,.reel-action-rail,.reel-caption,.reel-volume-control')) {
        lastHorizontalTouch.current = null;
        return;
      }
      lastHorizontalTouch.current = { x: touch.clientX, y: touch.clientY };
      return;
    }
    const origin = lastHorizontalTouch.current;
    lastHorizontalTouch.current = null;
    if (!origin) return;
    const dx = touch.clientX - origin.x;
    const dy = touch.clientY - origin.y;
    if (Math.abs(dx) > 72 && Math.abs(dx) > Math.abs(dy) * 1.35 && dx < 0) {
      const activePost = feedPosts.find(post => post.id === activeReelId);
      if (activePost) {
        suppressVideoTapUntil.current = Date.now() + 500;
        openCreator(activePost);
      }
    }
  }

  function handleHorizontalMouse(event: ReactMouseEvent<HTMLDivElement>, phase: 'start' | 'end') {
    if (event.button !== 0) return;
    if (phase === 'start') {
      const target = event.target as HTMLElement;
      lastHorizontalMouse.current = target.closest('button,input,select,textarea,.reel-player-controls,.reel-action-rail,.reel-caption,.reel-volume-control')
        ? null : { x: event.clientX, y: event.clientY };
      return;
    }
    const origin = lastHorizontalMouse.current;
    lastHorizontalMouse.current = null;
    if (!origin) return;
    const dx = event.clientX - origin.x;
    const dy = event.clientY - origin.y;
    const activePost = feedPosts.find(post => post.id === activeReelId);
    if (activePost && dx < -90 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      suppressVideoTapUntil.current = Date.now() + 500;
      openCreator(activePost);
    }
  }

  function togglePlayback(postId: string) {
    const video = videoRefs.current.get(postId);
    if (!video) return;
    if (video.paused) {
      const playAttempt = ++playAttemptRef.current;
      void video.play().catch(error => {
        if (playAttempt !== playAttemptRef.current || postId !== activeReelId) return;
        if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'AbortError')) return;
        onError(error);
      });
    } else {
      playAttemptRef.current += 1;
      video.pause();
      setIsPlaying(false);
    }
  }

  function showPlaybackFeedback(kind: 'play' | 'pause') {
    setPlaybackFeedback(kind);
    if (playbackFeedbackTimer.current !== null) window.clearTimeout(playbackFeedbackTimer.current);
    playbackFeedbackTimer.current = window.setTimeout(() => {
      setPlaybackFeedback('');
      playbackFeedbackTimer.current = null;
    }, 650);
  }

  function openVideoMenu(postId: string, clientX: number, clientY: number) {
    if (postId !== activeReelId) return;
    const width = Math.min(320, window.innerWidth - 16);
    const estimatedHeight = Math.min(480, window.innerHeight - 16);
    setVideoContextMenu({
      postId,
      x: Math.max(8, Math.min(clientX, window.innerWidth - width - 8)),
      y: Math.max(8, Math.min(clientY, window.innerHeight - estimatedHeight - 8)),
    });
  }

  function handleVideoContextMenu(event: ReactMouseEvent<HTMLDivElement>, post: Post) {
    if (!activeReelId || activeReelId !== post.id) return;
    event.preventDefault();
    openVideoMenu(post.id, event.clientX, event.clientY);
  }

  function handleVideoLongPressStart(event: ReactTouchEvent<HTMLDivElement>, post: Post) {
    if (post.id !== activeReelId) return;
    const target = event.target as HTMLElement;
    if (target.closest('button,input,select,textarea,.reel-player-controls,.reel-action-rail,.reel-caption,.reel-volume-control')) return;
    const touch = event.changedTouches[0];
    if (!touch) return;
    longPressMoved.current = false;
    if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current);
    const x = touch.clientX;
    const y = touch.clientY;
    longPressOrigin.current = { x, y };
    longPressTimer.current = window.setTimeout(() => {
      if (!longPressMoved.current) openVideoMenu(post.id, x, y);
      longPressTimer.current = null;
    }, 560);
  }

  function handleVideoLongPressMove(event: ReactTouchEvent<HTMLDivElement>) {
    const touch = event.changedTouches[0];
    const origin = longPressOrigin.current;
    if (!touch || !origin || longPressTimer.current === null) return;
    if (Math.hypot(touch.clientX - origin.x, touch.clientY - origin.y) > 12) {
      longPressMoved.current = true;
      clearVideoLongPress();
    }
  }

  function clearVideoLongPress() {
    if (longPressTimer.current !== null) window.clearTimeout(longPressTimer.current);
    longPressTimer.current = null;
    longPressOrigin.current = null;
  }

  function toggleCaptions(postId: string) {
    const video = videoRefs.current.get(postId);
    const tracks = video ? Array.from(video.textTracks).filter(track => track.kind === 'captions' || track.kind === 'subtitles') : [];
    if (!tracks.length) {
      onMessage('Captions are not available for this reel.');
      return;
    }
    const enabled = !captionsEnabled;
    tracks.forEach(track => { track.mode = enabled ? 'showing' : 'disabled'; });
    setCaptionsEnabled(enabled);
    onMessage(enabled ? 'Captions turned on.' : 'Captions turned off.');
  }

  async function toggleFloatingPlayer(postId: string) {
    const video = videoRefs.current.get(postId);
    if (!video) return;
    try {
      if (document.pictureInPictureElement === video) {
        await document.exitPictureInPicture();
        setFloatingPlayerId('');
      } else if (document.pictureInPictureEnabled && typeof video.requestPictureInPicture === 'function') {
        await video.requestPictureInPicture();
        setFloatingPlayerId(postId);
      } else {
        onMessage('Floating player is not supported by this browser.');
      }
    } catch (error) {
      onMessage(error instanceof Error ? `Floating player could not start: ${error.message}` : 'Floating player could not start.');
    }
  }

  async function toggleFullscreen(postId: string) {
    try {
      const frame = frameRefs.current.get(postId);
      if (!frame) return;
      if (document.fullscreenElement) await document.exitFullscreen();
      else await frame.requestFullscreen();
    } catch (error) {
      onError(error);
    }
  }

  async function submitReelComment(event: FormEvent<HTMLFormElement>, postId: string) {
    event.preventDefault();
    const content = commentText.trim();
    if (!content || sendingComment) return;
    setSendingComment(true);
    if (await onComment(postId, content, replyToCommentId || null)) {
      setCommentText('');
      setReplyToCommentId('');
      onLoadComments(postId, true);
    }
    setSendingComment(false);
  }

  const contextMenuPost = videoContextMenu ? feedPosts.find(post => post.id === videoContextMenu.postId) : null;
  const contextMenuVideo = contextMenuPost ? videoRefs.current.get(contextMenuPost.id) : null;
  const contextCaptionsAvailable = Boolean(contextMenuVideo && Array.from(contextMenuVideo.textTracks).some(track => track.kind === 'captions' || track.kind === 'subtitles'));
  const activeReelIndex = feedPosts.findIndex(post => post.id === activeReelId);
  const reelAd = (index: number) => {
    if (!sponsoredAds.length || !((index + 1) % 3 === 0 || index === feedPosts.length - 1)) return null;
    const ad = sponsoredAds[Math.floor(index / 3) % sponsoredAds.length];
    const reelId = `sponsored-${index}-${ad.id}`;
    return <SponsoredAdCard key={`reel-ad-${index}-${ad.id}`} ad={ad} placement="reels" reelId={reelId}
      onOpenProfile={userId => onProfile(userId, reelId, 0)} onReportAdvertiser={onReportAdvertiser} />;
  };

  return (
    <section className="reels-viewer" aria-label="Reels">
      <div className="reels-mode-bar" role="group" aria-label="Reel feed">
        <button type="button" title="Recommended Reels" className={reelMode === 'forYou' ? 'active' : ''} onClick={() => switchReelMode('forYou')}>Discover</button>
        <button type="button" title="People you follow" className={reelMode === 'following' ? 'active' : ''} onClick={() => switchReelMode('following')}>Circle</button>
        
        {recommendationError && <span className="muted small">{recommendationError}</span>}
      </div>
      {feedbackMenuId === '__feed' && <aside className="reel-feed-menu" aria-label="Reel feed options"><strong>Feed options</strong><button type="button" onClick={() => { onResetPreferences(); setFeedbackMenuId(''); }}>Reset recommendations</button></aside>}
      <button type="button" className="reels-close" onClick={onClose} aria-label="Close reels">×</button>
      {message && <p role="status" className="reel-status">{message}</p>}
      {!feedPosts.length && !loadingMoreReels && !(reelMode === 'forYou' && (promotedJobs.length || sponsoredAds.length)) ? (
        <div className="reels-empty"><h2>{recommendationError ? 'Reels could not load' : 'No reels yet'}</h2><p>{recommendationError ? 'The feed request failed. Retry to load real posts from Supabase.' : 'Upload a video or photo post and it will appear here.'}</p>{recommendationError && <button className="button" onClick={onLoadMoreReels}>Retry</button>}<button className="button button-outline" onClick={onClose}>Go back</button></div>
      ) : (
        <div className="reels-scroll" ref={scrollRef}>
          {!feedPosts.length && loadingMoreReels && <article className="reel-slide reel-loading reel-loading-skeleton" role="status"><span className="sr-only">Loading reels</span><i /></article>}
          {!feedPosts.length && reelMode === 'forYou' && promotedJobs.slice(0, 10).map(job => <ReelJobCard key={`job-${job.id}`} job={job} onOpen={onOpenJob} />)}
          {!feedPosts.length && reelMode === 'forYou' && sponsoredAds.map(ad => <SponsoredAdCard key={`ad-${ad.id}`} ad={ad} placement="reels" />)}
          {feedPosts.map((post, postIndex) => {
           if (post.media_type === 'image') return <Fragment key={post.id}><ReelPhotoSlide
  post={post}
  liked={likedPosts.has(post.id)}
  saved={savedItems.has(`post:${post.id}`)}
  reposted={reposts.some(item => item.post_id === post.id && item.user_id === currentUserId)}
  repostCount={reelCounts[post.id]?.reposts ?? 0}
  saveCount={reelCounts[post.id]?.saves ?? 0}
  following={following.has(post.owner)}
  pending={pendingFollowTargets.has(post.owner)}
  own={post.owner === currentUserId}
  commentCount={commentCounts[post.id] ?? 'Comments'}
  commentsLoaded={commentsLoaded.has(post.id)}
  onLoadComments={() => onLoadComments(post.id)}
  onLike={() => onLike(post)}
  onSave={() => onSave(post.id)}
  onDownload={source => onDownloadVideo(post, source)}
  onRepost={() => onRepost(post.id)}
  onShare={() => onShare(post)}
  onCopyLink={() => onCopyLink(post)}
  onNotInterested={() => onFeedback(post, 'not_interested')}
  onFollow={() => onFollow(post.owner)}
  onOpenProfile={() => onProfile(post.owner, post.id, 0)}
  onOpenPost={() => onOpenPost(post)}
  onReport={() => onReport(post)}
  commentsPanel={close => db && <ReelComments db={db} postId={post.id} userId={currentUserId} ownerId={post.owner}
    renderAvatar={(name, src, className) => <Avatar name={name} src={src} className={className} />}
    onProfile={userId => onProfile(userId, post.id, 0)}
    onSend={(content, parentId) => onComment(post.id, content, parentId)}
    onDelete={id => onDeleteComment(post.id, id)}
    onClose={close} />}
/>{reelAd(postIndex)}</Fragment>;
            const postComments = comments[post.id] ?? [];
            const repostCount = reelCounts[post.id]?.reposts ?? 0;
            const isReposted = reposts.some(item => item.post_id === post.id && item.user_id === currentUserId);
            const active = activeReelId === post.id;
            const isNext = postIndex === activeReelIndex + 1;

            return (
              <Fragment key={post.id}>
              <article className="reel-slide" data-reel-id={post.id} key={post.id}>
                <div className="reel-frame" ref={frame => {
                  if (frame) frameRefs.current.set(post.id, frame);
                  else frameRefs.current.delete(post.id);
                }} onContextMenu={event => handleVideoContextMenu(event, post)} onTouchStart={event => { handleHorizontalGesture(event, 'start'); handleVideoLongPressStart(event, post); }} onTouchMove={handleVideoLongPressMove} onTouchEnd={event => { handleHorizontalGesture(event, 'end'); clearVideoLongPress(); }} onTouchCancel={clearVideoLongPress} onMouseDown={event => handleHorizontalMouse(event, 'start')} onMouseUp={event => handleHorizontalMouse(event, 'end')}>
                  <video preload="none"
                    className="reel-video"
                    tabIndex={active ? 0 : -1}
                    src={active || isNext ? post.media_url ?? undefined : undefined}
                    poster={post.thumbnail_url ?? undefined}
                    playsInline
                    onClick={event => handleVideoTap(event, post)}
                    onPlay={event => {
                      if (!active) return;
                      setIsPlaying(true);
                      showPlaybackFeedback('play');
                      const count = (playCounts.current.get(post.id) ?? 0) + 1;
                      playCounts.current.set(post.id, count);
                      if (count > 1) onTrack(post.id, 'rewatch', Math.round(event.currentTarget.currentTime * 1000), duration ? event.currentTarget.currentTime / duration * 100 : 0, extractHashtags(post.content)[0] ? `#${extractHashtags(post.content)[0]}` : undefined);
                    }}
                    onPause={() => { if (active) { setIsPlaying(false); showPlaybackFeedback('pause'); } }}
                    onLoadedMetadata={event => {
                      if (!active) return;
                      setDuration(event.currentTarget.duration || 0);
                      if (post.id === startPostId && startTime > 0 && resumedReelId.current !== post.id) {
                        event.currentTarget.currentTime = Math.min(startTime, Math.max(0, event.currentTarget.duration - 0.1));
                        setCurrentTime(event.currentTarget.currentTime);
                        resumedReelId.current = post.id;
                      }
                      Array.from(event.currentTarget.textTracks)
                        .filter(track => track.kind === 'captions' || track.kind === 'subtitles')
                        .forEach(track => { track.mode = captionsEnabled ? 'showing' : 'disabled'; });
                    }}
                    onTimeUpdate={event => {
                      if (!active) return;
                      const elapsed = event.currentTarget.currentTime;
                      setCurrentTime(elapsed);
                      const videoDuration = event.currentTarget.duration;
                      if (videoDuration > 0) {
                        const percentage = Math.min(100, elapsed / videoDuration * 100);
                        const milestones = progressMilestones.current.get(post.id) ?? new Set<number>();
                        for (const milestone of [25, 50, 75, 90]) {
                          if (percentage >= milestone && !milestones.has(milestone)) {
                            milestones.add(milestone);
                            onTrack(post.id, 'watch', Math.round(elapsed * 1000), percentage, extractHashtags(post.content)[0] ? `#${extractHashtags(post.content)[0]}` : undefined);
                          }
                        }
                        progressMilestones.current.set(post.id, milestones);
                      }
                      if (elapsed >= 3 && !viewedPosts.current.has(post.id)) {
                        viewedPosts.current.add(post.id);
                        void onView(post.id);
                      }
                    }}
                    onWaiting={() => { if (active) setVideoLoading(true); }}
                    onCanPlay={() => { if (active) setVideoLoading(false); }}
                    onEnded={() => {
                      if (!active) return;
                      const milestones = progressMilestones.current.get(post.id) ?? new Set<number>();
                      const video = videoRefs.current.get(post.id);
                      if (!milestones.has(100)) onTrack(post.id, 'complete', Math.round((video?.duration || 0) * 1000), 100, extractHashtags(post.content)[0] ? `#${extractHashtags(post.content)[0]}` : undefined);
                      if (autoScroll) {
                        const nextReel = feedPosts[postIndex + 1];
                        if (nextReel) scrollToReel(1);
                        else if (hasMoreReels) { pendingAutoAdvance.current = true; onLoadMoreReels(); }
                      }
                    }}
                    onError={() => {
                      if (!active) return;
                      setVideoError('This video could not be loaded.');
                      setVideoLoading(false);
                      onError(new Error('This video could not be loaded.'));
                    }}
                    ref={video => {
                      if (video) videoRefs.current.set(post.id, video);
                      else videoRefs.current.delete(post.id);
                    }}
                  />
                  {active && videoLoading && !videoError && <div className="reel-loading reel-loading-skeleton" role="status"><span className="sr-only">Loading reel</span><i /></div>}
                  {active && videoError && <div className="reel-loading reel-error" role="alert"><span>{videoError}</span><button type="button" onClick={() => { const video = videoRefs.current.get(post.id); setVideoError(''); setVideoLoading(true); if (video) { video.load(); void video.play().catch(() => undefined); } }}>Retry</button></div>}
                  {active && <VideoVolumeControl className="reel-volume-control" controlRef={element => { volumeControlRef.current = element; }} label="Reel" volume={volume} muted={muted} expanded={volumeOpen} onExpandedChange={setVolumeOpen} onToggleMute={toggleReelSound} onVolumeChange={updateReelVolume} />}
                  {active && playbackFeedback && !videoError && <span key={`${post.id}-${playbackFeedback}`} className={`reel-play-feedback ${playbackFeedback}`} aria-hidden="true">{playbackFeedback === 'play' ? <Icon name="play" size={30} /> : <span className="pause-feedback-glyph">Ⅱ</span>}</span>}
                  {heartBurst?.postId === post.id && <span key={heartBurst.id} className="reel-heart-burst" style={{ left: heartBurst.x, top: heartBurst.y }} aria-hidden="true">♥</span>}
                  <div className="reel-player-controls">
                    <div className="reel-control-row">
                      <button onClick={() => scrollToReel(-1)} disabled={feedPosts[0]?.id === post.id} aria-label="Previous reel">↑</button>
                      <button onClick={() => togglePlayback(post.id)} aria-label={isPlaying ? 'Pause reel' : 'Play reel'}>{isPlaying ? '❚❚' : '▶'}</button>
                      <button onClick={() => scrollToReel(1)} disabled={feedPosts[feedPosts.length - 1]?.id === post.id} aria-label="Next reel">↓</button>
                      <span>{formatMediaTime(currentTime)} / {formatMediaTime(duration)}</span>
                    </div>
                    <FormInput
                      aria-label="Reel progress"
                      type="range"
                      min="0"
                      max={duration || 1}
                      step="0.1"
                      value={active ? Math.min(currentTime, duration || 1) : 0}
                      onChange={event => {
                        const time = Number(event.target.value);
                        setCurrentTime(time);
                        const video = videoRefs.current.get(post.id);
                        if (video) video.currentTime = time;
                      }}
                    />
                    <div className="reel-control-row reel-secondary-controls">
                      <button type="button" role="switch" aria-checked={autoScroll} className={`reel-auto-scroll ${autoScroll ? 'active' : ''}`} onClick={() => setAutoScroll(value => !value)}><span>Auto scroll</span><span className="reel-auto-switch" aria-hidden="true"><i /></span></button>
                      <button onClick={() => {
                        const video = videoRefs.current.get(post.id);
                        if (video) video.currentTime = Math.max(0, video.currentTime - 10);
                      }} aria-label="Seek backward 10 seconds">−10s</button>
                      <button onClick={() => {
                        const video = videoRefs.current.get(post.id);
                        if (video) video.currentTime = Math.min(video.duration || 0, video.currentTime + 10);
                      }} aria-label="Seek forward 10 seconds">+10s</button>
                      <FormSelect aria-label="Playback speed" value={playbackRate} onChange={event => setPlaybackRate(Number(event.target.value))}>
      {[0.75, 1, 1.25, 1.5, 2].map(rate => <option key={rate} value={rate}>{rate}×</option>)}
                      </FormSelect>
                      <button onClick={() => void toggleFullscreen(post.id)} aria-label="Toggle fullscreen">⛶</button>
                    </div>
                  </div>
                  <div className="reel-caption">
                    <div className="reel-creator-row"><CollabLine db={db} postId={post.id} onProfile={id => openCreator({ ...post, owner: id })} renderAvatar={(name, src) => <Avatar name={name} src={src} />} owner={{ id: post.owner, username: post.owner_username ?? '', name: post.owner_name ?? null, avatar_url: post.owner_avatar_url ?? null }}><button className="identity-button reel-creator" onClick={() => openCreator(post)}>
                      <Avatar name={post.owner_name} src={post.owner_avatar_url} />
                      <strong>{post.owner_name} <VerifiedMark badge={post.owner_verification_badge} rewardBadge={post.owner_reward_badge} />{post.owner_username && <span className="reel-creator-username"> @{post.owner_username}</span>}</strong>
                    </button></CollabLine>{post.owner !== currentUserId && <button className={`reel-follow ${following.has(post.owner) || pendingFollowTargets.has(post.owner) ? 'following' : ''}`} onClick={() => onFollow(post.owner)}>{following.has(post.owner) ? 'Following' : pendingFollowTargets.has(post.owner) ? 'Requested' : <span role="img" aria-label="Follow">+</span>}</button>}</div>
                    <ReelCaption text={post.content} expanded={expandedCaptionId === post.id} onToggle={() => setExpandedCaptionId(id => id === post.id ? '' : post.id)} onHashtag={onHashtag} onMention={async username => {
                      const { data } = await db!.from('profiles').select('id').ilike('username', username.replace(/_/g, '\\_')).maybeSingle();
                      if (data) openCreator({ ...post, owner: data.id }); else window.alert(`@${username} not found`);
                    }} />
                  </div>
                </div>
                <div className="reel-nav-arrows" aria-label="Reel navigation"><button type="button" onClick={() => scrollToReel(-1)} disabled={postIndex === 0} aria-label="Previous reel"><Icon name="arrow-up" size={22} /></button><button type="button" onClick={() => scrollToReel(1)} disabled={postIndex >= feedPosts.length - 1 && !hasMoreReels} aria-label="Next reel"><Icon name="arrow-down" size={22} /></button></div>
                <div className="reel-action-rail">
                  <button type="button" className="reel-creator-action" onClick={() => openCreator(post)} aria-label={`View ${post.owner_name} profile`}><Avatar name={post.owner_name} src={post.owner_avatar_url} /></button>
                  <button type="button" className={likedPosts.has(post.id) ? 'reel-action active' : 'reel-action'} onClick={() => onLike(post)} aria-label="Like reel"><Icon name="heart" size={23} /><span>{post.like_count}</span></button>
                  <button type="button" className="reel-action" onClick={() => { const opening = commentPostId !== post.id; setCommentPostId(opening ? post.id : ''); if (opening && !commentsLoaded.has(post.id)) onLoadComments(post.id); }} aria-label="Show comments"><Icon name="message" size={23} /><span>{commentCounts[post.id] ?? 'Comments'}</span></button>
                  <button type="button" className="reel-action" onClick={() => onShare(post)} aria-label="Share reel"><Icon name="share" size={23} /><span>Share</span></button>
                  <button type="button" className={isReposted ? 'reel-action active' : 'reel-action'} onClick={() => onRepost(post.id)} aria-label="Repost reel" aria-pressed={isReposted}><Icon name="repeat" size={23} /><span>{repostCount}</span></button>
                  <span className="reel-views" aria-label={`${post.view_count} views`}>◉ {post.view_count}</span>
                                    <button type="button" className={savedItems.has(`post:${post.id}`) ? 'reel-action active' : 'reel-action'} aria-pressed={savedItems.has(`post:${post.id}`)} onClick={() => onSave(post.id)} aria-label={savedItems.has(`post:${post.id}`) ? 'Unsave reel' : 'Save reel'}><Icon name="bookmark" size={23} /><span>{reelCounts[post.id]?.saves ?? 0}</span></button>
                                    <span style={{ position: 'relative', display: 'flex' }}>
                    <button type="button" className="reel-more-button" aria-label="More reel options" aria-expanded={feedbackMenuId === post.id} onClick={() => setFeedbackMenuId(current => current === post.id ? '' : post.id)}>•••</button>
                    {feedbackMenuId === post.id && <>
                      <span style={{ position: 'fixed', inset: 0, zIndex: 19 }} onClick={() => setFeedbackMenuId('')} />
                      <span className="reel-feedback-menu" role="menu" style={{ position: 'absolute', zIndex: 20, right: 0, bottom: 'calc(100% + 8px)', top: 'auto', left: 'auto', display: 'grid', gap: 2, width: 230, padding: 8, border: 0, borderRadius: 12, background: '#fff', boxShadow: '0 12px 40px #0009' }}>
                        {[
                          { label: floatingPlayerId === post.id ? 'Floating Player (On)' : 'Floating Player', icon: 'M4 4h11v5M4 4v16h7M13 12h7v9h-7zM7 8l4 4M11 8v4H7', run: () => void toggleFloatingPlayer(post.id) },
                          { label: 'Captions', icon: 'M3 18 8 6l5 12M5 14h6M21 12v6M21 15a3 3 0 1 1-6 0 3 3 0 0 1 6 0z', run: () => toggleCaptions(post.id) },
                          ...(post.media_type === 'video' ? [{ label: 'Download video', icon: 'M12 4v11m-5-5 5 5 5-5M5 20h14', run: () => onDownloadVideo(post, videoRefs.current.get(post.id)?.currentSrc || post.media_url || undefined) }] : []),
                          { label: 'Not interested', icon: 'M12 21s-8-5.2-8-11a4.6 4.6 0 0 1 8-3 4.6 4.6 0 0 1 8 3c0 5.8-8 11-8 11zM12 7l-2 4 4 2-2 4', run: () => onFeedback(post, 'not_interested') },
                          ...(post.owner !== currentUserId ? [{ label: 'Report', icon: 'M5 21V4h13l-3 4.5 3 4.5H5', run: () => onReport(post) }] : []),
                        ].map(item => (
                          <button type="button" role="menuitem" key={item.label} onClick={() => { item.run(); setFeedbackMenuId(''); }} style={{ display: 'flex', alignItems: 'center', gap: 12, minHeight: 44, padding: '0 10px', border: 0, borderRadius: 8, background: 'transparent', color: '#161823', fontSize: 15, fontWeight: 600, textAlign: 'left' }}>
                            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={item.icon} /></svg>
                            {item.label}
                          </button>
                        ))}
                      </span>
                    </>}
                  </span>
                                  </div>
                
              
                              {commentPostId === post.id && db && (
                <ReelComments ownerId={post.owner} db={db} postId={post.id} userId={currentUserId}
                  renderAvatar={(name, src, className) => <Avatar name={name} src={src} className={className} />}
                  onProfile={userId => onProfile(userId, post.id, videoRefs.current.get(post.id)?.currentTime ?? 0)}
                  onSend={(content, parentId) => onComment(post.id, content, parentId)}
                  onDelete={id => onDeleteComment(post.id, id)}
                  onClose={() => setCommentPostId('')} />
              )}
              </article>
              
              {reelMode === 'forYou' && ((postIndex + 1) % 4 === 0 || postIndex === feedPosts.length - 1) && promotedJobs[Math.floor(postIndex / 4)] && (() => {
                const job = promotedJobs[Math.floor(postIndex / 4)];
                return <ReelJobCard key={`job-${job.id}`} job={job} onOpen={onOpenJob} />;
              })()}
              {reelAd(postIndex)}
              </Fragment>
            );
          })}
          {loadingMoreReels ? (
            <div className="reels-sentinel"><span className="muted small">Loading more reels…</span></div>
          ) : hasMoreReels ? (
            <div ref={endReelRef} className="reels-sentinel" aria-hidden="true" />
          ) : (
            <div className="reels-sentinel"><span className="muted small">You're all caught up.</span></div>
          )}
        </div>
      )}
      {videoContextMenu && contextMenuPost && videoContextMenu.postId === activeReelId && <aside ref={contextMenuRef} className="reel-video-context-menu" role="menu" aria-label="Video options" style={{ left: videoContextMenu.x, top: videoContextMenu.y }} onContextMenu={event => event.preventDefault()}>
        <div className="reel-context-menu-heading">Playback</div>
        <label className="reel-context-speed"><span><Icon name="play" /> Playback speed</span><FormSelect aria-label="Playback speed" value={[0.75, 1, 1.25, 1.5, 2].includes(playbackRate) ? playbackRate : 1} onChange={event => { setPlaybackRate(Number(event.target.value)); setVideoContextMenu(null); }}>
          <option value="0.75">0.75x</option><option value="1">1.0x</option><option value="1.25">1.25x</option><option value="1.5">1.5x</option><option value="2">2.0x</option>
        </FormSelect></label>
        <button type="button" role="switch" aria-checked={autoScroll} className="reel-context-menu-row" onClick={() => { setAutoScroll(value => !value); setVideoContextMenu(null); }}><span><Icon name="arrow-down" /> Auto scroll</span><span className={`reel-context-switch ${autoScroll ? 'active' : ''}`} aria-hidden="true"><i /></span></button>
        <button type="button" className="reel-context-menu-row" onClick={() => { setVideoContextMenu(null); void toggleFloatingPlayer(contextMenuPost.id); }}><span><Icon name="clapperboard" /> Floating player</span><span className="reel-context-menu-trailing">{floatingPlayerId === contextMenuPost.id ? 'On' : 'Open'}</span></button>
        <button type="button" className={`reel-context-menu-row ${contextCaptionsAvailable ? '' : 'unavailable'}`} onClick={() => { toggleCaptions(contextMenuPost.id); setVideoContextMenu(null); }}><span><Icon name="message" /> Captions</span><span className="reel-context-menu-trailing">{contextCaptionsAvailable ? captionsEnabled ? 'On' : 'Off' : 'Unavailable'}</span></button>
        <button type="button" className={`reel-context-menu-row ${!contextMenuPost.allow_download && contextMenuPost.owner !== currentUserId && !isAdmin ? 'unavailable' : ''}`} onClick={() => { onDownloadVideo(contextMenuPost, videoRefs.current.get(contextMenuPost.id)?.currentSrc || contextMenuPost.media_url || undefined); setVideoContextMenu(null); }}><span><Icon name="arrow-down" /> Download video</span></button>
        <div className="reel-context-menu-divider" />
        <button type="button" className="reel-context-menu-row" onClick={() => { onShare(contextMenuPost); setVideoContextMenu(null); }}><span><Icon name="share" /> Share</span></button>
        <button type="button" className="reel-context-menu-row" onClick={() => { onCopyLink(contextMenuPost); setVideoContextMenu(null); }}><span><Icon name="link" /> Copy link</span></button>
      </aside>}
    </section>
  );
}

function ContentPreferencesPanel({ db, userId }: { db: SupabaseClient | null; userId: string }) {
  const [interests, setInterests] = useState<{ interest: string; score: number }[]>([]);
  const [mutedTopics, setMutedTopics] = useState<string[]>([]);
  const [hiddenCreators, setHiddenCreators] = useState<{ id: string; name: string; username: string }[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const loadPreferences = useCallback(async () => {
    if (!db) { setLoading(false); return; }
    setLoading(true);
    setError('');
    const [interestResult, feedbackResult] = await Promise.all([
      db.from('user_interests').select('interest,score').eq('user_id', userId).order('score', { ascending: false }).limit(40),
      db.from('recommendation_feedback').select('creator_id,hashtag,feedback_type').eq('user_id', userId),
    ]);
    if (interestResult.error || feedbackResult.error) {
      setError(interestResult.error?.message ?? feedbackResult.error?.message ?? 'Could not load preferences.');
      setLoading(false);
      return;
    }
    const items = (interestResult.data ?? []) as { interest: string; score: number }[];
    const feedback = (feedbackResult.data ?? []) as { creator_id: string | null; hashtag: string | null; feedback_type: string }[];
    const creatorIds = [...new Set(feedback.filter(item => item.feedback_type === 'hide_creator' && item.creator_id).map(item => item.creator_id!))];
    const profilesResult = creatorIds.length
      ? await db.from('profiles').select('id,name,username').in('id', creatorIds)
      : { data: [], error: null };
    if (profilesResult.error) setError(profilesResult.error.message);
    setInterests(items);
    setMutedTopics([...new Set(feedback.filter(item => item.feedback_type === 'mute_hashtag' && item.hashtag).map(item => item.hashtag!))]);
    setHiddenCreators((profilesResult.data ?? []) as { id: string; name: string; username: string }[]);
    setLoading(false);
  }, [db, userId]);

  useEffect(() => { void loadPreferences(); }, [loadPreferences]);

  async function removePreference(kind: 'interest' | 'muted_topic' | 'hidden_creator', value: string) {
    if (!db || busy) return;
    setBusy(true);
    const { error: removeError } = await db.rpc('remove_recommendation_preference', { p_kind: kind, p_value: value });
    if (removeError) setError(removeError.message);
    else await loadPreferences();
    setBusy(false);
  }

  async function resetPreferences() {
    if (!db || busy || !window.confirm('Reset your learned interests, muted topics and hidden creators?')) return;
    setBusy(true);
    const { error: resetError } = await db.rpc('reset_recommendation_preferences');
    if (resetError) setError(resetError.message);
    else await loadPreferences();
    setBusy(false);
  }

  const liked = interests.filter(item => Number(item.score) > 0);
  const notInterested = interests.filter(item => Number(item.score) < 0);
  const topicChip = (label: string, key: string) => <span className="preference-chip" key={key}>{label}<button type="button" aria-label={`Remove ${label}`} disabled={busy} onClick={() => void removePreference('interest', key)}>×</button></span>;

  return <section className="content-preferences-card" aria-labelledby="content-preferences-title">
    <div className="content-preferences-heading"><div><p className="eyebrow">YOUR FEED</p><h2 id="content-preferences-title">Content Preferences</h2><p className="muted small">Review topics and creators that shape your For You recommendations.</p></div><button type="button" className="button button-outline button-small" disabled={busy || loading} onClick={() => void resetPreferences()}>Reset preferences</button></div>
    {loading ? <p className="muted small">Loading your preferences…</p> : <div className="content-preferences-grid">
      <div className="preference-group"><strong>Topics you like</strong><div className="preference-chips">{liked.map(item => topicChip(item.interest, item.interest))}{!liked.length && <span className="muted small">Your interests will appear as you use reels.</span>}</div></div>
      <div className="preference-group"><strong>Topics you are not interested in</strong><div className="preference-chips">{notInterested.map(item => topicChip(item.interest, item.interest))}{mutedTopics.map(topic => <span className="preference-chip" key={`#${topic}`}>#{topic}<button type="button" aria-label={`Remove #${topic} from muted topics`} disabled={busy} onClick={() => void removePreference('muted_topic', topic)}>×</button></span>)}{!notInterested.length && !mutedTopics.length && <span className="muted small">No topics muted.</span>}</div></div>
      <div className="preference-group"><strong>Hidden creators</strong><div className="preference-chips">{hiddenCreators.map(creator => <span className="preference-chip" key={creator.id}>{creator.name || `@${creator.username}`}<button type="button" aria-label={`Show ${creator.name} in recommendations again`} disabled={busy} onClick={() => void removePreference('hidden_creator', creator.id)}>×</button></span>)}{!hiddenCreators.length && <span className="muted small">No creators hidden.</span>}</div></div>
    </div>}
    {error && <p role="status" className="status-message">{error}</p>}
  </section>;
}

function CreateDialog({
  kind, busy, message, sharedReel = null, editingPost = null, initialDraft = null, initialStep = 0, initialContent = '', uploadIntent = null,
  onClose, onSubmit, onClearMessage, onSavePostDraft,
}: {
  kind: CreateKind;
  busy: boolean;
  message: string;
  sharedReel?: Post | null;
  editingPost?: Post | null;
  initialDraft?: PostDraft | null;
  initialStep?: number;
  initialContent?: string;
  uploadIntent?: 'image' | 'video' | null;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClearMessage: () => void;
  onSavePostDraft?: (formData: FormData, id: string | null, media: DraftMedia[], files: File[], cover: File | null, coverUrl: string | null) => Promise<PostDraft>;
}) {
  const [selectedMedia, setSelectedMedia] = useState<File[]>([]);
  const [selectedCameraMedia, setSelectedCameraMedia] = useState<File[]>([]);
  const [selectedStoryMedia, setSelectedStoryMedia] = useState<File | null>(null);
  const [cameraTarget, setCameraTarget] = useState<'post' | 'story' | null>(null);
  const [selectedCover, setSelectedCover] = useState<File | null>(null);
  const [savedMedia, setSavedMedia] = useState<DraftMedia[]>(initialDraft?.media ?? []);
  const [savedCoverUrl, setSavedCoverUrl] = useState(initialDraft?.cover_url ?? null);
  const [postStep, setPostStep] = useState(Math.max(0, Math.min(4, initialStep)));
  const [draftId, setDraftId] = useState<string | null>(initialDraft?.id ?? null);
  const [draftSaving, setDraftSaving] = useState(false);
  const [draftStatus, setDraftStatus] = useState('');
  const formRef = useRef<HTMLFormElement>(null);
  const draftSavingRef = useRef(false);
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const galleryInputRef = useRef<HTMLInputElement>(null);
  const videoInputRef = useRef<HTMLInputElement>(null);
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const storyGalleryInputRef = useRef<HTMLInputElement>(null);
  const storyCameraInputRef = useRef<HTMLInputElement>(null);
  const allSelectedMedia = [...selectedMedia, ...selectedCameraMedia];
  const [editing, setEditing] = useState<{ file: File; index: number; target: 'post' | 'story' } | null>(null);
  const canEdit = (file?: File | null) => Boolean(file && file.type !== 'image/gif' && !/-edited\.\w+$/.test(file.name));
  function setInputFiles(input: HTMLInputElement | null, files: File[]) {
    if (!input) return;
    const transfer = new DataTransfer(); files.forEach(file => transfer.items.add(file)); input.files = transfer.files;
  }
  function applyEdit(file: File, music: File | null) {
    if (!editing) return;
    if (editing.target === 'story') {
      setSelectedStoryMedia(file);
      setInputFiles(storyGalleryInputRef.current, [file]);
      setInputFiles(storyCameraInputRef.current, []);
      const audioInput = formRef.current?.elements.namedItem('story_audio');
      if (music && audioInput instanceof HTMLInputElement) setInputFiles(audioInput, [music]);
    } else {
      const files = allSelectedMedia.map((item, index) => index === editing.index ? file : item);
      setSelectedMedia(files); setSelectedCameraMedia([]);
      setInputFiles(galleryInputRef.current, files);
      setInputFiles(cameraInputRef.current, []);
      setInputFiles(videoInputRef.current, []);
      scheduleDraftAutosave();
    }
    setEditing(null);
  }
  const previewUrls = useMemo(() => allSelectedMedia.map(file => URL.createObjectURL(file)), [selectedMedia, selectedCameraMedia]);
  useEffect(() => () => previewUrls.forEach(url => URL.revokeObjectURL(url)), [previewUrls]);
  useEffect(() => { onClearMessage(); }, [kind, onClearMessage]);
  useEffect(() => {
    if (kind !== 'post' || !uploadIntent) return;
    const timer = window.setTimeout(() => (uploadIntent === 'image' ? galleryInputRef.current : videoInputRef.current)?.click(), 0);
    return () => window.clearTimeout(timer);
  }, [kind, uploadIntent]);
  useEffect(() => {
    if (kind !== 'post' || !initialContent || !formRef.current) return;
    const caption = formRef.current.elements.namedItem('content');
    if (caption instanceof HTMLTextAreaElement && !caption.value) caption.value = initialContent;
  }, [initialContent, kind]);
  const option = createOptions.find(item => item.kind === kind);
  const isPost = kind === 'post';
  const isStory = kind === 'story';
  const isAd = kind === 'ad';
  const needsPrice = ['product', 'service', 'job'].includes(kind);
  const existingPostMedia = editingPost
    ? [...new Set([...(editingPost.media_urls ?? []), ...(editingPost.media_url ? [editingPost.media_url] : [])])]
    : [];
  const draftPreviewMedia = [...savedMedia.map(item => ({ url: item.url, type: item.media_type, name: item.name, thumbnail: item.thumbnail_url ?? null })), ...existingPostMedia.map((url, index) => ({ url, type: editingPost?.media_type ?? 'image', name: `Current media ${index + 1}`, thumbnail: editingPost?.thumbnail_url ?? null }))];
  const coverPreviewUrl = useMemo(() => selectedCover ? URL.createObjectURL(selectedCover) : '', [selectedCover]);
  const storyPreviewUrl = useMemo(() => selectedStoryMedia ? URL.createObjectURL(selectedStoryMedia) : '', [selectedStoryMedia]);
  useEffect(() => () => { if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl); }, [coverPreviewUrl]);
  useEffect(() => () => { if (storyPreviewUrl) URL.revokeObjectURL(storyPreviewUrl); }, [storyPreviewUrl]);

  async function saveDraftNow() {
    if (!isPost || editingPost || !onSavePostDraft || draftSavingRef.current || !formRef.current) return;
    const formData = new FormData(formRef.current);
    const files = [...selectedMedia, ...selectedCameraMedia];
    if (files.length || selectedCover) return;
    const caption = String(formData.get('content') ?? '').trim();
    if (!draftId && !caption && !files.length && !savedMedia.length && !selectedCover && !savedCoverUrl) return;
    draftSavingRef.current = true;
    setDraftSaving(true);
    setDraftStatus('Saving draft…');
    try {
      const saved = await onSavePostDraft(formData, draftId, savedMedia, files, selectedCover, savedCoverUrl);
      setDraftId(saved.id);
      setSavedMedia(saved.media);
      setSavedCoverUrl(saved.cover_url ?? null);
      setSelectedMedia([]);
      setSelectedCameraMedia([]);
      setSelectedCover(null);
      if (galleryInputRef.current) galleryInputRef.current.value = '';
      if (cameraInputRef.current) cameraInputRef.current.value = '';
      if (coverInputRef.current) coverInputRef.current.value = '';
      setDraftStatus(`Draft saved · ${new Date(saved.updated_at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`);
    } catch (error) {
      setDraftStatus(`Draft save failed: ${errorText(error)}`);
    } finally {
      draftSavingRef.current = false;
      setDraftSaving(false);
    }
  }

  function scheduleDraftAutosave() {
    if (!isPost || editingPost) return;
    setDraftStatus('Unsaved changes');
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    draftTimerRef.current = setTimeout(() => { void saveDraftNow(); }, 1100);
  }

  function closeComposer() {
    if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
    if (isPost && !editingPost && draftStatus === 'Unsaved changes') {
      void saveDraftNow().finally(onClose);
    } else onClose();
  }

  useEffect(() => () => { if (draftTimerRef.current) clearTimeout(draftTimerRef.current); }, []);
  const localDateTime = (hoursFromNow: number) => {
    const value = new Date(Date.now() + hoursFromNow * 60 * 60 * 1000);
    value.setMinutes(value.getMinutes() - value.getTimezoneOffset());
    return value.toISOString().slice(0, 16);
  };


  return (
    <>
    <div className="modal-backdrop" onMouseDown={onClose}>
      <AppForm ref={formRef} className={`card modal create-dialog ${isPost ? 'create-post-dialog' : ''}`} onChange={scheduleDraftAutosave} onSubmit={event => {
        if (isPost && postStep < 4) { event.preventDefault(); setPostStep(step => Math.min(4, step + 1)); return; }
        if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
        onSubmit(event);
      }} onMouseDown={event => event.stopPropagation()}>
        <div className="row">
          <div><p className="eyebrow">{editingPost ? 'POST EDITOR' : initialDraft ? 'CONTINUE DRAFT' : 'CREATE'}</p><h2>{editingPost ? 'Edit post' : option?.label ?? 'Create'}</h2></div>
          <button type="button" className="icon-button" aria-label="Close" onClick={closeComposer}>×</button>
        </div>
        <p role="status" aria-live="polite" className="status-message">{message}</p>
        {isPost ? (
          <>
            <div className="create-post-stepper" aria-label="Post creation steps">{['Media', 'Details', 'Audience', 'Options', 'Publish'].map((step, index) => <button type="button" key={step} className={postStep === index ? 'active' : postStep > index ? 'complete' : ''} onClick={() => setPostStep(index)}><span>{index + 1}</span>{step}</button>)}</div>
            <fieldset className="create-post-step" hidden={postStep !== 0}>
              <legend>Select media</legend>
              <DailyLimit db={db} kind="media_post" refresh={busy} />
              <div className="composer-media-actions"><button type="button" className="composer-media-button" onClick={() => setCameraTarget('post')}><Icon name="camera"/> Camera</button><button type="button" className="composer-media-button" onClick={() => galleryInputRef.current?.click()}><Icon name="plus"/> Gallery</button></div>
              <FormInput ref={galleryInputRef} className="composer-file-input" type="file" name="media" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" multiple onChange={event => { if (event.currentTarget.files?.length) setPostStep(step => Math.max(step, 1)); const files = Array.from(event.currentTarget.files ?? []); setSelectedMedia(files); setSelectedCameraMedia([]); if (cameraInputRef.current) cameraInputRef.current.value = ''; if (videoInputRef.current) videoInputRef.current.value = ''; }} aria-label="Choose photos or a video from gallery" />
            <FormInput ref={videoInputRef} className="composer-file-input" type="file" name="video_media" accept="video/mp4,video/webm" onChange={event => { if (event.currentTarget.files?.length) setPostStep(step => Math.max(step, 1)); setSelectedMedia(Array.from(event.currentTarget.files ?? [])); setSelectedCameraMedia([]); if (galleryInputRef.current) galleryInputRef.current.value = ''; if (cameraInputRef.current) cameraInputRef.current.value = ''; }} aria-label="Choose a video from gallery" />
              <FormInput ref={cameraInputRef} className="composer-file-input" type="file" name="camera_media" accept="image/*" capture="environment" onChange={event => { if (event.currentTarget.files?.length) setPostStep(step => Math.max(step, 1)); setSelectedCameraMedia(Array.from(event.currentTarget.files ?? [])); setSelectedMedia([]); if (galleryInputRef.current) galleryInputRef.current.value = ''; if (videoInputRef.current) videoInputRef.current.value = ''; }} aria-label="Take a photo with camera" />
              <p className="muted tiny composer-media-hint">Choose up to 10 photos, or one MP4/WebM video. Select again to replace your selection.</p>
              {(draftPreviewMedia.length > 0 || allSelectedMedia.length > 0) && <div className="media-upload-previews" aria-label="Post media preview">
                {draftPreviewMedia.map((item, index) => <div className="create-media-preview" key={`${item.url}-${index}`}>
                  {item.type === 'video' ? <SignedVideo src={item.url} poster={item.thumbnail ?? undefined} muted playsInline preload="metadata" /> : <SignedImage src={item.url} alt="Saved post image preview" />}
                  {initialDraft && <button type="button" aria-label={`Remove ${item.name}`} onClick={() => { setSavedMedia(current => current.filter(media => media.url !== item.url)); scheduleDraftAutosave(); }}>Remove</button>}
                </div>)}
                {allSelectedMedia.map((file, index) => <div className="create-media-preview" key={`${file.name}-${index}`}>
                  {file.type.startsWith('video/') ? <video preload="none" src={previewUrls[index]} controls playsInline /> : <img src={previewUrls[index]} alt={`Selected image ${index + 1}`} />}
                  {canEdit(file) && <button type="button" onClick={() => setEditing({ file, index, target: 'post' })}>Edit</button>}
                  <button type="button" aria-label={`Remove ${file.name}`} onClick={() => { if (index < selectedMedia.length) setSelectedMedia(current => current.filter((_, itemIndex) => itemIndex !== index)); else setSelectedCameraMedia(current => current.filter((_, itemIndex) => itemIndex !== index - selectedMedia.length)); }}>Remove</button>
                </div>)}
              </div>}
              <label className="field-label">Cover image (optional)<FormInput ref={coverInputRef} type="file" name="cover_media" accept="image/jpeg,image/png,image/webp,image/gif" onChange={event => setSelectedCover(event.currentTarget.files?.[0] ?? null)} /><small className="muted">Choose an image to use as the video cover.</small></label>
              {selectedCover && coverPreviewUrl && <div className="create-cover-preview"><img src={coverPreviewUrl} alt="Selected cover preview"/><button type="button" className="text-button" onClick={() => { setSelectedCover(null); if (coverInputRef.current) coverInputRef.current.value = ''; }}>Remove cover</button></div>}
              {!selectedCover && savedCoverUrl && <div className="create-cover-preview"><SignedImage src={savedCoverUrl} alt="Saved cover preview"/><button type="button" className="text-button" onClick={() => setSavedCoverUrl(null)}>Remove cover</button></div>}
            </fieldset>
            <fieldset className="create-post-step" hidden={postStep !== 1}>
              <legend>Post details</legend>
              <label className="field-label">Caption<MentionField db={db} multiline name="content" defaultValue={initialDraft?.content ?? editingPost?.content ?? ''} placeholder="Write a caption. Add #hashtags or @mentions…" maxLength={2200} rows={6} /></label>
              <CollabPicker db={db} postId={editingPost?.id} />
              <p className="muted tiny">Hashtags and @mentions in your caption are linked automatically.</p>
              <label className="field-label">Location<FormInput name="location" defaultValue={initialDraft?.location ?? editingPost?.location ?? ''} placeholder="Add a place" maxLength={160} /></label>
              <label className="field-label">Accessibility description<FormInput name="alt_text" defaultValue={initialDraft?.alt_text ?? editingPost?.alt_text ?? ''} placeholder="Describe the media for screen reader users" maxLength={500} /></label>
            </fieldset>
            <fieldset className="create-post-step" hidden={postStep !== 2}>
              <legend>Audience and privacy</legend>
              <label className="field-label">Who can see this post<FormSelect name="visibility" defaultValue={initialDraft?.visibility ?? editingPost?.visibility ?? 'public'}><option value="public">Public</option><option value="private">Followers</option><option value="only_me">Only me</option></FormSelect></label>
              <div className="audience-explanations"><p><strong>Public</strong><span>Anyone can view it. Private accounts still limit access to approved followers.</span></p><p><strong>Followers</strong><span>Only approved followers can view it.</span></p><p><strong>Only me</strong><span>Only you can view it.</span></p></div>
            </fieldset>
            <fieldset className="create-post-step" hidden={postStep !== 3}>
              <legend>Advanced options</legend>
              <label className="field-label">Who can comment<FormSelect name="comment_audience" defaultValue={(initialDraft?.allow_comments ?? editingPost?.allow_comments) === false ? 'off' : initialDraft?.comment_audience ?? editingPost?.comment_audience ?? 'everyone'}><option value="everyone">Everyone</option><option value="followers">Followers</option><option value="off">Off</option></FormSelect></label>
              <label className="checkbox-row"><FormInput type="checkbox" name="allow_sharing" defaultChecked={initialDraft?.allow_sharing ?? editingPost?.allow_sharing ?? true} /> Allow sharing</label>
              <label className="checkbox-row"><FormInput type="checkbox" name="allow_repost" defaultChecked={initialDraft?.allow_repost ?? editingPost?.allow_repost ?? true} /> Allow reposting</label>
              <label className="checkbox-row"><FormInput type="checkbox" name="allow_download" defaultChecked={initialDraft?.allow_download ?? editingPost?.allow_download ?? true} /> Allow photo and video downloads</label>
              <label className="checkbox-row"><FormInput type="checkbox" name="hide_like_count" defaultChecked={initialDraft?.hide_like_count ?? editingPost?.hide_like_count ?? false} /> Hide like counts</label>
            </fieldset>
            <section className="create-post-step" hidden={postStep !== 4} aria-label="Review and publish">
              <h3>Review your post</h3>
              <p>{initialDraft?.content || editingPost?.content || 'Your caption will appear here after you add it.'}</p>
              <p className="muted small">{draftPreviewMedia.length + allSelectedMedia.length} media item(s) · {initialDraft?.visibility ?? editingPost?.visibility ?? 'public'} audience</p>
              {draftStatus && <p className={draftStatus.startsWith('Draft save failed') ? 'status-message' : 'muted small'} role="status">{draftStatus}</p>}
            </section>
            {!draftStatus && initialDraft && <span className="sr-only">Draft opened</span>}
            <FormInput type="hidden" name="draft_id" value={draftId ?? ''} />
            {draftStatus && postStep !== 4 && <p className={`draft-autosave-status ${draftStatus.startsWith('Draft save failed') ? 'error' : ''}`} role="status">{draftStatus}</p>}
          </>
        ) : isStory ? (
          <>
            {sharedReel && <div className="story-reel-share-preview">{sharedReel.thumbnail_url ? <SignedImage src={sharedReel.thumbnail_url} alt="Reel preview"/> : sharedReel.media_url && <SignedVideo src={sharedReel.media_url} muted playsInline preload="metadata"/>}<span><strong>{sharedReel.owner_name}</strong><small>Original Reel</small><small>{sharedReel.content}</small></span></div>}
            <label className="field-label">Story text (optional)<FormTextarea name="caption" placeholder="Add a status or caption…" maxLength={500} rows={3} /></label>
            {!sharedReel && <div className="composer-media-actions"><button type="button" className="composer-media-button" onClick={() => storyGalleryInputRef.current?.click()}><Icon name="plus"/> Gallery</button><button type="button" className="composer-media-button" onClick={() => setCameraTarget('story')}><Icon name="camera"/> Camera</button></div>}
            {!sharedReel && <>
            <FormInput ref={storyGalleryInputRef} className="composer-file-input" type="file" name="story_media" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" onChange={event => { const file = event.currentTarget.files?.[0] ?? null; setSelectedStoryMedia(file); if (storyCameraInputRef.current) storyCameraInputRef.current.value = ''; }} aria-label="Choose story photo or video" />
            <FormInput ref={storyCameraInputRef} className="composer-file-input" type="file" name="story_camera" accept="image/*,video/mp4,video/webm" capture="environment" onChange={event => { const file = event.currentTarget.files?.[0] ?? null; setSelectedStoryMedia(file); if (storyGalleryInputRef.current) storyGalleryInputRef.current.value = ''; }} aria-label="Take a story photo with camera" />
            {selectedStoryMedia && <div className="create-media-preview story-create-preview">{selectedStoryMedia.type.startsWith('video/') ? <video preload="none" src={storyPreviewUrl} controls playsInline /> : <img src={storyPreviewUrl} alt="Story preview" />}{canEdit(selectedStoryMedia) && <button type="button" onClick={() => setEditing({ file: selectedStoryMedia!, index: 0, target: 'story' })}>Edit</button>}<button type="button" onClick={() => { setSelectedStoryMedia(null); if (storyGalleryInputRef.current) storyGalleryInputRef.current.value = ''; if (storyCameraInputRef.current) storyCameraInputRef.current.value = ''; }}>Remove</button></div>}
            <p className="muted tiny composer-media-hint">Stories expire after 24 hours. Camera access depends on your device and browser.</p>
            <label className="field-label">Add music / audio (optional)<FormInput type="file" name="story_audio" accept="audio/*" /><span className="muted tiny">Upload audio you have permission to use. Viewers can play it with the story.</span></label>
            </>}
          </>
        ) : isAd ? (
          <>
            <label className="field-label">Campaign name<FormInput name="title" required minLength={3} maxLength={100} /></label>
            <label className="field-label">Advertisement text<FormTextarea name="content" placeholder="What are you promoting?" required maxLength={1000} rows={3} /></label>
            <label className="field-label">Image or video<FormInput name="ad_media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" required /><span className="muted tiny">Up to 30 MB. Your ad must pass review before delivery.</span></label>
            <label className="field-label">Destination website<FormInput name="destination_url" type="url" placeholder="https://example.com" required /></label>
            <div className="form-grid-2">
              <label className="field-label">Total budget (Rs)<FormInput name="budget" type="number" min="1" step="1" required /></label>
              <label className="field-label">Daily limit (optional)<FormInput name="daily_budget" type="number" min="1" step="1" /><span className="muted tiny">Must not exceed total budget.</span></label>
              <label className="field-label">Audience area<FormSelect name="audience" defaultValue="All Pakistan"><option>All Pakistan</option><option>Lahore</option><option>Karachi</option><option>Islamabad</option><option>Remote</option></FormSelect></label>
              <label className="field-label">Call to action<FormSelect name="call_to_action" defaultValue="Learn more"><option>Learn more</option><option>Shop now</option><option>Sign up</option><option>Contact us</option><option>Book now</option></FormSelect></label>
              <label className="field-label">Starts<FormInput name="starts_at" type="datetime-local" required defaultValue={localDateTime(1)} /></label>
              <label className="field-label">Ends<FormInput name="ends_at" type="datetime-local" required defaultValue={localDateTime(24 * 7)} /></label>
            </div>
            <fieldset className="ad-placement-fieldset"><legend>Placements</legend>
              {(['feed', 'reels', 'explore'] as const).map((placement, index) => <label className="checkbox-row" key={placement}><FormInput type="checkbox" name="placements" value={placement} defaultChecked={index === 0} />{placement === 'feed' ? 'Home feed' : placement === 'reels' ? 'Reels' : 'Explore'}</label>)}
            </fieldset>
          </>
        ) : (
          <>
            <FormInput name="title" placeholder={kind === 'business' ? 'Business name' : 'Title'} required minLength={3} maxLength={100} />
            <FormSelect name="category" defaultValue={kind === 'job' ? 'Business' : 'Other'}>
              {categories.map(category => <option key={category}>{category}</option>)}
            </FormSelect>
            <FormTextarea name="description" placeholder="Description" required maxLength={3000} rows={4} />
            <FormInput name="city" placeholder="City or Remote" defaultValue="Remote" maxLength={80} />
            {needsPrice && <FormInput name="price" type="number" min="0" step="1" placeholder={kind === 'job' ? 'Monthly pay (Rs, optional)' : 'Price (Rs)'} required={kind !== 'job'} />}
            {kind === 'job' && <FormSelect name="jobType"><option>Full-time</option><option>Part-time</option><option>Internship</option><option>Freelance</option></FormSelect>}
          </>
        )}
        <div className="row end">
          <button type="button" className="button button-outline" onClick={onClose}>Cancel</button>
          <button className="button" disabled={busy}>{busy ? 'Publishing...' : isPost && postStep < 4 ? 'Next' : 'Publish'}</button>
        </div>
      </AppForm>
    </div>
    {cameraTarget && <CameraCapture onGallery={() => { (cameraTarget === 'story' ? storyGalleryInputRef : galleryInputRef).current?.click(); setCameraTarget(null); }} onClose={() => setCameraTarget(null)} onFallback={() => (cameraTarget === 'story' ? storyCameraInputRef.current : cameraInputRef.current)?.click()} onCapture={file => {
      const input = cameraTarget === 'story' ? storyCameraInputRef.current : cameraInputRef.current;
      if (input) {
        const transfer = new DataTransfer(); transfer.items.add(file); input.files = transfer.files;
        input.dispatchEvent(new Event('change', { bubbles: true }));
      }
      setCameraTarget(null);
    }} />}
    {editing && <MediaEditor file={editing.file} allowPhotoMusic={editing.target === 'story'} onClose={() => setEditing(null)} onDone={applyEdit} />}
    </>
  );
}


function HomeDiscoveryRail({
  db, userId, city, country, profiles, following, posts, onProfile, onFollow, onHashtag, onMarketplace, onLeaderboard, onDiscover,
}: {
  db: SupabaseClient;
  userId: string;
  city: string;
  country: string;
  profiles: Record<string, Profile>;
  following: Set<string>;
  posts: Post[];
  onProfile: (id: string) => void;
  onFollow: (id: string) => void;
  onHashtag: (tag: string) => void;
  onMarketplace: (search?: string) => void;
  onLeaderboard: () => void;
  onDiscover: () => void;
}) {
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [leaders, setLeaders] = useState<Array<{ user_id: string; display_name: string; username: string; avatar_url: string | null; follower_count: number }>>([]);

  useEffect(() => {
    let active = true;
    void Promise.all([
      db.from('products').select('id,owner,name,description,category,subcategory,images,video_url,price,discount_price,stock_quantity,condition,brand,sku,variations,sizes,colors,delivery_charges,return_policy,specifications,location,city,country,whatsapp_phone,availability_status,created_at').eq('review_status', 'approved').in('availability_status', ['in_stock', 'pre_order']).order('created_at', { ascending: false }).limit(12),
      db.rpc('get_global_leaderboard', { mode: 'followers', row_limit: 5, row_offset: 0 }),
    ]).then(([productResult, leaderboardResult]) => {
      if (!active) return;
      setProducts((productResult.data ?? []) as ProductRecord[]);
      setLeaders((leaderboardResult.data ?? []) as typeof leaders);
    });
    return () => { active = false; };
  }, [db, userId]);

  const localProducts = products.filter(product => city
    ? matchesExactCatalogLocation(product, city, country)
    : !country || product.country.toLowerCase() === country.toLowerCase()).slice(0, 4);
  const suggestions = Object.values(profiles).filter(person => person.id !== userId && !following.has(person.id) && !person.is_private).slice(0, 4);
  const trending = useMemo(() => {
    const counts = new Map<string, number>();
    posts.forEach(post => {
      for (const match of post.content.matchAll(/#([a-zA-Z0-9_]+)/g)) {
        const tag = match[1].toLowerCase();
        counts.set(tag, (counts.get(tag) ?? 0) + 1);
      }
    });
    return [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
  }, [posts]);

  return <aside className="right-rail home-discovery-rail">
    <section className="card home-rail-card home-marketplace-card">
      <div className="home-rail-heading"><h2><Icon name="shopping-bag"/> Marketplace</h2><button type="button" onClick={() => onMarketplace()}>See all <Icon name="arrow-right"/></button></div>
      {localProducts.length ? <div className="home-product-grid">{localProducts.map(product => <button type="button" className="home-product-tile" key={product.id} onClick={() => onMarketplace(product.name)}>
        {product.images[0] ? <SignedImage src={product.images[0]} alt={product.name}/> : <span className="home-product-placeholder"><Icon name="shopping-bag"/></span>}
        <span className="home-product-meta"><strong>Rs {Number(product.discount_price ?? product.price).toLocaleString()}</strong><small>{product.name}</small></span>
      </button>)}</div> : <p className="muted small home-rail-empty">No available products{city ? ` near ${city}` : ''} yet.</p>}
      <button type="button" className="button button-outline button-small home-rail-wide-action" onClick={() => onMarketplace()}>View all products <Icon name="arrow-right"/></button>
    </section>
    <section className="card home-rail-card">
      <div className="home-rail-heading"><h2><Icon name="users"/> People to follow</h2><button type="button" onClick={onDiscover}>Discover</button></div>
      {suggestions.length ? <div className="home-suggestion-list">{suggestions.map(person => <div className="home-suggestion" key={person.id}>
        <button type="button" className="identity-button" onClick={() => onProfile(person.id)}><Avatar name={person.name} src={person.avatar_url}/><span><strong>{person.name}</strong><small>@{person.username}</small></span></button>
        <button type="button" className="button button-small" onClick={() => onFollow(person.id)}>Follow</button>
      </div>)}</div> : <p className="muted small home-rail-empty">People you may know will appear here as you discover Qlipzagram.</p>}
    </section>
    <section className="card home-rail-card home-leaderboard-card">
      <div className="home-rail-heading"><h2><Icon name="trophy"/> Leaderboard</h2><button type="button" onClick={onLeaderboard}>See all <Icon name="arrow-right"/></button></div>
      {leaders.length ? <div className="home-leader-list">{leaders.slice(0, 3).map((leader, index) => <button type="button" className="home-leader-row" key={leader.user_id} onClick={() => onProfile(leader.user_id)}>
        <strong className="home-leader-rank">{index + 1}</strong><Avatar name={leader.display_name} src={leader.avatar_url}/><span><strong>{leader.display_name}</strong><small>{Number(leader.follower_count).toLocaleString()} followers</small></span>
      </button>)}</div> : <p className="muted small home-rail-empty">Live rankings will appear here.</p>}
      <button type="button" className="home-rail-wide-action" onClick={onLeaderboard}>Open global leaderboard <Icon name="arrow-right"/></button>
    </section>
    <section className="card home-rail-card home-trending-card">
      <div className="home-rail-heading"><h2>Trending hashtags</h2><Icon name="megaphone"/></div>
      {trending.length ? trending.map(([tag, count]) => <button type="button" className="home-trending-row" key={tag} onClick={() => onHashtag(`#${tag}`)}><span>#</span><strong>#{tag}</strong><small>{count} posts</small><Icon name="arrow-right"/></button>) : <p className="muted small home-rail-empty">Hashtags from recent posts will appear here.</p>}
    </section>
  </aside>;
}

export default function Page() {
  const [currentPath, setCurrentPath] = useState('/');
  // Section badalne par browser tab ka title aur meta description bhi badlein
  useEffect(() => {
    const page = currentPath.startsWith('/admin') ? { title: 'Admin | Qlipzagram', description: '' } : SEO[currentPath] ?? SEO['/'];
    const apply = () => {
      if (document.title !== page.title) document.title = page.title;
      const meta = document.querySelector('meta[name="description"]');
      if (meta && meta.getAttribute('content') !== page.description) meta.setAttribute('content', page.description);
    };
    // Next.js kabhi purana title wapas laga deta hai, is liye head par nazar rakhte hain
    const observer = new MutationObserver(apply);
    observer.observe(document.head, { childList: true, subtree: true, characterData: true });
    apply();
    return () => observer.disconnect();
  }, [currentPath]);
  const [profileTargetId, setProfileTargetId] = useState('');
  const [reelTargetId, setReelTargetId] = useState('');
  const [reelCommentTargetId, setReelCommentTargetId] = useState('');
  const [reelResumeTime, setReelResumeTime] = useState(0);
  const [profileFromReels, setProfileFromReels] = useState(false);
  const profileSwipeStart = useRef<{ x: number; y: number } | null>(null);
  const profileMouseSwipeStart = useRef<{ x: number; y: number } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(true);
  const [sidebarCreateOpen, setSidebarCreateOpen] = useState(false);
  const [sidebarMoreOpen, setSidebarMoreOpen] = useState(false);
  const [floatingMessagesOpen, setFloatingMessagesOpen] = useState(false);
  const [floatingMessagesSearch, setFloatingMessagesSearch] = useState('');
  const [floatingChatConversationId, setFloatingChatConversationId] = useState('');
  const [sidebarPreferenceLoaded, setSidebarPreferenceLoaded] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [profileCosmetics, setProfileCosmetics] = useState<{ userId: string; keys: string[] }>({ userId: '', keys: [] });
  const cosmeticsUserId = profileTargetId || session?.user.id;
  useEffect(() => {
    if (!db || !cosmeticsUserId || currentPath !== '/profile') return;
    let active = true;
    void db.rpc('get_profile_cosmetics', { target_user: cosmeticsUserId }).then(({ data, error }) => {
      if (!active) return;
      if (error) console.warn('Profile rewards could not be loaded:', error.message);
      setProfileCosmetics({ userId: cosmeticsUserId, keys: error ? [] : (data ?? []) as string[] });
    });
    return () => { active = false; };
  }, [db, cosmeticsUserId, currentPath]);
  const authUserIdRef = useRef<string | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [message, setMessage] = useState('');
  const clearMessage = useCallback(() => setMessage(''), []);
  const reportReelError = useCallback((error: unknown) => {
    setMessage(error instanceof Error ? `Reel playback error: ${error.message}` : 'Reel playback failed.');
  }, []);
  const recordReelView = useCallback(async (postId: string) => {
    if (!db || !session?.user.id) return;
    const { data, error } = await db.rpc('record_reel_view', { target_post: postId });
    if (error) {
      setMessage(error.message);
      return;
    }
    setPosts(current => current.map(post => post.id === postId
      ? { ...post, view_count: Number(data) }
      : post));
    setReelPosts(current => current.map(post => post.id === postId
      ? { ...post, view_count: Number(data) }
      : post));
  }, [session?.user.id]);
  const recordRecommendationEvent = useCallback(async (postId: string | null, eventType: 'watch' | 'complete' | 'rewatch' | 'skip' | 'search' | 'profile_visit' | 'hashtag_view', watchMs = 0, completionPct = 0, eventContext?: string) => {
    if (!db || !session) return;
    const { error } = await db.rpc('record_recommendation_event', {
      p_event_key: crypto.randomUUID(),
      p_event_type: eventType,
      p_post_id: postId || null,
      p_watch_ms: Math.round(watchMs),
      p_completion_pct: Math.round(completionPct * 100) / 100,
      p_event_context: eventContext ?? null,
    });
    if (error) setMessage(error.message);
  }, [session?.user.id]);
  function searchForHashtag(tag: string, returnToFeed = false) {
    const normalized = tag.replace(/^#/, '').trim().slice(0, 64);
    if (!normalized) return;
    setSearch(`#${normalized}`);
    void recordRecommendationEvent(null, 'hashtag_view', 0, 0, `#${normalized}`);
    if (returnToFeed) navigate('/');
  }
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [profileSaving, setProfileSaving] = useState(false);
  const [privacySaving, setPrivacySaving] = useState(false);
  const [signingUp, setSigningUp] = useState(false);
  const [passwordRecovery, setPasswordRecovery] = useState(false);
  const [mfaCheckPending, setMfaCheckPending] = useState(false);
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaFactorId, setMfaFactorId] = useState('');
  const [mfaTotpFactorId, setMfaTotpFactorId] = useState('');
  const [mfaFactorType, setMfaFactorType] = useState<'totp' | 'recovery_code'>('totp');
  const [mfaRecoveryFactorId, setMfaRecoveryFactorId] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaError, setMfaError] = useState('');
  const [mfaBusy, setMfaBusy] = useState(false);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [searchPeople, setSearchPeople] = useState<ConnectionPerson[]>([]);
  const [searchPeopleLoading, setSearchPeopleLoading] = useState(false);
  const [searchPeopleError, setSearchPeopleError] = useState('');
  const [searchCatalogResults, setSearchCatalogResults] = useState<CatalogSearchResult[]>([]);
  const [searchCatalogLoading, setSearchCatalogLoading] = useState(false);
  const [searchCatalogError, setSearchCatalogError] = useState('');
  const [searchOpen, setSearchOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const exploreSearchInputRef = useRef<HTMLInputElement>(null);
  const [catalogSearch, setCatalogSearch] = useState('');
  const [deviceAccounts, setDeviceAccounts] = useState<DeviceAccount[]>([]);
  const [activeAccountId, setActiveAccountId] = useState('');
  const [messagesAccountSwitcherOpen, setMessagesAccountSwitcherOpen] = useState(false);
  const [messagesAccountUnreadCounts, setMessagesAccountUnreadCounts] = useState<Record<string, number>>({});
  const [messagesAccountCountsLoading, setMessagesAccountCountsLoading] = useState(false);
  const messagesAccountCountRequest = useRef(0);
  const [accountManagerOpen, setAccountManagerOpen] = useState(false);
  const [accountMenuOpen, setAccountMenuOpen] = useState(false);
  const [accountMode, setAccountMode] = useState<'login' | 'create'>('login');
  const [accountEmail, setAccountEmail] = useState('');
  const [accountPassword, setAccountPassword] = useState('');
  const [accountName, setAccountName] = useState('');
  const [accountUsername, setAccountUsername] = useState('');
  const [accountBio, setAccountBio] = useState('');
  const [accountAvatarFile, setAccountAvatarFile] = useState<File | null>(null);
  const [accountBusy, setAccountBusy] = useState(false);
  const [unconfirmedEmail, setUnconfirmedEmail] = useState('');
  const [search, setSearch] = useState('');
  const [recentSearches, setRecentSearches] = useState<string[]>([]);
  const [searchResultPost, setSearchResultPost] = useState<Post | null>(null);
  const [searchResultReelPost, setSearchResultReelPost] = useState<Post | null>(null);
  const [searchResultProductId, setSearchResultProductId] = useState('');
  const [searchResultServiceId, setSearchResultServiceId] = useState('');
  const [screenTimeLiveStart, setScreenTimeLiveStart] = useState<number | null>(null);
  useEffect(() => {
    if (currentPath !== '/marketplace') setSearchResultProductId('');
    if (currentPath !== '/services') setSearchResultServiceId('');
  }, [currentPath]);
  const [exploreSearchOpen, setExploreSearchOpen] = useState(false);
  useEffect(() => {
    if (!session || search.trim().length < 2) return;
    const timer = window.setTimeout(() => { void recordRecommendationEvent(null, 'search'); }, 700);
    return () => window.clearTimeout(timer);
  }, [search, session?.user.id, recordRecommendationEvent]);
  const [createKind, setCreateKind] = useState<CreateKind | null>(null);
  const [reportRequest, setReportRequest] = useState<{ targetType: 'user' | 'post' | 'reel' | 'comment' | 'product' | 'service' | 'job' | 'message'; targetId: string; reportedUserId: string | null } | null>(null);
  const [storyReelPost, setStoryReelPost] = useState<Post | null>(null);
  const [editingPost, setEditingPost] = useState<Post | null>(null);
  const [postEditorStep, setPostEditorStep] = useState(0);
  const [postDraftToEdit, setPostDraftToEdit] = useState<PostDraft | null>(null);
  const [postDrafts, setPostDrafts] = useState<PostDraft[]>([]);
  const [postDraftsLoading, setPostDraftsLoading] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [studioOpen, setStudioOpen] = useState(false);
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [darkMode, setDarkMode] = useState(true);
  const [isAdmin, setIsAdmin] = useState(false);
  const [userCity, setUserCity] = useState('');
  const [userCountry, setUserCountry] = useState('Pakistan');
  const [cityDetecting, setCityDetecting] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [followRequests, setFollowRequests] = useState<FollowRequestRecord[]>([]);
  const [pendingFollowTargets, setPendingFollowTargets] = useState<Set<string>>(new Set());
  const [savedProductIds, setSavedProductIds] = useState<Set<string>>(new Set());
  const [savedServiceIds, setSavedServiceIds] = useState<Set<string>>(new Set());
  const [savedJobIds, setSavedJobIds] = useState<Set<string>>(new Set());
  const [likesModalUsers, setLikesModalUsers] = useState<ConnectionPerson[] | null>(null);
  const [likesModalLoading, setLikesModalLoading] = useState(false);
  const [likesModalHasMore, setLikesModalHasMore] = useState(false);
  const [likesModalError, setLikesModalError] = useState('');
  const [likesModalPostId, setLikesModalPostId] = useState('');
  const [likesModalOffset, setLikesModalOffset] = useState(0);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profilesById, setProfilesById] = useState<Record<string, Profile>>({});
  const [profileStats, setProfileStats] = useState<Record<string, ProfileStats>>({});
  const [profileViewCounts, setProfileViewCounts] = useState<Record<string, number>>({});
  const [profileTab, setProfileTab] = useState<ProfileTab>('posts');
  const [profilePostId, setProfilePostId] = useState('');
  const [connectionsKind, setConnectionsKind] = useState<'followers' | 'following' | null>(null);
  const [connectionsSearch, setConnectionsSearch] = useState('');
  const [connectionProfiles, setConnectionProfiles] = useState<ConnectionPerson[]>([]);
  const [connectionsError, setConnectionsError] = useState('');
  const [connectionsLoading, setConnectionsLoading] = useState(false);
  const [connectionsHasMore, setConnectionsHasMore] = useState(false);
  const [connectionsCursor, setConnectionsCursor] = useState<{ name: string; id: string } | null>(null);
  const connectionsSearchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [posts, setPosts] = useState<Post[]>([]);
  const [stories, setStories] = useState<Story[]>([]);
  const [storyViewerIndex, setStoryViewerIndex] = useState(-1);
  const [profileItems, setProfileItems] = useState<Post[]>([]);
  const [profilePageLoading, setProfilePageLoading] = useState(false);
  const [profilePageError, setProfilePageError] = useState('');
  const [profileHasMore, setProfileHasMore] = useState(false);
  const [reelPosts, setReelPosts] = useState<Post[]>([]);
  const [reelJobs, setReelJobs] = useState<JobRecord[]>([]);
  const [jobTargetId, setJobTargetId] = useState('');
  const [reelMode, setReelMode] = useState<'forYou' | 'following' | 'trending' | 'newest'>('forYou');
  const [homeFeedMode, setHomeFeedMode] = useState<'newest' | 'trending' | 'following'>('newest');
  const [homeComposerText, setHomeComposerText] = useState('');
  const [homeEmojiOpen, setHomeEmojiOpen] = useState(false);
  const [textOpen, setTextOpen] = useState(false);
  const [postUploadIntent, setPostUploadIntent] = useState<'image' | 'video' | null>(null);
  const [homeFollowingPosts, setHomeFollowingPosts] = useState<Post[]>([]);
  const [loadingHomeFollowing, setLoadingHomeFollowing] = useState(false);
  const [hasMoreHomeFollowing, setHasMoreHomeFollowing] = useState(false);
  const [homeFollowingError, setHomeFollowingError] = useState('');
  const [exploreFeedMode, setExploreFeedMode] = useState<'forYou' | 'trending' | 'following'>('forYou');
  const [loadingMoreFeed, setLoadingMoreFeed] = useState(false);
  const [feedPageError, setFeedPageError] = useState('');
  const [feedRankedIds, setFeedRankedIds] = useState<string[]>([]);
  const [recommendationFeedbackVersion, setRecommendationFeedbackVersion] = useState(0);
  const [hasMoreFeed, setHasMoreFeed] = useState(true);
  const [loadingMoreReels, setLoadingMoreReels] = useState(false);
  const [hasMoreReels, setHasMoreReels] = useState(true);
  const [recommendationError, setRecommendationError] = useState('');
  const [comments, setComments] = useState<Record<string, Comment[]>>({});
  const [commentCounts, setCommentCounts] = useState<Record<string, number>>({});
  const [commentsLoaded, setCommentsLoaded] = useState<Set<string>>(new Set());
  const [commentsLoading, setCommentsLoading] = useState<Set<string>>(new Set());
  const [commentErrors, setCommentErrors] = useState<Record<string, string>>({});
  const [commentLikeSummaries, setCommentLikeSummaries] = useState<Record<string, CommentLikeSummary>>({});
  const [commentsHaveMore, setCommentsHaveMore] = useState<Record<string, boolean>>({});
  const [likedPosts, setLikedPosts] = useState<Set<string>>(new Set());
  const likeMutationsRef = useRef(new Set<string>());
  const [postReposts, setPostReposts] = useState<PostRepost[]>([]);
  const [listings, setListings] = useState<Listing[]>([]);
  const [savedItems, setSavedItems] = useState<Set<string>>(new Set());
  const [listingActions, setListingActions] = useState<Record<string, string>>({});
  const [following, setFollowing] = useState<Set<string>>(new Set());
  const [followBusyIds, setFollowBusyIds] = useState<Set<string>>(new Set());
  const [campaigns, setCampaigns] = useState<Campaign[]>([]);
  const [sponsoredAds, setSponsoredAds] = useState<DeliveredAd[]>([]);
  const [campaignAnalytics, setCampaignAnalytics] = useState<{ campaign_id: string; impressions: number; clicks: number; ctr: number; spent: number; remaining_budget: number }[]>([]);
  const [campaignDailyAnalytics, setCampaignDailyAnalytics] = useState<{ campaign_id: string; activity_date: string; impressions: number; clicks: number }[]>([]);
  const [conversations, setConversations] = useState<Conversation[]>([]);
  const [activeConversation, setActiveConversation] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [sharedPostDetails, setSharedPostDetails] = useState<Record<string, Post>>({});
  const [messagesReady, setMessagesReady] = useState(false);
  const [hasOlderMessages, setHasOlderMessages] = useState(false);
  const [loadingOlderMessages, setLoadingOlderMessages] = useState(false);
  const [chatReloadToken, setChatReloadToken] = useState(0);
  const [messageDraft, setMessageDraft] = useState('');
  const [inboxTab, setInboxTab] = useState<'messages' | 'activity' | 'requests' | 'groups'>('messages');
  const [mobileChatOpen, setMobileChatOpen] = useState(false);
  const [conversationSearch, setConversationSearch] = useState('');
  const [messageSearch, setMessageSearch] = useState('');
  const [messageSearchResults, setMessageSearchResults] = useState<Message[]>([]);
  const [messageSearchLoading, setMessageSearchLoading] = useState(false);
  const [messageSearchError, setMessageSearchError] = useState('');
  const [conversationMessageMatchIds, setConversationMessageMatchIds] = useState<Set<string>>(new Set());
  const [conversationSearchLoading, setConversationSearchLoading] = useState(false);
  const [conversationSearchError, setConversationSearchError] = useState('');
  const [newMessageOpen, setNewMessageOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [groupInviteMode, setGroupInviteMode] = useState(false);
  const [newMemberQuery, setNewMemberQuery] = useState('');
  const [messagePeople, setMessagePeople] = useState<MessageProfile[]>([]);
  const [selectedGroupMembers, setSelectedGroupMembers] = useState<string[]>([]);
  const [newGroupTitle, setNewGroupTitle] = useState('');
  const [groupMembersOpen, setGroupMembersOpen] = useState(false);
  const [messageToShare, setMessageToShare] = useState<Post | null>(null);
  const [profileShareTarget, setProfileShareTarget] = useState<{ id: string; name: string } | null>(null);
  const [downloadingVideoIds, setDownloadingVideoIds] = useState<Set<string>>(() => new Set());
  const [shareRecipientQuery, setShareRecipientQuery] = useState('');
  const [shareRecipients, setShareRecipients] = useState<ConnectionPerson[]>([]);
  const [shareRecipientIds, setShareRecipientIds] = useState<Set<string>>(new Set());
  const [shareRecipientsLoading, setShareRecipientsLoading] = useState(false);
  const [messageBusy, setMessageBusy] = useState(false);
  const [allConversationMembers, setConversationMembers] = useState<ConversationMember[]>([]);
  const conversationMembers = useMemo(
    () => allConversationMembers.filter(member => member.conversation_id === activeConversation),
    [allConversationMembers, activeConversation],
  );
  const [conversationUserSettings, setConversationUserSettings] = useState<Record<string, { muted_messages: boolean; muted_calls: boolean; theme: string; cleared_at: string | null; hidden_at: string | null }>>({});
  const [conversationNicknames, setConversationNicknames] = useState<{ setter_user_id: string; target_user_id: string; nickname: string }[]>([]);
  const [chatDetailsOpen, setChatDetailsOpen] = useState(false);
  const [chatMenuOpen, setChatMenuOpen] = useState(false);
  const [messageSelectionMode, setMessageSelectionMode] = useState(false);
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(new Set());
  const [hiddenMessageIds, setHiddenMessageIds] = useState<Set<string>>(new Set());
  const [forwardRecipientIds, setForwardRecipientIds] = useState<Set<string>>(new Set());
  const [forwardSearch, setForwardSearch] = useState('');
  const [forwardPeople, setForwardPeople] = useState<MessageProfile[]>([]);
  const [forwardingBusy, setForwardingBusy] = useState(false);
  const [forwardNote, setForwardNote] = useState('');
  const [forwardContactUserId, setForwardContactUserId] = useState('');
  const [nicknameTargetId, setNicknameTargetId] = useState('');
  const [nicknameDraft, setNicknameDraft] = useState('');
  const [nicknameEditorOpen, setNicknameEditorOpen] = useState(false);
  const [reportTarget, setReportTarget] = useState<{ userId: string; messageId?: string } | null>(null);
  const [messageReactions, setMessageReactions] = useState<MessageReaction[]>([]);
  const [messageReceipts, setMessageReceipts] = useState<MessageReceipt[]>([]);
  const [typingMember, setTypingMember] = useState('');
  const [onlineUserIds, setOnlineUserIds] = useState<Set<string>>(new Set());
  const [replyToMessage, setReplyToMessage] = useState<Message | null>(null);
  const [editingMessageId, setEditingMessageId] = useState('');
  const [editMessageDraft, setEditMessageDraft] = useState('');
  const [voiceRecording, setVoiceRecording] = useState(false);
  const [voicePaused, setVoicePaused] = useState(false);
  const [voiceSeconds, setVoiceSeconds] = useState(0);
  const [voiceBlob, setVoiceBlob] = useState<Blob | null>(null);
  const [voicePreviewUrl, setVoicePreviewUrl] = useState('');
  const [activeVoiceId, setActiveVoiceId] = useState('');
  const [voicePlaybackRate, setVoicePlaybackRate] = useState(1);
  const [attachmentUploading, setAttachmentUploading] = useState(false);
  const [attachmentUploadProgress, setAttachmentUploadProgress] = useState(0);
  const [forwardMessageId, setForwardMessageId] = useState('');
  const [messageMenu, setMessageMenu] = useState<{ id: string; x: number; y: number; touch?: boolean } | null>(null);
  // Message options: long press (touch), right click and the hover button (desktop).
  const messagePressTimer = useRef<number | null>(null);
  const messagePressOrigin = useRef<{ x: number; y: number } | null>(null);
  const messagePressFired = useRef(false);
  const messageMenuArmed = useRef(false);
  const cancelMessagePress = () => {
    if (messagePressTimer.current !== null) window.clearTimeout(messagePressTimer.current);
    messagePressTimer.current = null;
    messagePressOrigin.current = null;
  };
  const openMessageMenu = (id: string, x: number, y: number, touch = false) => {
    messageMenuArmed.current = false;
    setMessageMenu({ id, x, y, touch });
  };
  useEffect(() => cancelMessagePress, [activeConversation]);
  const [chatImage, setChatImage] = useState('');
  useEffect(() => {
    if (!messageMenu && !chatImage) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') { setMessageMenu(null); setChatImage(''); } };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [messageMenu, chatImage]);
  const [messagePrivacy, setMessagePrivacy] = useState<'everyone' | 'followers' | 'following' | 'nobody'>('everyone');
  const [appLanguage, setAppLanguage] = useState('en');
  const [messagePrivacySaving, setMessagePrivacySaving] = useState(false);
  const [settingsSearch, setSettingsSearch] = useState('');
  const [settingsActiveCategory, setSettingsActiveCategory] = useState('settings-privacy');
  const [settingsDetailOpen, setSettingsDetailOpen] = useState(false);
  const [blockedUsers, setBlockedUsers] = useState<MessageProfile[]>([]);
  const searchBlockedUserIds = useMemo(() => new Set(blockedUsers.map(user => user.id)), [blockedUsers]);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const attachmentAbortRef = useRef<AbortController | null>(null);
  const messageSendingRef = useRef(false);
  const cameraFileInputRef = useRef<HTMLInputElement>(null);
  const chatScrollRef = useRef<HTMLDivElement>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const voicePreviewRef = useRef('');
  const messagesRef = useRef<Message[]>([]);
  const messageCursorRef = useRef<PageCursor | null>(null);
  const olderMessagesLoadingRef = useRef(false);
  const voiceChunksRef = useRef<Blob[]>([]);
  const voiceStartedAtRef = useRef(0);
  const voiceElapsedMsRef = useRef(0);
  const typingChannelRef = useRef<RealtimeChannel | null>(null);
  const typingTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const workspaceGenerationRef = useRef(0);
  const workspaceReloadTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const shareSendingRef = useRef(false);
  const postsRef = useRef<Post[]>([]);
  const reelPostsRef = useRef<Post[]>([]);
  const feedCursorRef = useRef<PageCursor | null>(null);
  const reelCursorRef = useRef<{ time: string; id: string } | null>(null);
  const reelPhotoCursorRef = useRef<PageCursor | null>(null);
  const reelFeedGenerationRef = useRef(0);
  const profileCursorRef = useRef<PageCursor | null>(null);
  const profileGenerationRef = useRef(0);
  const profileLoadingRef = useRef(false);
  const profileSentinelRef = useRef<HTMLDivElement>(null);
  const commentCursorRef = useRef<Record<string, PageCursor | null>>({});
  const commentLoadingRef = useRef<Set<string>>(new Set());
  const commentLikeMutationsRef = useRef(new Set<string>());
  const commentsLoadedRef = useRef<Set<string>>(new Set());
  const loadingFeedRef = useRef(false);
  const loadingReelsRef = useRef(false);
  const feedSentinelRef = useRef<HTMLDivElement>(null);
  const homeFollowingCursorRef = useRef<PageCursor | null>(null);
  const loadingHomeFollowingRef = useRef(false);
  const reelSentinelRef = useRef<HTMLDivElement>(null);
  const missingProfileIdsRef = useRef<Set<string>>(new Set());
  const followBusyRef = useRef<Set<string>>(new Set());
  const lastScrolledMessageIdRef = useRef('');
  const topbarRef = useRef<HTMLElement>(null);

  function clearWorkspaceForAccountChange() {
    workspaceGenerationRef.current += 1;
    if (workspaceReloadTimerRef.current) {
      clearTimeout(workspaceReloadTimerRef.current);
      workspaceReloadTimerRef.current = null;
    }
    missingProfileIdsRef.current.clear();
    lastScrolledMessageIdRef.current = '';
    setProfile(null);
    setProfilesById({});
    setProfileStats({});
    setPosts([]);
    setProfileItems([]);
    setProfileHasMore(false);
    setProfilePageError('');
    profileCursorRef.current = null;
    profileGenerationRef.current += 1;
    profileLoadingRef.current = false;
    setComments({});
    setCommentCounts({});
    setCommentsLoaded(new Set());
    setCommentsLoading(new Set());
    setCommentsHaveMore({});
    commentCursorRef.current = {};
    commentLoadingRef.current.clear();
    commentsLoadedRef.current.clear();
    setLikedPosts(new Set());
    setPostReposts([]);
    setListings([]);
    setSavedItems(new Set());
    setListingActions({});
    setFollowing(new Set());
    setFollowBusyIds(new Set());
    setCampaigns([]);
    setConversations([]);
    setActiveConversation('');
    setMessages([]);
    setMessagesReady(false);
    setConversationMembers([]);
    setMessageReactions([]);
    setMessageReceipts([]);
    setTypingMember('');
    setOnlineUserIds(new Set());
    setBlockedUsers([]);
    setMessagePeople([]);
    setSearchPeople([]);
    setSearchPeopleLoading(false);
    setSearchPeopleError('');
    setConnectionProfiles([]);
    setConnectionsKind(null);
    setConversationSearch('');
    setConversationMessageMatchIds(new Set());
    setConversationSearchLoading(false);
    setConversationSearchError('');
    setMessageSearchResults([]);
    setMessageSearchLoading(false);
    setMessageSearchError('');
    setNewMessageOpen(false);
    setNewGroupOpen(false);
    setGroupMembersOpen(false);
    setMessageToShare(null);
    setForwardMessageId('');
    setProfileTargetId('');
    setReelTargetId('');
    setProfilePostId('');
    setReplyToMessage(null);
    setEditingMessageId('');
    setMessageDraft('');
    setMessageSearch('');
    setSearch('');
    setReelPosts([]);
    reelPostsRef.current = [];
    feedCursorRef.current = null;
    reelCursorRef.current = null;
    setHasMoreFeed(true);
    setHasMoreReels(true);
    setRecommendationError('');
    setMobileChatOpen(false);
    setMessagePrivacy('everyone');
    setMessage('');
    setCreateKind(null);
    setStoryReelPost(null);
    setMenuOpen(false);
    setAccountMenuOpen(false);
    setAccountManagerOpen(false);
    discardVoiceRecording();
    setLoading(true);
  }

  useEffect(() => {
    postsRef.current = posts;
  }, [posts]);

  useEffect(() => {
    reelPostsRef.current = reelPosts;
  }, [reelPosts]);

  async function signPostRows(rows: Post[]): Promise<Post[]> {
    if (!db) return rows;
    const grouped = new Map<MediaBucket, Set<string>>();
    const addPath = (mediaUrl: string) => {
      const bucket = storageBucketFromUrl(mediaUrl);
      const path = bucket ? storagePathFromPublicUrl(mediaUrl, bucket) : null;
      if (!bucket || !path) return;
      if (!grouped.has(bucket)) grouped.set(bucket, new Set());
      responsiveImageVariantPaths(path).forEach(variantPath => grouped.get(bucket)!.add(variantPath));
    };
    rows.forEach(row => [row.media_url, ...(row.media_urls ?? []), row.thumbnail_url]
      .filter((value): value is string => Boolean(value)).forEach(addPath));
    if (!grouped.size) return rows;
    const signed = new Map<string, string>();
    await Promise.all([...grouped].map(async ([bucket, paths]) => {
      const rowsByPath = await cachedSignedImageUrls(bucket, paths);
      rowsByPath.forEach((url, path) => signed.set(`${bucket}:${path}`, url));
    }));
    const sign = (value: string | null | undefined) => {
      if (!value) return value ?? null;
      const bucket = storageBucketFromUrl(value);
      const path = bucket ? storagePathFromPublicUrl(value, bucket) : null;
      return bucket && path ? signed.get(`${bucket}:${path}`) ?? null : value;
    };
    return rows.map(row => ({
      ...row,
      media_url: sign(row.media_url),
      media_urls: row.media_urls?.map(sign).filter((url): url is string => Boolean(url)) ?? row.media_urls,
      thumbnail_url: sign(row.thumbnail_url),
    }));
  }

  async function enrichPostRows(rows: Post[]): Promise<Post[]> {
    if (!db) return rows;
    const ownerIds = [...new Set(rows.map(post => post.owner))];
    const [profilesResult, likesResult, mediaResult] = await Promise.all([
      db.from('profiles').select('id,name,username,avatar_url').in('id', ownerIds),
      db.rpc('get_post_like_counts', { p_post_ids: rows.map(post => post.id) }),
      db.from('posts').select('id,media_urls,thumbnail_url,allow_download').in('id', rows.map(post => post.id)),
    ]);
    const enrichmentErrors = [
      profilesResult.error && `profiles: ${describeSupabaseFailure(profilesResult.error)}`,
      likesResult.error && `like counts: ${describeSupabaseFailure(likesResult.error)}`,
      mediaResult.error && `posts media: ${describeSupabaseFailure(mediaResult.error)}`,
    ].filter(Boolean);
    if (enrichmentErrors.length) {
      throw new Error(`Reel enrichment failed: ${enrichmentErrors.join(' | ')}`);
    }
    const badgeResult = ownerIds.length ? await db.from('profiles').select('id,verification_badge,reward_badge').in('id', ownerIds) : { data: [], error: null };
    if (badgeResult.error) throw new Error(`Profile badges: ${describeSupabaseFailure(badgeResult.error)}`);
    const badgeById = new Map(((badgeResult.data ?? []) as { id: string; verification_badge?: Profile['verification_badge']; reward_badge?: Profile['reward_badge'] }[]).map(item => [item.id, item]));
    const mediaById = new Map(((mediaResult.data ?? []) as { id: string; media_urls: string[]; thumbnail_url: string | null; allow_download: boolean }[]).map(item => [item.id, item]));
    const names = new Map(((profilesResult.data ?? []) as { id: string; name: string; username: string; avatar_url: string | null }[])
      .map(item => [item.id, item]));
    const likeCounts = new Map(((likesResult.data ?? []) as { post_id: string; like_count: number | string }[])
      .map(item => [item.post_id, Number(item.like_count)]));
    const enriched = rows.map(post => ({
      ...post,
      media_urls: mediaById.get(post.id)?.media_urls ?? post.media_urls ?? (post.media_url ? [post.media_url] : []),
      thumbnail_url: mediaById.get(post.id)?.thumbnail_url ?? post.thumbnail_url ?? null,
      allow_download: mediaById.get(post.id)?.allow_download ?? post.allow_download,
      owner_name: names.get(post.owner)?.name ?? 'Member',
      owner_username: names.get(post.owner)?.username,
      owner_avatar_url: names.get(post.owner)?.avatar_url ?? null,
      owner_verification_badge: badgeById.get(post.owner)?.verification_badge ?? null,
      owner_reward_badge: badgeById.get(post.owner)?.reward_badge ?? null,
      like_count: likeCounts.get(post.id) ?? 0,
    }));
    return signPostRows(enriched);
  }

  async function fetchRankedReels(
    candidates: Post[],
    context: {
      user_id: string; followed_ids: string[]; exclude_ids: string[]; interests: string[];
      not_interested_ids: string[]; less_like_this_ids: string[]; more_like_this_ids: string[];
      hidden_creator_ids: string[]; muted_hashtags: string[]; creator_affinity: Record<string, number>;
      feed_type?: 'for_you' | 'home' | 'explore' | 'trending';
    },
  ): Promise<string[] | null> {
    const apiUrl = (process.env.NEXT_PUBLIC_RECOMMENDATION_API ?? '').trim();
    if (!apiUrl) return null;
    try {
      const rankingCandidates = candidates.map(post => ({
        id: post.id,
        owner: post.owner,
        content: extractHashtags(post.content).map(tag => `#${tag}`).join(' '),
        created_at: post.created_at,
        view_count: post.view_count,
        like_count: post.like_count,
        comment_count: commentCounts[post.id] ?? 0,
        repost_count: postReposts.filter(item => item.post_id === post.id).length,
      }));
      const rankingContext: Record<string, unknown> = { ...context };
      delete rankingContext.user_id;
      const response = await fetch(`${apiUrl.replace(/\/$/, '')}/rank`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ candidates: rankingCandidates, context: rankingContext }),
      });
      if (!response.ok) return null;
      const payload = await response.json() as { ranked_ids?: unknown };
      if (!Array.isArray(payload.ranked_ids)) return null;
      return payload.ranked_ids.map(String);
    } catch {
      return null;
    }
  }

   const rememberedTokenRef = useRef('');

   async function rememberAccountSession(nextSession: Session) {
    if (!db || rememberedTokenRef.current === nextSession.access_token) return;
    rememberedTokenRef.current = nextSession.access_token;
    try {
      const userId = nextSession.user.id;
      // Sirf save karo, koi refresh request nahi
      localStorage.setItem(`trelqo-account-${userId}`, JSON.stringify(nextSession));

      const accounts = parseDeviceAccounts(localStorage.getItem(deviceAccountsStorageKey));
      let account = accounts.find(item => item.id === userId);
      if (!account) {
        const { data } = await db.from('profiles')
          .select('id,name,username,avatar_url')
          .eq('id', userId)
          .maybeSingle();
        const meta = nextSession.user.user_metadata ?? {};
        account = {
          id: userId,
          name: data?.name ?? String(meta.name ?? meta.full_name ?? 'Member').slice(0, 60),
          username: data?.username ?? '',
          avatar_url: data?.avatar_url ?? null,
        };
      }
      const updatedAccounts = [...accounts.filter(item => item.id !== userId), account];
      storeDeviceAccounts(updatedAccounts);
      setDeviceAccounts(updatedAccounts);
      localStorage.setItem(activeDeviceAccountStorageKey, userId);
      setActiveAccountId(userId);
    } catch (error) {
      rememberedTokenRef.current = '';
      console.warn('Account save failed:', error);
    }
  }
  async function checkSessionMfa(nextSession: Session | null) {
    if (!db || !nextSession) {
      setMfaRequired(false);
      setMfaCheckPending(false);
      return;
    }
    setMfaCheckPending(true);
    setMfaError('');
    const { data, error } = await db.auth.mfa.getAuthenticatorAssuranceLevel(nextSession.access_token);
    if (error) {
      setMfaError(`Two-step verification status could not be checked: ${error.message}`);
      setMfaRequired(true);
      setMfaCheckPending(false);
      return;
    }
    if (data.nextLevel === 'aal2' && data.currentLevel !== 'aal2') {
      const { data: factorData, error: factorError } = await db.auth.mfa.listFactors();
      const factor = factorData?.all.find(item => item.status === 'verified' && item.factor_type === 'totp')
        ?? factorData?.all.find(item => item.status === 'verified' && item.factor_type === 'recovery_code');
      const recoveryFactor = factorData?.all.find(item => item.status === 'verified' && item.factor_type === 'recovery_code');
      if (factorError || !factor) {
        setMfaError(factorError?.message ?? 'No verified second factor is available for this account. Contact Qlipzagram support.');
        setMfaRequired(true);
      } else {
        setMfaFactorId(factor.id);
        setMfaFactorType(factor.factor_type as 'totp' | 'recovery_code');
        setMfaRecoveryFactorId(recoveryFactor?.id ?? '');
        setMfaTotpFactorId(factor.factor_type === 'totp' ? factor.id : '');
        setMfaRequired(true);
      }
    } else {
      setMfaRequired(false);
    }
    setMfaCheckPending(false);
  }

  useEffect(() => {
    let routeTimer: number | undefined;
    const readRoute = () => {
      if (routeTimer !== undefined) window.clearTimeout(routeTimer);
      // Next's patched history/popstate handlers can still be rendering Router
      // when this listener runs. Apply React state after that navigation stack
      // completes to avoid cross-component render updates and route reloads.
      routeTimer = window.setTimeout(() => {
        const params = new URLSearchParams(window.location.search);
        const pathnameRoute = window.location.pathname.replace(/\/+$/, '') || '/';
        const hashRoute = /^#settings-[a-z0-9-]+$/i.test(window.location.hash) ? '/settings' : null;
        const route = params.get('view') ?? (pathnameRoute !== '/' ? pathnameRoute : null) ?? hashRoute;
        const adminRoutes = ['/admin/login', '/admin/dashboard', '/admin/users', '/admin/content', '/admin/reports', '/admin/messages', '/admin/rewards', '/admin/subscriptions', '/admin/notifications', '/admin/analytics', '/admin/roles', '/admin/security', '/admin/settings'];
        const path = route && (navigation.some(item => item.path === route) || route === '/communities' || adminRoutes.includes(route)) ? route : '/';
        setCurrentPath(current => current === path ? current : path);
        if (path === '/search') setSearch(params.get('q') ?? '');
        if (path === '/settings') {
          const requestedSection = window.location.hash.slice(1);
          if (settingsCategories.some(category => category.target === `#${requestedSection}`)) setSettingsActiveCategory(requestedSection);
        }
        setProfileTargetId(path === '/profile' ? params.get('user') ?? '' : '');
        setReelTargetId(path === '/reels' ? params.get('reel') ?? '' : '');
        setReelResumeTime(path === '/reels' ? Math.max(0, Number(params.get('reelTime') ?? 0)) : 0);
        setProfilePostId(path === '/' ? params.get('post') ?? '' : '');
        setSearchResultProductId(path === '/marketplace' ? params.get('product') ?? '' : '');
        setSearchResultServiceId(path === '/services' ? params.get('service') ?? '' : '');
        if (path !== '/profile') setProfileFromReels(false);
      }, 0);
    };
    readRoute();
    window.addEventListener('popstate', readRoute);

    return () => {
      if (routeTimer !== undefined) window.clearTimeout(routeTimer);
      window.removeEventListener('popstate', readRoute);
    };
  }, []);

  useEffect(() => {
    if (!db || !session || currentPath !== '/drafts') return;
    let active = true;
    setPostDraftsLoading(true);
    void db.from('post_drafts').select('*').eq('owner', session.user.id).order('updated_at', { ascending: false })
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setMessage(`Drafts could not be loaded: ${error.message}`);
        else {
          const drafts = (data ?? []) as PostDraft[];
          void Promise.all(drafts.map(async (draft): Promise<PostDraft> => {
            const media = await Promise.all(draft.media.map(async item => {
              const { data: signed } = await db.storage.from(item.bucket).createSignedUrl(item.path, 60 * 60);
              const thumbnailPath = item.thumbnail_url ? storagePathFromPublicUrl(item.thumbnail_url, 'posts') : null;
              const thumbnail = thumbnailPath ? await db.storage.from('posts').createSignedUrl(thumbnailPath, 60 * 60) : null;
              return { ...item, url: signed?.signedUrl ?? item.url, thumbnail_url: thumbnail?.data?.signedUrl ?? item.thumbnail_url };
            }));
            let coverUrl: string | null = draft.cover_url ?? null;
            if (coverUrl) {
              const path = storagePathFromPublicUrl(coverUrl, 'posts');
              if (path) coverUrl = (await db.storage.from('posts').createSignedUrl(path, 60 * 60)).data?.signedUrl ?? coverUrl;
            }
            return { ...draft, media, cover_url: coverUrl };
          })).then(setPostDrafts);
        }
        setPostDraftsLoading(false);
      });
    return () => { active = false; };
  }, [currentPath, session?.user.id]);

  useEffect(() => {
    if (currentPath !== '/settings') return;
    const syncSection = (event?: Event) => {
      const sectionId = window.location.hash.slice(1);
      const known = settingsCategories.some(category => category.target === `#${sectionId}`);
      if (known) setSettingsActiveCategory(sectionId);
      if (known || event) setSettingsDetailOpen(known);
    };
    syncSection();
    window.addEventListener('popstate', syncSection);
    return () => window.removeEventListener('popstate', syncSection);
  }, [currentPath]);

  useEffect(() => {
    try {
      const savedPreference = window.localStorage.getItem('trelqo-sidebar-collapsed');
      setSidebarCollapsed(savedPreference === null ? true : savedPreference === 'true');
    }
    catch { setSidebarCollapsed(true); }
    setSidebarPreferenceLoaded(true);
  }, []);

  useEffect(() => {
    if (!sidebarPreferenceLoaded) return;
    try { window.localStorage.setItem('trelqo-sidebar-collapsed', String(sidebarCollapsed)); }
    catch { /* Sidebar preference remains available for this session. */ }
  }, [sidebarCollapsed, sidebarPreferenceLoaded]);

  async function loadPostComments(postId: string, reset = false) {
    if (!db || commentLoadingRef.current.has(postId)) return;
    if (!reset && commentsLoadedRef.current.has(postId) && !commentsHaveMore[postId]) return;
    commentLoadingRef.current.add(postId);
    setCommentErrors(current => ({ ...current, [postId]: '' }));
    setCommentsLoading(current => new Set(current).add(postId));
    try {
      let query = db.from('post_comments').select('*').eq('post_id', postId)
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(10);
      const cursor = reset ? null : commentCursorRef.current[postId];
      if (cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
      const countQuery = reset
        ? db.from('post_comments').select('id', { count: 'exact', head: true }).eq('post_id', postId)
        : null;
      const [pageResult, countResult] = await Promise.all([query, countQuery]);
      if (pageResult.error) throw pageResult.error;
      if (countResult?.error) throw countResult.error;
      const rows = (pageResult.data ?? []) as Omit<Comment, 'owner_name'>[];
      const ownerIds = [...new Set(rows.flatMap(row => [row.owner, ...(row.mentioned_user_ids ?? [])]))];
      const profileResult = ownerIds.length
        ? await db.from('profiles').select('id,name,username,avatar_url,verification_badge,reward_badge').in('id', ownerIds)
        : { data: [], error: null };
      if (profileResult.error) throw profileResult.error;
      const commentProfiles = new Map(((profileResult.data ?? []) as (MentionProfile & { verification_badge?: Profile['verification_badge']; reward_badge?: Profile['reward_badge'] })[]).map(person => [person.id, person]));
      setProfilesById(current => ({ ...current, ...Object.fromEntries((profileResult.data ?? []).map(person => [person.id, person as Profile])) }));
      const incoming = rows.map(row => ({ ...row, owner_name: commentProfiles.get(row.owner)?.name ?? 'Member', owner_username: commentProfiles.get(row.owner)?.username ?? '', owner_avatar_url: commentProfiles.get(row.owner)?.avatar_url ?? null, owner_verification_badge: commentProfiles.get(row.owner)?.verification_badge ?? null, owner_reward_badge: commentProfiles.get(row.owner)?.reward_badge ?? null }));
      if (rows.length) {
        const likesResult = await db.from('post_comment_likes').select('comment_id,user_id').in('comment_id', rows.map(row => row.id));
        if (!likesResult.error) {
          const summaries: Record<string, CommentLikeSummary> = {};
          for (const row of rows) summaries[row.id] = { count: 0, liked: false };
          for (const like of (likesResult.data ?? []) as { comment_id: string; user_id: string }[]) {
            const summary = summaries[like.comment_id] ?? { count: 0, liked: false };
            summaries[like.comment_id] = { count: summary.count + 1, liked: summary.liked || like.user_id === session?.user.id };
          }
          setCommentLikeSummaries(current => ({ ...current, ...summaries }));
        }
      }
      const ordered = (items: Comment[]) => items.sort((left, right) =>
        left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id));
      setComments(current => ({
        ...current,
        [postId]: ordered(reset ? incoming : [...incoming, ...(current[postId] ?? [])].filter((item, index, all) => all.findIndex(other => other.id === item.id) === index)),
      }));
      commentCursorRef.current[postId] = pageCursor(rows);
      commentsLoadedRef.current.add(postId);
      setCommentsLoaded(new Set(commentsLoadedRef.current));
      setCommentsHaveMore(current => ({ ...current, [postId]: hasNextPage(rows, 10) }));
      if (countResult) setCommentCounts(current => ({ ...current, [postId]: countResult.count ?? 0 }));
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Comments could not be loaded.';
      setCommentErrors(current => ({ ...current, [postId]: detail }));
      setMessage(`Comments could not be loaded: ${detail}`);
    } finally {
      commentLoadingRef.current.delete(postId);
      setCommentsLoading(current => { const next = new Set(current); next.delete(postId); return next; });
    }
  }

  async function loadCommentCounts(postIds: string[]) {
    if (!db || !postIds.length) return;
    const { data, error } = await db.rpc('get_post_comment_counts', { target_posts: postIds });
    if (error) {
      setMessage(`Comment counts could not load: ${describeSupabaseFailure(error)}. Apply migration 059_reels_home_feed_repairs.sql.`);
      return;
    }
    setCommentCounts(current => ({
      ...current,
      ...Object.fromEntries(((data ?? []) as { post_id: string; comment_count: number }[])
        .map(row => [row.post_id, Number(row.comment_count)])),
    }));
  }

  const loadStories = useCallback(async (userId: string) => {
  
if (!db) return;if (!db) return;
    const { data, error } = await db.from('stories').select('id,owner,caption,media_url,media_type,audio_url,shared_post_id,created_at,expires_at')
      .gt('expires_at', new Date().toISOString())
      .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(100);
    if (error) {
      setMessage(`Stories could not be loaded: ${error.message}. Apply migration 011_stories_camera.sql.`);
      return;
    }
    const rows = (data ?? []) as Omit<Story, 'owner_name' | 'owner_avatar_url' | 'shared_reel'>[];
    const ownerIds = [...new Set(rows.map(row => row.owner))];
    const sharedIds = [...new Set(rows.flatMap(row => row.shared_post_id ? [row.shared_post_id] : []))];
    const { data: sharedRows } = sharedIds.length
      ? await db.from('posts').select('id,owner,content,media_url,thumbnail_url,media_type').in('id', sharedIds).eq('media_type', 'video')
      : { data: [] };
    const sharedReels = (sharedRows ?? []) as { id: string; owner: string; content: string; media_url: string | null; thumbnail_url: string | null; media_type: string }[];
    const allOwnerIds = [...new Set([...ownerIds, ...sharedReels.map(row => row.owner)])];
    const { data: profileRows, error: profileError } = allOwnerIds.length
      ? await db.from('profiles').select('id,name,avatar_url').in('id', allOwnerIds)
      : { data: [], error: null };
    if (profileError) { setMessage(`Story profiles could not be loaded: ${profileError.message}`); return; }
    const storyProfiles = new Map(((profileRows ?? []) as { id: string; name: string; avatar_url: string | null }[])
      .map(item => [item.id, item]));
    const sharedById = new Map(sharedReels.map(row => [row.id, row]));
    setStories(rows.map(row => ({
      ...row,
      owner_name: storyProfiles.get(row.owner)?.name ?? profilesById[row.owner]?.name ?? 'Member',
      owner_avatar_url: storyProfiles.get(row.owner)?.avatar_url ?? profilesById[row.owner]?.avatar_url ?? null,
      shared_reel: row.shared_post_id && sharedById.has(row.shared_post_id)
        ? { ...sharedById.get(row.shared_post_id)!, owner_name: storyProfiles.get(sharedById.get(row.shared_post_id)!.owner)?.name ?? 'Member' }
        : null,
    })));
  }, [profilesById]);

  const loadWorkspace = useCallback(async (userId: string) => {
    if (!db) return;
    const requestId = ++workspaceGenerationRef.current;
    setLoading(true);
    const [
      postResult,
      repostResult,
      listingResult,
      legacyServiceResult,
      actionResult,
      savedResult,
      followResult,
      campaignResult,
      conversationMemberResult,
      blockedResult,
    ] = await Promise.all([
      db.rpc('get_home_feed_page', { p_before_created_at: null, p_before_post_id: null, p_page_limit: 20 }),
      db.from('post_reposts').select('post_id,user_id,created_at').eq('user_id', userId),
      db.from('listings').select('id,owner,kind,title,description,category,city,price,details,created_at').order('created_at', { ascending: false }).limit(100),
      db.from('services_catalog').select('id,owner,title,description,price,city,category,created_at').eq('review_status', 'approved').eq('availability_status', 'available').order('created_at', { ascending: false }).limit(50),
      db.from('listing_actions').select('listing_id,action').eq('user_id', userId),
      db.from('saved_items').select('post_id,listing_id').eq('user_id', userId),
      db.from('follows').select('followed').eq('follower', userId),
      db.from('ad_campaigns').select('id,title,content,budget,audience,status,review_status,media_url,media_type,destination_url,call_to_action,placements,starts_at,ends_at,spent,rejection_reason').eq('owner', userId).order('created_at', { ascending: false }),
      db.from('conversation_members').select('conversation_id,user_id,role,status,inbox_category,last_read_at').eq('user_id', userId),
      db.from('blocked_users').select('blocked_user_id').eq('user_id', userId),
    ]);

    // The paginated RPC was added in migration 040. Keep the initial home feed
    // discoverable on projects where that RPC is missing or returns no rows by
    // falling back to the posts table; Postgres RLS still filters private posts.
    const publicPostFallback = postResult.error || !postResult.data?.length
      ? await db.from('posts').select('id,owner,content,media_url,media_urls,thumbnail_url,media_type,created_at,view_count,visibility,allow_download,allow_comments,comment_audience,allow_sharing,allow_repost,hide_like_count,location,alt_text')
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20)
      : null;
    const homeFeedRows = postResult.data?.length
      ? postResult.data
      : publicPostFallback?.data ?? [];

    if (requestId !== workspaceGenerationRef.current) return;
    const postLoadFailure = [
      (!homeFeedRows.length && publicPostFallback?.error) ? publicPostFallback.error : null,
      (!homeFeedRows.length && postResult.error) ? postResult.error : null,
    ].find(Boolean);
    if (postLoadFailure) {
      setMessage(postLoadFailure.message);
      setLoading(false);
      return;
    }
    const feedRows = (homeFeedRows ?? []) as Post[];
    let postRows = Array.from(new Map<string, Post>(
      feedRows.map(post => [post.id, post]),
    ).values()).sort((left, right) => right.created_at.localeCompare(left.created_at)) as Omit<Post, 'owner_name' | 'owner_avatar_url' | 'like_count'>[];
    feedCursorRef.current = pageCursor(homeFeedRows as { id: string; created_at: string }[]);
    setHasMoreFeed(hasNextPage(homeFeedRows, 20));

    const failed = [
      listingResult.error,
      actionResult.error, savedResult.error, followResult.error, campaignResult.error,
      conversationMemberResult.error, blockedResult.error,
    ].find(Boolean);
    if (failed) {
      setMessage(failed.message);
      setLoading(false);
      return;
    }
    if (repostResult.error) {
      setMessage(`Reels can still load, but reposts need the latest platform.sql: ${repostResult.error.message}`);
    }
    const savedPostIds = (savedResult.data ?? []).flatMap(item => item.post_id ? [item.post_id] : []);
    const repostedPostIds = (repostResult.data ?? [])
      .filter(item => item.user_id === userId)
      .map(item => item.post_id);
    const extraPostIds = [...new Set([...savedPostIds, ...repostedPostIds])]
      .filter(postId => !postRows.some(post => post.id === postId));
    if (extraPostIds.length) {
      const extraPostsResult = await db.from('posts').select('id,owner,content,media_url,media_urls,thumbnail_url,media_type,created_at,view_count,visibility,allow_download,allow_comments,comment_audience,allow_sharing,allow_repost,hide_like_count,location,alt_text').in('id', extraPostIds);
      if (requestId !== workspaceGenerationRef.current) return;
      if (extraPostsResult.error) setMessage(extraPostsResult.error.message);
      else {
        postRows = Array.from(new Map(
          [...postRows, ...(extraPostsResult.data ?? [])].map(post => [post.id, post]),
        ).values()).sort((left, right) => right.created_at.localeCompare(left.created_at)) as typeof postRows;
      }
    }

    // Count and identify likes only for posts currently in memory. The previous
    // workspace boot read every like in the database, which grew with platform
    // activity rather than with the visible feed page.
    const [likeResult, likedByUserResult] = postRows.length
      ? await Promise.all([
        db.rpc('get_post_like_counts', { p_post_ids: postRows.map(post => post.id) }),
        db.from('post_likes').select('post_id').eq('user_id', userId).in('post_id', postRows.map(post => post.id)),
      ])
      : [{ data: [], error: null }, { data: [], error: null }];
    if (requestId !== workspaceGenerationRef.current) return;
    const likeLoadError = likeResult.error ?? likedByUserResult.error;
    if (likeLoadError) {
      setMessage(likeLoadError.message);
      setLoading(false);
      return;
    }

    const listingRows = (listingResult.data ?? []) as Omit<Listing, 'owner_name'>[];
    const legacyRows = (legacyServiceResult.data ?? []) as {
      id: string; owner: string; title: string; description: string; price: number; city: string; category: string; created_at: string;
    }[];
    const memberRows = (conversationMemberResult.data ?? []) as ConversationMember[];
    const conversationIds = memberRows.map(member => member.conversation_id);
    const [conversationRowsResult, membersResult, conversationSettingsResult] = conversationIds.length
      ? await Promise.all([
        db.from('conversations').select('id,user_a,user_b,listing_id,is_group,title,created_by,created_at').in('id', conversationIds),
        db.from('conversation_members').select('conversation_id,user_id,role,status,inbox_category,last_read_at').in('conversation_id', conversationIds),
        db.from('conversation_user_settings').select('conversation_id,user_id,muted_messages,muted_calls,theme,cleared_at,hidden_at').eq('user_id', userId).in('conversation_id', conversationIds),
      ])
      : [
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
      ];
    if (requestId !== workspaceGenerationRef.current) return;
    const conversationQueryError = [conversationRowsResult.error, membersResult.error].find(Boolean);
    if (conversationQueryError) {
      setMessage(conversationQueryError.message);
      setLoading(false);
      return;
    }
    const conversationRows = (conversationRowsResult.data ?? []) as {
      id: string; user_a: string; user_b: string; listing_id: string | null; is_group: boolean; title: string; created_by: string | null; created_at: string;
    }[];
    const allMembers = (membersResult.data ?? []) as ConversationMember[];
    setConversationMembers(allMembers);
    if (conversationSettingsResult.error) setMessage(`Some new chat controls need migration 036: ${conversationSettingsResult.error.message}`);
    const userChatSettings = (conversationSettingsResult.data ?? []) as { conversation_id: string; muted_messages: boolean; muted_calls: boolean; theme: string; cleared_at: string | null; hidden_at: string | null }[];
    const settingsByConversation = new Map(userChatSettings.map(item => [item.conversation_id, item]));
    setConversationUserSettings(Object.fromEntries(userChatSettings.map(item => [item.conversation_id, {
      muted_messages: item.muted_messages, muted_calls: item.muted_calls, theme: item.theme,
      cleared_at: item.cleared_at, hidden_at: item.hidden_at,
    }])));
    const otherIds = allMembers.map(member => member.user_id);
    const ids = [...new Set([
      userId,
      ...postRows.map(post => post.owner),
      ...listingRows.map(listing => listing.owner),
      ...legacyRows.map(listing => listing.owner),
      ...otherIds,
      ...((blockedResult.data ?? []) as { blocked_user_id: string }[]).map(item => item.blocked_user_id),
    ])];
    const profileResult = await db.from('profiles')
      .select('id,username,name,headline,bio,skills,location,city,is_private,account_status,role,avatar_url,cover_url,website,instagram_url,linkedin_url,youtube_url,links,message_privacy,app_language,reduced_motion,font_scale,reward_badge')
      .in('id', ids);
    if (requestId !== workspaceGenerationRef.current) return;
    if (profileResult.error) {
      setMessage(profileResult.error.message);
      setLoading(false);
      return;
    }

    const profileRows = (profileResult.data ?? []) as Profile[];
    const badgeResult = profileRows.length
      ? await db.from('profiles').select('id,verification_badge,reward_badge').in('id', profileRows.map(item => item.id))
      : { data: [] };
    const badgesById = new Map(((badgeResult.data ?? []) as { id: string; verification_badge?: Profile['verification_badge']; reward_badge?: Profile['reward_badge'] }[]).map(row => [row.id, row]));
    const profiles = profileRows.map(item => ({ ...item, verification_badge: badgesById.get(item.id)?.verification_badge ?? null, reward_badge: badgesById.get(item.id)?.reward_badge ?? null }));
    const profileMap = new Map(profiles.map(item => [item.id, item]));
    const likeCounts = new Map(((likeResult.data ?? []) as { post_id: string; like_count: number | string }[])
      .map(item => [item.post_id, Number(item.like_count)]));
    if (!repostResult.error) setPostReposts((repostResult.data ?? []) as PostRepost[]);
    const saved = (savedResult.data ?? []) as { post_id: string | null; listing_id: string | null }[];
    const actions = (actionResult.data ?? []) as { listing_id: string; action: string }[];
    const legacyListings: Listing[] = legacyRows.map(item => ({
      ...item,
      id: `legacy-${item.id}`,
      kind: 'service',
      details: {},
      legacy: true,
      owner_name: profileMap.get(item.owner)?.name ?? 'Member',
      owner_avatar_url: profileMap.get(item.owner)?.avatar_url ?? null,
    }));

    const profileObject = Object.fromEntries(profiles.map(item => [item.id, item]));
    setProfilesById(profileObject);
    setProfile(profileMap.get(userId) ?? emptyProfile(userId));
    setMessagePrivacy(profileMap.get(userId)?.message_privacy ?? 'everyone');
    const meProfile = profileMap.get(userId);
    if (meProfile?.account_status && meProfile.account_status !== 'active') {
      setLoading(false);
      await signOut();
      setMessage('Your account is suspended and cannot access Qlipzagram right now.');
      return;
    }
    const hydratedPosts = postRows.map(post => ({
      ...post,
      owner_name: profileMap.get(post.owner)?.name ?? 'Member',
      owner_avatar_url: profileMap.get(post.owner)?.avatar_url ?? null,
      owner_verification_badge: profileMap.get(post.owner)?.verification_badge ?? null,
      owner_reward_badge: profileMap.get(post.owner)?.reward_badge ?? null,
      like_count: likeCounts.get(post.id) ?? 0,
    }));
    setPosts(await signPostRows(hydratedPosts));
    void loadCommentCounts(postRows.map(post => post.id));
    setLikedPosts(new Set(((likedByUserResult.data ?? []) as { post_id: string }[]).map(like => like.post_id)));
    setListings([
      ...listingRows.map(listing => ({
        ...listing,
        owner_name: profileMap.get(listing.owner)?.name ?? 'Member',
        owner_avatar_url: profileMap.get(listing.owner)?.avatar_url ?? null,
        details: (listing.details ?? {}) as Record<string, string>,
      })),
      ...legacyListings,
    ]);
    setSavedItems(new Set(saved.map(item => item.post_id ? `post:${item.post_id}` : `listing:${item.listing_id}`)));
    setListingActions(Object.fromEntries(actions.map(item => [`${item.listing_id}:${item.action}`, item.action])));
    setFollowing(new Set(((followResult.data ?? []) as { followed: string }[]).map(item => item.followed)));
    setBlockedUsers(((blockedResult.data ?? []) as { blocked_user_id: string }[]).flatMap(item => {
      const blocked = profileMap.get(item.blocked_user_id);
      return blocked ? [{ id: blocked.id, username: blocked.username, name: blocked.name, avatar_url: blocked.avatar_url }] : [];
    }));
    setCampaigns((campaignResult.data ?? []) as Campaign[]);
    setConversations(conversationRows.map(conversation => {
      const ownMember = memberRows.find(member => member.conversation_id === conversation.id);
      const otherMembers = allMembers.filter(member => member.conversation_id === conversation.id && member.user_id !== userId && member.status !== 'declined');
      const otherId = otherMembers[0]?.user_id ?? (conversation.user_a === userId ? conversation.user_b : conversation.user_a);
      const settings = settingsByConversation.get(conversation.id);
      return {
        id: conversation.id,
        other_id: otherId,
        other_name: conversation.is_group
          ? conversation.title || otherMembers.map(member => profileMap.get(member.user_id)?.name ?? 'Member').slice(0, 3).join(', ')
          : profileMap.get(otherId)?.name ?? 'Member',
        other_username: conversation.is_group
          ? otherMembers.map(member => profileMap.get(member.user_id)?.username ?? '').join(' ')
          : profileMap.get(otherId)?.username ?? '',
        other_avatar_url: conversation.is_group ? null : profileMap.get(otherId)?.avatar_url ?? null,
        listing_id: conversation.listing_id,
        is_group: conversation.is_group,
        title: conversation.title,
        status: ownMember?.status ?? 'accepted',
        inbox_category: ownMember?.inbox_category ?? 'primary',
        last_message: '',
        last_message_at: conversation.created_at,
        unread_count: 0,
        hidden_at: settings?.hidden_at ?? null,
        conversation_created_at: conversation.created_at,
      };
    }).filter(conversation => conversation.status !== 'declined' && (!conversation.hidden_at || conversation.last_message_at > conversation.hidden_at)).sort((a, b) => b.last_message_at.localeCompare(a.last_message_at)));
    setLoading(false);
  }, []);

  // Inbox previews and unread counts are fetched only after the messaging view
  // opens. The active conversation still loads its own newest 30 messages below.
  const inboxPreviewLoadRef = useRef('');
  useEffect(() => {
    if (!db || !session || (currentPath !== '/messages' && !floatingMessagesOpen) || !conversations.length) return;
    const key = `${session.user.id}:${conversations.map(item => item.id).join(',')}`;
    if (inboxPreviewLoadRef.current === key) return;
    inboxPreviewLoadRef.current = key;
    let active = true;
    void Promise.all(conversations.map(async conversation => {
      const clearedAt = conversationUserSettings[conversation.id]?.cleared_at ?? '1970-01-01T00:00:00.000Z';
      const ownMember = allConversationMembers.find(member => member.conversation_id === conversation.id && member.user_id === session.user.id);
      const [lastResult, unreadResult] = await Promise.all([
        db.from('messages').select('id,conversation_id,sender,content,message_type,created_at')
          .eq('conversation_id', conversation.id).gt('created_at', clearedAt)
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(1).maybeSingle(),
        db.from('messages').select('id', { count: 'exact', head: true })
          .eq('conversation_id', conversation.id).neq('sender', session.user.id)
          .gt('created_at', ownMember?.last_read_at ?? '1970-01-01T00:00:00.000Z').gt('created_at', clearedAt),
      ]);
      if (lastResult.error || unreadResult.error) return null;
      const last = lastResult.data;
      return {
        id: conversation.id,
        last_message: last ? last.message_type === 'text' ? last.content
          : last.message_type === 'voice' ? 'Sent a voice message' : `Sent a ${last.message_type}` : '',
        last_message_at: last?.created_at ?? conversation.last_message_at,
        unread_count: unreadResult.count ?? 0,
        incoming: Boolean(last && last.sender !== session.user.id),
      };
    })).then(async previews => {
      if (!active) return;
      const rows = previews.filter((item): item is NonNullable<typeof item> => Boolean(item));
      setConversations(current => current.map(item => {
        const preview = rows.find(row => row.id === item.id);
        return preview ? { ...item, last_message: preview.last_message, last_message_at: preview.last_message_at, unread_count: preview.unread_count } : item;
      }).sort((a, b) => b.last_message_at.localeCompare(a.last_message_at)));
      await Promise.all(rows.filter(item => item.incoming).map(item => db.rpc('mark_conversation_delivered', { target_conversation: item.id })));
    });
    return () => { active = false; };
  }, [currentPath, floatingMessagesOpen, session?.user.id, conversations, conversationUserSettings, allConversationMembers]);

  useEffect(() => {
    if (!db || !session?.user.id) { setStories([]); return; }
    void loadStories(session.user.id);
  }, [session?.user.id, loadStories]);

  const loadMorePosts = useCallback(async () => {
    if (!db || !session || loadingFeedRef.current || !hasMoreFeed) return;
    const current = postsRef.current;
    if (!current.length) {
      setHasMoreFeed(false);
      return;
    }
    loadingFeedRef.current = true;
    setLoadingMoreFeed(true);
    setFeedPageError('');
    try {
      const cursor = feedCursorRef.current ?? { created_at: current[current.length - 1].created_at, id: current[current.length - 1].id };
      const { data, error } = await db.rpc('get_home_feed_page', {
        p_before_created_at: cursor.created_at,
        p_before_post_id: cursor.id,
        p_page_limit: 20,
      });
      let rows = (data ?? []) as Post[];
      if (error || !rows.length) {
        let fallbackQuery = db.from('posts').select('id,owner,content,media_url,media_urls,thumbnail_url,media_type,created_at,view_count,visibility,allow_download,allow_comments,comment_audience,allow_sharing,allow_repost,hide_like_count,location,alt_text')
          .or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20);
        const fallbackResult = await fallbackQuery;
        if (fallbackResult.error) throw error ?? fallbackResult.error;
        rows = (fallbackResult.data ?? []) as Post[];
      }
      if (!rows.length) {
        setHasMoreFeed(false);
        return;
      }
      const fresh = rows.filter(row => !current.some(item => item.id === row.id));
      if (!fresh.length) {
        setHasMoreFeed(false);
        return;
      }
      const enriched = await enrichPostRows(fresh);
      const { data: ownLikes, error: ownLikesError } = await db.from('post_likes')
        .select('post_id')
        .eq('user_id', session.user.id)
        .in('post_id', fresh.map(post => post.id));
      if (ownLikesError) throw ownLikesError;
      setPosts(previous => {
        const merged = new Map(previous.map(item => [item.id, item] as const));
        enriched.forEach(item => merged.set(item.id, item));
        return Array.from(merged.values()).sort((left, right) => right.created_at.localeCompare(left.created_at));
      });
      void loadCommentCounts(rows.map(post => post.id));
      setLikedPosts(previous => {
        const next = new Set(previous);
        (ownLikes ?? []).forEach(item => next.add(item.post_id));
        return next;
      });
      const oldest = rows[rows.length - 1];
      feedCursorRef.current = { created_at: oldest.created_at, id: oldest.id };
      setHasMoreFeed(rows.length === 20);
    } catch (error) {
      setFeedPageError(error instanceof Error ? error.message : 'Could not load more posts.');
    } finally {
      loadingFeedRef.current = false;
      setLoadingMoreFeed(false);
    }
  }, [db, session?.user.id, hasMoreFeed]);

  const loadMoreHomeFollowing = useCallback(async (reset = false) => {
    if (!db || !session || loadingHomeFollowingRef.current) return;
    if (reset) {
      homeFollowingCursorRef.current = null;
      setHomeFollowingPosts([]);
      setHasMoreHomeFollowing(true);
    }
    const followedIds = [...following];
    if (!followedIds.length) {
      setHomeFollowingPosts([]);
      setHasMoreHomeFollowing(false);
      setHomeFollowingError('');
      setLoadingHomeFollowing(false);
      return;
    }
    loadingHomeFollowingRef.current = true;
    setLoadingHomeFollowing(true);
    setHomeFollowingError('');
    try {
      let query = db.from('posts').select('*').in('owner', followedIds)
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20);
      const cursor = homeFollowingCursorRef.current;
      if (cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
      const { data, error } = await query;
      if (error) throw error;
      const rows = (data ?? []) as Post[];
      if (!rows.length) {
        setHasMoreHomeFollowing(false);
        return;
      }
      const enriched = await enrichPostRows(rows);
      const { data: ownLikes, error: ownLikeError } = await db.from('post_likes').select('post_id').eq('user_id', session.user.id).in('post_id', rows.map(post => post.id));
      if (ownLikeError) throw ownLikeError;
      setHomeFollowingPosts(current => {
        const combined = reset ? enriched : [...current, ...enriched];
        return Array.from(new Map(combined.map(post => [post.id, post] as const)).values())
          .sort((left, right) => right.created_at.localeCompare(left.created_at) || right.id.localeCompare(left.id));
      });
      setLikedPosts(current => {
        const next = new Set(current);
        (ownLikes ?? []).forEach(item => next.add(item.post_id));
        return next;
      });
      void loadCommentCounts(rows.map(post => post.id));
      homeFollowingCursorRef.current = pageCursor(rows);
      setHasMoreHomeFollowing(rows.length === 20);
    } catch (error) {
      setHomeFollowingError(error instanceof Error ? error.message : 'Could not load posts from followed accounts.');
    } finally {
      loadingHomeFollowingRef.current = false;
      setLoadingHomeFollowing(false);
    }
  }, [db, session?.user.id, following]);

  const loadReelFeed = useCallback(async (reset = false) => {
    if (!db || !session || loadingReelsRef.current) return;
    const generation = reset ? ++reelFeedGenerationRef.current : reelFeedGenerationRef.current;
    if (reset) {
      setReelPosts([]);
      reelPostsRef.current = [];
      reelCursorRef.current = null;
      reelPhotoCursorRef.current = null;
      setHasMoreReels(true);
      setRecommendationError('');
    }
    loadingReelsRef.current = true;
    setLoadingMoreReels(true);
    try {
      const followedIds = [...following].filter(id => id !== session.user.id);
      const photoCursor = reelPhotoCursorRef.current;
      let photoQuery = db.from('posts')
        .select('id,owner,content,media_url,media_urls,thumbnail_url,media_type,created_at,view_count,visibility,allow_download,allow_comments,comment_audience,allow_sharing,allow_repost,hide_like_count,location,alt_text')
        .eq('media_type', 'image')
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(10);
      if (reelMode === 'following') {
        photoQuery = followedIds.length ? photoQuery.in('owner', followedIds) : photoQuery.limit(0);
      }
      if (photoCursor) photoQuery = photoQuery.or(`created_at.lt.${photoCursor.created_at},and(created_at.eq.${photoCursor.created_at},id.lt.${photoCursor.id})`);
      const cursor = reelCursorRef.current;
      const [videoResult, photoResult] = await Promise.all([
        db.rpc('get_reel_feed', {
          p_limit: 10,
          p_mode: reelMode === 'forYou' ? 'for_you' : reelMode,
          p_before: cursor?.time ?? null,
          p_before_id: cursor?.id ?? null,
        }),
        photoQuery,
      ]);
      if (generation !== reelFeedGenerationRef.current) return;
      const feedErrors = [
        videoResult.error && `get_reel_feed: ${describeSupabaseFailure(videoResult.error)}`,
        photoResult.error && `posts image query: ${describeSupabaseFailure(photoResult.error)}`,
      ].filter(Boolean);
      if (feedErrors.length) throw new Error(feedErrors.join(' | '));
      const videoRows = (videoResult.data ?? []) as Post[];
      const photoRows = (photoResult.data ?? []) as Post[];
      if (videoRows.length) {
        const oldestVideo = videoRows.reduce((oldest, item) => item.created_at < oldest.created_at || (item.created_at === oldest.created_at && item.id < oldest.id) ? item : oldest);
        reelCursorRef.current = { time: oldestVideo.created_at, id: oldestVideo.id };
      }
      if (photoRows.length) reelPhotoCursorRef.current = pageCursor(photoRows);
      setHasMoreReels(videoRows.length === 10 || photoRows.length === 10);
      const rows = [...videoRows, ...photoRows].sort((left, right) => right.created_at.localeCompare(left.created_at) || right.id.localeCompare(left.id));
      const freshRows = rows.filter(post => !reelPostsRef.current.some(item => item.id === post.id));
      if (!freshRows.length) {
        return;
      }
      
      const enriched = await enrichPostRows(freshRows);
      if (generation !== reelFeedGenerationRef.current) return;
      const merged = mergePageById(reelPostsRef.current, enriched);
      setReelPosts(merged);
      reelPostsRef.current = merged;
    } catch (error) {
      if (generation !== reelFeedGenerationRef.current) return;
      setRecommendationError(describeSupabaseFailure(error));
      setHasMoreReels(false);
    } finally {
      if (generation === reelFeedGenerationRef.current) {
        loadingReelsRef.current = false;
        setLoadingMoreReels(false);
      }
    }
  }, [db, session?.user.id, reelMode, following]);
  const loadMoreReels = useCallback(() => {
    void loadReelFeed(false);
  }, [loadReelFeed]);

  async function applyReelFeedback(post: Post, feedbackType: 'not_interested' | 'less_like_this' | 'more_like_this' | 'hide_creator' | 'mute_hashtag', hashtag?: string) {
    if (!db || !session) return;
    const { error } = await db.rpc('record_recommendation_feedback', {
      p_feedback_type: feedbackType,
      p_post_id: post.id,
      p_hashtag: hashtag ?? null,
    });
    if (error) {
      setMessage(`Could not save recommendation feedback: ${error.message}`);
      return;
    }
    setRecommendationFeedbackVersion(version => version + 1);
    if (feedbackType === 'not_interested' || feedbackType === 'hide_creator') {
      const next = reelPostsRef.current.filter(item => feedbackType === 'not_interested' ? item.id !== post.id : item.owner !== post.owner);
      reelPostsRef.current = next;
      setReelPosts(next);
      setPosts(current => current.filter(item => feedbackType === 'not_interested' ? item.id !== post.id : item.owner !== post.owner));
      setFeedRankedIds(current => current.filter(id => feedbackType === 'not_interested' ? id !== post.id : !postsRef.current.find(item => item.id === id && item.owner === post.owner)));
    }
    setMessage(feedbackType === 'hide_creator' ? 'Creator hidden from future recommendations.' : 'Recommendation preference saved.');
  }

  async function resetReelPreferences() {
    if (!db || !session) return;
    const { error } = await db.rpc('reset_recommendation_preferences');
    if (error) {
      setMessage(`Could not reset recommendations: ${error.message}`);
      return;
    }
    setReelPosts([]);
    reelPostsRef.current = [];
    reelCursorRef.current = null;
    reelPhotoCursorRef.current = null;
    reelFeedGenerationRef.current += 1;
    loadingReelsRef.current = false;
    setHasMoreReels(true);
    setMessage('Recommendation preferences reset.');
    void loadReelFeed(true);
  }

  const changeReelMode = useCallback((mode: 'forYou' | 'following' | 'trending' | 'newest') => {
    if (mode === reelMode) return;
    setReelMode(mode);
    setReelPosts([]);
    reelPostsRef.current = [];
    reelCursorRef.current = null;
    reelPhotoCursorRef.current = null;
    reelFeedGenerationRef.current += 1;
    loadingReelsRef.current = false;
    setHasMoreReels(true);
    setRecommendationError('');
  }, [reelMode]);

  useEffect(() => {
    if (!db || !session || currentPath !== '/reels') return;
    if (reelPostsRef.current.length || loadingReelsRef.current) return;
    void loadReelFeed(true);
  }, [currentPath, session?.user.id, reelMode, loadReelFeed]);

  useEffect(() => {
    if (!session || !['/', '/explore'].includes(currentPath) || posts.length < 2) {
      setFeedRankedIds([]);
      return;
    }
    let active = true;
    const candidates = posts.slice(0, 200);
    void (async () => {
      try {
        if (!db) return;
        const [feedbackResult, interestsResult] = await Promise.all([
          db.from('recommendation_feedback').select('post_id,creator_id,hashtag,feedback_type').eq('user_id', session.user.id),
          db.from('user_interests').select('interest,score').eq('user_id', session.user.id).order('score', { ascending: false }).limit(40),
        ]);
        if (feedbackResult.error || interestsResult.error) return;
        const feedbackRows = (feedbackResult.data ?? []) as { post_id: string | null; creator_id: string | null; hashtag: string | null; feedback_type: string }[];
        const excluded = new Set(feedbackRows.filter(item => item.feedback_type === 'not_interested').flatMap(item => item.post_id ? [item.post_id] : []));
        const hiddenCreators = new Set(feedbackRows.filter(item => item.feedback_type === 'hide_creator').flatMap(item => item.creator_id ? [item.creator_id] : []));
        const mutedTags = new Set(feedbackRows.filter(item => item.feedback_type === 'mute_hashtag').flatMap(item => item.hashtag ? [item.hashtag.toLowerCase()] : []));
        const filteredCandidates = candidates.filter(post => !excluded.has(post.id) && !hiddenCreators.has(post.owner)
          && !extractHashtags(post.content).some(tag => mutedTags.has(tag.toLowerCase())));
        if (!filteredCandidates.length) return;
        const engagedIds = new Set([
          ...likedPosts,
          ...[...savedItems].filter(key => key.startsWith('post:')).map(key => key.slice(5)),
          ...postReposts.filter(item => item.user_id === session.user.id).map(item => item.post_id),
        ]);
        const interests = [...new Set([
          ...((interestsResult.data ?? []) as { interest: string; score: number }[]).filter(item => Number(item.score) > 0).map(item => item.interest),
          ...candidates.filter(post => engagedIds.has(post.id)).flatMap(post => extractHashtags(post.content)),
        ])].slice(0, 40);
        const followedIds = [...following];
        const creatorAffinity: Record<string, number> = {};
        candidates.filter(post => engagedIds.has(post.id)).forEach(post => { creatorAffinity[post.owner] = (creatorAffinity[post.owner] ?? 0) + 1; });
        const maxAffinity = Math.max(1, ...Object.values(creatorAffinity));
        for (const owner of Object.keys(creatorAffinity)) creatorAffinity[owner] /= maxAffinity;
        const ranked = await fetchRankedReels(filteredCandidates, {
          user_id: session.user.id,
          followed_ids: followedIds,
          exclude_ids: [],
          interests,
          not_interested_ids: [...excluded],
          less_like_this_ids: feedbackRows.filter(item => item.feedback_type === 'less_like_this').flatMap(item => item.post_id ? [item.post_id] : []),
          more_like_this_ids: feedbackRows.filter(item => item.feedback_type === 'more_like_this').flatMap(item => item.post_id ? [item.post_id] : []),
          hidden_creator_ids: [...hiddenCreators],
          muted_hashtags: [...mutedTags],
          creator_affinity: creatorAffinity,
          feed_type: currentPath === '/explore' ? 'explore' : 'home',
        });
        if (active) setFeedRankedIds(ranked ?? []);
      } catch {
        if (active) setFeedRankedIds([]);
      }
    })();
    return () => { active = false; };
  }, [currentPath, posts, session?.user.id, following, likedPosts, savedItems, postReposts, recommendationFeedbackVersion]);

  useEffect(() => {
    if (!db || !session || currentPath !== '/reels' || reelMode !== 'forYou') {
      if (reelMode !== 'forYou') setReelJobs([]);
      return;
    }
    let active = true;
    void db.from('jobs').select('*').eq('review_status', 'approved').eq('status', 'open').order('created_at', { ascending: false }).limit(20)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setReelJobs([]);
          return;
        }
        const today = new Date().toISOString().slice(0, 10);
        setReelJobs(((data ?? []) as JobRecord[]).filter(job => !job.application_deadline || job.application_deadline >= today));
      });
    return () => { active = false; };
  }, [currentPath, reelMode, session?.user.id]);

  useEffect(() => {
    const placement = currentPath === '/reels' ? 'reels' : currentPath === '/explore' ? 'explore' : currentPath === '/' ? 'feed' : null;
    if (!db || !session || !placement) {
      setSponsoredAds([]);
      return;
    }
    let active = true;
    void db.rpc('get_deliverable_ads', { p_placement: placement, p_limit: 4 }).then(({ data, error }) => {
      if (!active) return;
      if (error) {
        setSponsoredAds([]);
        return;
      }
      const rows = (data ?? []) as DeliveredAd[];
      const paths = [...new Set(rows.flatMap(ad => {
        const path = storagePathFromPublicUrl(ad.media_url, 'trelqo-media');
        return path ? [path] : [];
      }))];
      void (async () => {
        const { data: signedRows, error: signError } = paths.length
          ? await db.storage.from('trelqo-media').createSignedUrls(paths, 3600)
          : { data: [], error: null };
        const ownerIds = [...new Set(rows.map(ad => ad.owner).filter(Boolean))];
        const { data: advertiserRows } = ownerIds.length
          ? await db.from('profiles').select('id,name,username,avatar_url,verification_badge,reward_badge').in('id', ownerIds)
          : { data: [] };
        if (!active) return;
        const signedByPath = new Map((signedRows ?? []).flatMap(item => item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : []));
        const advertiserById = new Map(((advertiserRows ?? []) as Pick<Profile, 'id' | 'name' | 'username' | 'avatar_url' | 'verification_badge' | 'reward_badge'>[]).map(advertiser => [advertiser.id, advertiser]));
        setSponsoredAds(rows.map(ad => {
          const path = storagePathFromPublicUrl(ad.media_url, 'trelqo-media');
          const advertiser = advertiserById.get(ad.owner);
          return {
            ...ad,
            ...(path && signedByPath.has(path) ? { media_url: signedByPath.get(path)! } : {}),
            owner_name: advertiser?.name || ad.title,
            owner_username: advertiser?.username || '',
            owner_avatar_url: advertiser?.avatar_url ?? null,
            owner_verification_badge: advertiser?.verification_badge ?? null,
            owner_reward_badge: advertiser?.reward_badge ?? null,
          };
        }));
        if (signError) setMessage(`Some ad media could not be loaded: ${signError.message}`);
      })();
    });
    return () => { active = false; };
  }, [currentPath, session?.user.id]);

  useEffect(() => {
    if (!db || !session || currentPath !== '/ads') return;
    let active = true;
    const paths = [...new Set(campaigns.flatMap(campaign => {
      const path = storagePathFromPublicUrl(campaign.media_url, 'trelqo-media');
      return path ? [path] : [];
    }))];
    void (async () => {
      if (!paths.length) return;
      const { data: signedRows } = await db.storage.from('trelqo-media').createSignedUrls(paths, 3600);
      if (!active) return;
      const signedByPath = new Map((signedRows ?? []).flatMap(item => item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : []));
      setCampaigns(current => current.map(campaign => {
        const path = storagePathFromPublicUrl(campaign.media_url, 'trelqo-media');
        return path && signedByPath.has(path) ? { ...campaign, media_url: signedByPath.get(path)! } : campaign;
      }));
    })();
    void Promise.all([db.rpc('get_my_ad_analytics'), db.rpc('get_my_ad_daily_analytics')]).then(([analyticsResult, dailyResult]) => {
      if (!active) return;
      if (analyticsResult.error) setMessage(`Campaign analytics unavailable: ${analyticsResult.error.message}`);
      else setCampaignAnalytics((analyticsResult.data ?? []) as { campaign_id: string; impressions: number; clicks: number; ctr: number; spent: number; remaining_budget: number }[]);
      if (!dailyResult.error) setCampaignDailyAnalytics((dailyResult.data ?? []) as { campaign_id: string; activity_date: string; impressions: number; clicks: number }[]);
    });
    return () => { active = false; };
  }, [currentPath, session?.user.id, campaigns.length]);

  useEffect(() => {
    if (currentPath !== '/' && currentPath !== '/explore') return;
    const followingHome = currentPath === '/' && homeFeedMode === 'following';
    if (followingHome ? loadingHomeFollowingRef.current || !hasMoreHomeFollowing : loadingFeedRef.current || !hasMoreFeed) return;
    const node = feedSentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) {
        if (followingHome) void loadMoreHomeFollowing();
        else void loadMorePosts();
      }
    }, { rootMargin: '500px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [currentPath, homeFeedMode, hasMoreFeed, hasMoreHomeFollowing, loadMorePosts, loadMoreHomeFollowing]);

  const scheduleWorkspaceReload = useCallback((userId: string) => {
    if (currentPath === '/reels') return;
    if (workspaceReloadTimerRef.current) clearTimeout(workspaceReloadTimerRef.current);
    workspaceReloadTimerRef.current = setTimeout(() => {
      workspaceReloadTimerRef.current = null;
      void loadWorkspace(userId);
    }, 350);
  }, [currentPath, loadWorkspace]);

  useEffect(() => {
    if (!db || !session) return;
    const channel = db.channel(`home-posts:${session.user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'posts' }, () => {
        scheduleWorkspaceReload(session.user.id);
      })
      .subscribe();
    return () => { void db.removeChannel(channel); };
  }, [session?.user.id, scheduleWorkspaceReload]);

  useEffect(() => {
    if (!db) {
      setAuthReady(true);
      return;
    }
    let active = true;
    let authBootstrapTimer: number | undefined;
    const finishAuthBootstrap = () => {
      if (authBootstrapTimer !== undefined) {
        window.clearTimeout(authBootstrapTimer);
        authBootstrapTimer = undefined;
      }
      setAuthReady(true);
    };
    authBootstrapTimer = window.setTimeout(() => {
      if (!active) return;
      setMessage('Supabase sign-in is taking too long. Check your connection and refresh the page.');
      finishAuthBootstrap();
    }, 12000);
    const authError = extractAuthErrorFromUrl(window.location.href);
    const currentParams = new URLSearchParams(window.location.search);
    const accountAdded = currentParams.get('account_added') === '1';
    if (authError) {
      setMessage(`Google/email sign-in failed: ${authError}`);
    } else if (accountAdded) {
      setMessage('Account added. Open your account menu to switch accounts.');
    }
    if (authError || accountAdded) {
      const cleaned = new URL(window.location.href);
      cleaned.searchParams.delete('error');
      cleaned.searchParams.delete('error_code');
      cleaned.searchParams.delete('error_description');
      cleaned.searchParams.delete('account_added');
      if (cleaned.hash.includes('error=')) cleaned.hash = '';
      window.history.replaceState({}, '', cleaned);
    }

    const { data: { subscription } } = db.auth.onAuthStateChange((event, nextSession) => {
      const nextUserId = nextSession?.user.id ?? null;
      const identityChanged = authUserIdRef.current !== nextUserId;
      authUserIdRef.current = nextUserId;
      // Supabase refreshes tokens when a background tab becomes active. The
      // client has already persisted that token; updating root React state for
      // this event remounts state-bound media/effects without changing identity.
      if (event === 'TOKEN_REFRESHED' && !identityChanged) {
        if (nextSession) window.setTimeout(() => void rememberAccountSession(nextSession), 0);
        return;
      }
      // App par wapas aane par Supabase SIGNED_IN dobara bhejta hai; same user ho
      // to kuch reset na karein, warna khula hua form/editor khatam ho jata hai.
      if (event === 'SIGNED_IN' && !identityChanged) {
        if (nextSession) window.setTimeout(() => void rememberAccountSession(nextSession), 0);
        return;
      }
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true);
        setPassword('');
        setMessage('Choose a new password for your account.');
      }
      setSession(nextSession);
      if (nextSession && (identityChanged || event !== 'TOKEN_REFRESHED')) {
        setMfaCheckPending(true);
        window.setTimeout(() => void checkSessionMfa(nextSession), 0);
      } else {
        setMfaCheckPending(false);
        setMfaRequired(false);
        setMfaFactorId('');
      }
      finishAuthBootstrap();
      if (nextSession) {
        if (window.location.search.includes('code=')) {
          const cleaned = new URL(window.location.href);
          cleaned.searchParams.delete('code');
          window.history.replaceState({}, '', cleaned);
        }
        if (identityChanged || event !== 'TOKEN_REFRESHED') {
          window.setTimeout(() => void rememberAccountSession(nextSession), 0);
        }
      }
    });
    void db.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setMessage(error.message);
      authUserIdRef.current = data.session?.user.id ?? null;
      setSession(data.session);
      if (data.session) void checkSessionMfa(data.session);
      finishAuthBootstrap();
      if (data.session) void rememberAccountSession(data.session);
    }).catch(error => {
      if (!active) return;
      setMessage(error instanceof Error ? `Could not restore your sign-in: ${error.message}` : 'Could not restore your sign-in. Check your Supabase connection and refresh.');
      finishAuthBootstrap();
    });
    try {
      const savedTheme = localStorage.getItem('trelqo-theme');
      setDarkMode(savedTheme !== 'light');
      setUserCity(readStoredCity());
      setUserCountry(readStoredCountry());
    } catch {
      setMessage('Theme preference could not be read from this browser.');
    }
    try {
      const accounts = parseDeviceAccounts(localStorage.getItem(deviceAccountsStorageKey));
      setDeviceAccounts(accounts);
      setActiveAccountId(localStorage.getItem(activeDeviceAccountStorageKey) ?? '');
    } catch {
      setMessage('Saved device accounts could not be read. Clear this site’s saved account data and sign in again.');
    }

  return () => {
      active = false;
      if (authBootstrapTimer !== undefined) window.clearTimeout(authBootstrapTimer);
      subscription.unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (session?.user.id) {
      void loadWorkspace(session.user.id);
      if (db) {
        void loadTrelqoExtras(session.user.id);
      }
    } else {
      setNotifications([]);
      setFollowRequests([]);
    }
  }, [session?.user.id, loadWorkspace]);

  useEffect(() => {
    let active = true;
    if (!db || !session?.user.id) {
      setIsAdmin(false);
      return () => { active = false; };
    }
    setIsAdmin(false);
    void db.rpc('is_admin').then(({ data, error }) => {
      if (active) setIsAdmin(!error && Boolean(data));
    });
    return () => { active = false; };
  }, [db, session?.user.id]);

  useEffect(() => {
    if (!db || !session || !isAdmin || !['/admin', '/admin/dashboard'].includes(currentPath)) return;
    const verify = async () => {
      const { data, error } = await db.rpc('is_admin');
      if (error || !data) {
        setIsAdmin(false);
        navigate('/admin/login');
        setMessage('Your Super Admin session expired. Sign in again.');
      }
    };
    const timer = window.setInterval(() => void verify(), 25_000);
    void verify();
    return () => window.clearInterval(timer);
  }, [currentPath, isAdmin, session?.user.id]);

  const loadTrelqoExtras = useCallback(async (userId: string) => {
    if (!db) return;
    const [notifRes, reqRes, sentReqRes, savedCatRes] = await Promise.all([
      db.from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(80),
      db.from('follow_requests').select('requester,target,status,created_at').eq('target', userId).eq('status', 'pending'),
      db.from('follow_requests').select('target').eq('requester', userId).eq('status', 'pending'),
      db.from('saved_items').select('product_id,service_id,job_id').eq('user_id', userId),
    ]);
    if (!notifRes.error) {
      const notificationRows = (notifRes.data ?? []) as NotificationRecord[];
      setNotifications(notificationRows);
      const actorIds = [...new Set(notificationRows.flatMap(item => item.actor_id ? [item.actor_id] : []))];
      if (actorIds.length) {
        const actorResult = await db.from('profiles').select('id,name,username,avatar_url').in('id', actorIds);
        if (!actorResult.error) setProfilesById(current => ({ ...current, ...Object.fromEntries((actorResult.data ?? []).map(actor => [actor.id, actor])) }));
      }
    }
    if (!sentReqRes.error) setPendingFollowTargets(new Set(((sentReqRes.data ?? []) as { target: string }[]).map(r => r.target)));
    if (!reqRes.error) {
      const rawReqs = (reqRes.data ?? []) as FollowRequestRecord[];
      const ids = rawReqs.map(r => r.requester);
      const profRes = ids.length ? await db.from('profiles').select('id,name,username,avatar_url').in('id', ids) : { data: [] };
      const pMap = new Map(((profRes.data ?? []) as ConnectionPerson[]).map(p => [p.id, p]));
      setFollowRequests(rawReqs.map(r => ({
        ...r,
        requester_name: pMap.get(r.requester)?.name ?? 'Member',
        requester_username: pMap.get(r.requester)?.username ?? '',
        requester_avatar_url: pMap.get(r.requester)?.avatar_url ?? null,
      })));
    }
    if (!savedCatRes.error) {
      const rows = (savedCatRes.data ?? []) as { product_id?: string | null; service_id?: string | null; job_id?: string | null }[];
      setSavedProductIds(new Set(rows.flatMap(r => (r.product_id ? [r.product_id] : []))));
      setSavedServiceIds(new Set(rows.flatMap(r => (r.service_id ? [r.service_id] : []))));
      setSavedJobIds(new Set(rows.flatMap(r => (r.job_id ? [r.job_id] : []))));
    }
  }, []);

  useEffect(() => {
    if (!db || !session?.user.id) return;
    const channel = db.channel(`trelqo-live-${session.user.id}`)
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'notifications', filter: `user_id=eq.${session.user.id}` }, payload => {
        const incoming = payload.new as NotificationRecord;
        setNotifications(curr => curr.some(item => item.id === incoming.id) ? curr : [incoming, ...curr].slice(0, 80));
        if (incoming.actor_id) {
          void db.from('profiles').select('id,name,username,avatar_url').eq('id', incoming.actor_id).maybeSingle().then(({ data }) => {
            if (data) setProfilesById(current => ({ ...current, [data.id]: data }));
          });
        }
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'follow_requests', filter: `target=eq.${session.user.id}` }, () => {
        void loadTrelqoExtras(session.user.id);
      })
      .subscribe();

  return () => { void db.removeChannel(channel); };
  }, [session?.user.id, loadTrelqoExtras]);

  async function handleDetectCity() {
    setCityDetecting(true);
    try {
      const location = await detectUserLocation();
      setUserCity(location.city);
      setUserCountry(location.country);
      writeStoredLocation(location);
      setMessage(`Location set to ${location.city}, ${location.country} (coordinates are not stored).`);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Location permission denied. Please choose your city manually.');
    } finally {
      setCityDetecting(false);
    }
  }

  function handleCityChange(city: string) {
    setUserCity(city);
    writeStoredLocation({ city, country: userCountry });
  }

  function handleCountryChange(country: string) {
    setUserCountry(country);
    setUserCity('');
    writeStoredLocation({ city: '', country });
  }

  async function toggleCatalogSaved(kind: 'product' | 'service' | 'job', id: string) {
    if (!db || !session) return;
    const column = `${kind}_id`;
    const currentSet = kind === 'product' ? savedProductIds : kind === 'service' ? savedServiceIds : savedJobIds;
    const setter = kind === 'product' ? setSavedProductIds : kind === 'service' ? setSavedServiceIds : setSavedJobIds;
    const exists = currentSet.has(id);
    const { error } = exists
      ? await db.from('saved_items').delete().eq('user_id', session.user.id).eq(column, id)
      : await db.from('saved_items').insert({ user_id: session.user.id, [column]: id });
    if (error) {
      setMessage(error.message);
      return;
    }
    setter(prev => {
      const next = new Set(prev);
      if (exists) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  async function markNotificationRead(id: string) {
    if (!db || !session) return;
    await db.from('notifications').update({ is_read: true }).eq('id', id).eq('user_id', session.user.id);
    setNotifications(curr => curr.map(n => (n.id === id ? { ...n, is_read: true } : n)));
  }

  async function markAllNotificationsRead() {
    if (!db || !session) return;
    await db.from('notifications').update({ is_read: true }).eq('user_id', session.user.id).eq('is_read', false);
    setNotifications(curr => curr.map(n => ({ ...n, is_read: true })));
  }

  async function respondFollowRequest(requesterId: string, accept: boolean) {
    if (!db || !session) return;
    const { error } = await db.rpc('respond_follow_request', { requester_id: requesterId, accept_request: accept });
    if (error) {
      setMessage(error.message);
      return;
    }
    setMessage(accept ? 'Follow request accepted.' : 'Follow request rejected.');
    await loadTrelqoExtras(session.user.id);
  }

  function openNotificationTarget(notif: NotificationRecord) {
    if (notif.target_type === 'profile' && notif.target_id) openProfile(notif.target_id);
    else if (notif.target_type === 'conversation' && notif.target_id) {
      navigate('/messages');
      setActiveConversation(notif.target_id);
      setMobileChatOpen(true);
    } else if (notif.target_type === 'order') navigate('/marketplace');
    else if (notif.target_type === 'booking') navigate('/notifications');
    else if (notif.target_type === 'application') navigate('/jobs');
    else if (notif.target_type === 'admin_review') navigate('/admin');
    else if (notif.target_type === 'business_application') navigate(isAdmin ? '/admin' : '/notifications');
    else if (['listing', 'products', 'jobs'].includes(notif.target_type)) navigate(notif.target_type === 'jobs' ? '/jobs' : '/marketplace');
    else if (notif.target_type === 'post') navigate('/');
  }

  async function showPostLikes(postId: string, offset = 0) {
    if (!db || likesModalLoading) return;
    if (offset === 0) {
      setLikesModalUsers([]);
      setLikesModalPostId(postId);
      setLikesModalOffset(0);
      setLikesModalHasMore(false);
      setLikesModalError('');
    }
    setLikesModalLoading(true);
    setLikesModalError('');
    const pageSize = 50;
    try {
      const { data, error } = await db.from('post_likes').select('user_id').eq('post_id', postId)
        .order('created_at', { ascending: false }).order('user_id', { ascending: true }).range(offset, offset + pageSize - 1);
      if (error) throw error;
      const rows = data ?? [];
      const ids = rows.map(row => row.user_id as string);
      const { data: profiles, error: profileError } = ids.length
        ? await db.from('profiles').select('id,username,name,avatar_url').in('id', ids)
        : { data: [], error: null };
      if (profileError) throw profileError;
      const people = (profiles ?? []) as ConnectionPerson[];
      setLikesModalUsers(current => offset === 0 ? people : [...(current ?? []), ...people.filter(person => !current?.some(existing => existing.id === person.id))]);
      setLikesModalHasMore(rows.length === pageSize);
      setLikesModalOffset(offset + rows.length);
    } catch (error) {
      setLikesModalError(error instanceof Error ? error.message : 'Could not load everyone who liked this post.');
    } finally {
      setLikesModalLoading(false);
    }
  }

  function closePostLikes() {
    setLikesModalUsers(null);
    setLikesModalPostId('');
    setLikesModalError('');
    setLikesModalHasMore(false);
    setLikesModalOffset(0);
  }

  async function reportEntity(
    targetType: 'user' | 'post' | 'reel' | 'comment' | 'product' | 'service' | 'job' | 'message',
    targetId: string,
    reportedUserId: string | null,
  ) {
    if (!db || !session) return;
    setReportRequest({ targetType, targetId, reportedUserId });
    return;
  }

  async function blockUser(targetId: string) {
    if (!db || !session || targetId === session.user.id) return;
    const target = profilesById[targetId];
    const label = target?.name ? `${target.name} (@${target.username})` : 'this member';
    if (!window.confirm(`Block ${label}? Their posts, reels and messages will be hidden, and shared follow relationships will be removed.`)) return;
    const { error } = await db.rpc('block_message_user', { target_user: targetId });
    if (error) {
      setMessage(error.message);
      return;
    }
    setMessage('User blocked. Their content and messages are now hidden.');
    await loadWorkspace(session.user.id);
    await loadTrelqoExtras(session.user.id);
  }

  useEffect(() => {
    const rawQuery = search.trim().replace(/[,%()*"'\\]/g, ' ').replace(/\s+/g, ' ').slice(0, 50).trim();
    const query = normalizeSearchText(rawQuery);
    if (!db || !session || query.length < 2) {
      setSearchPeople([]);
      setSearchPeopleLoading(false);
      setSearchPeopleError('');
      setSearchCatalogResults([]);
      setSearchCatalogLoading(false);
      setSearchCatalogError('');
      return;
    }
    let active = true;
    setSearchPeople([]);
    setSearchPeopleLoading(true);
    setSearchPeopleError('');
    setSearchCatalogResults([]);
    setSearchCatalogLoading(true);
    setSearchCatalogError('');
    const timer = setTimeout(() => {
      const terms = Array.from(new Set([...rawQuery.split(/\s+/), ...query.split(/\s+/)])).filter(Boolean).slice(0, 10);
      const filters = terms.flatMap(term => {
        const safeTerm = escapeIlikePattern(term);
        return [`username.ilike.%${safeTerm}%`, `name.ilike.%${safeTerm}%`];
      }).join(',');
      const safeQuery = escapeIlikePattern(rawQuery);
      const productsQuery = userCity
        ? db.from('products').select('id,name,brand,description,city,country,availability_status,stock_quantity').eq('review_status', 'approved')
          .or(`name.ilike.%${safeQuery}%,brand.ilike.%${safeQuery}%,description.ilike.%${safeQuery}%,category.ilike.%${safeQuery}%`)
          .ilike('city', escapeIlikePattern(userCity)).ilike('country', escapeIlikePattern(userCountry)).limit(50)
        : Promise.resolve({ data: [], error: null });
      const servicesQuery = db.from('services_catalog').select('id,title,description,category,city,country,delivery_method,availability_status').eq('review_status', 'approved')
        .or(`title.ilike.%${safeQuery}%,description.ilike.%${safeQuery}%,category.ilike.%${safeQuery}%`)
        .eq('availability_status', 'available').limit(50);
      void Promise.all([
        db.from('profiles')
        .select('id,username,name,avatar_url')
        .neq('id', session.user.id)
        .or(filters)
        .limit(100), productsQuery, servicesQuery,
      ]).then(([peopleResult, productsResult, servicesResult]) => {
        if (!active) return;
        setSearchPeopleLoading(false);
        setSearchCatalogLoading(false);
        if (peopleResult.error) setSearchPeopleError(peopleResult.error.message);
        else {
          const rankedPeople = ((peopleResult.data ?? []) as ConnectionPerson[])
            .map(person => ({
              person,
              relevance: Math.max(
                searchRelevance(query, person.username),
                searchRelevance(query, person.name),
                searchRelevance(query, `${person.name} ${person.username}`),
              ),
            }))
            .filter(result => result.relevance > 0)
            .sort((left, right) => right.relevance - left.relevance || left.person.name.localeCompare(right.person.name))
            .slice(0, 12)
            .map(result => result.person);
          setSearchPeople(rankedPeople);
        }
        if (productsResult.error || servicesResult.error) {
          setSearchCatalogError(productsResult.error?.message ?? servicesResult.error?.message ?? 'Catalog search failed.');
        } else {
          const productResults = ((productsResult.data ?? []) as {
            id: string; name: string; brand: string; city: string; country: string;
            availability_status: string; stock_quantity: number;
          }[])
            .filter(item => matchesExactCatalogLocation(item, userCity, userCountry)
              && item.availability_status !== 'out_of_stock' && item.availability_status !== 'discontinued'
              && (item.availability_status !== 'in_stock' || item.stock_quantity > 0))
            .map(item => ({ id: item.id, title: item.name, subtitle: `Product${item.brand ? ` · ${item.brand}` : ''} · ${item.city}`, kind: 'product' as const, city: item.city, country: item.country }));
          const serviceResults = ((servicesResult.data ?? []) as {
            id: string; title: string; category: string; city: string; country: string; delivery_method: string;
          }[])
            .filter(item => item.delivery_method === 'remote' || matchesExactCatalogLocation(item, userCity, userCountry))
            .map(item => ({ id: item.id, title: item.title, subtitle: `Service${item.category ? ` · ${item.category}` : ''} · ${item.delivery_method === 'remote' ? 'Remote' : item.city}`, kind: 'service' as const, city: item.city, country: item.country }));
          setSearchCatalogResults([...productResults, ...serviceResults].slice(0, 16));
        }
      }).catch(error => {
          if (!active) return;
          const detail = errorText(error);
          setSearchPeopleError(detail);
          setSearchCatalogError(detail);
          setSearchPeopleLoading(false);
          setSearchCatalogLoading(false);
        });
    }, 220);

  return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [search, session?.user.id, userCity, userCountry]);

  useEffect(() => {
    if (!db || !session || (!newMessageOpen && !newGroupOpen && !groupMembersOpen)) return;
    const query = newMemberQuery.trim().replace(/[,%()]/g, '').slice(0, 50);
    if (query.length < 2) {
      setMessagePeople([]);
      return;
    }
    let active = true;
    const timer = setTimeout(() => {
      const safeQuery = escapeIlikePattern(query);
      void db.from('profiles').select('id,username,name,avatar_url')
        .neq('id', session.user.id)
        .or(`username.ilike.%${safeQuery}%,name.ilike.%${safeQuery}%`)
        .limit(20)
        .then(({ data, error }) => {
          if (!active) return;
          if (error) setMessage(error.message);
          else setMessagePeople((data ?? []) as MessageProfile[]);
        });
    }, 250);

  return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [newMemberQuery, newMessageOpen, newGroupOpen, groupMembersOpen, session?.user.id]);

  useEffect(() => {
    const targetId = profileTargetId || session?.user.id;
    if (!db || !session || !targetId || profilesById[targetId] || missingProfileIdsRef.current.has(targetId)) return;
    let active = true;
    void db.from('profiles')
      .select('id,username,name,headline,bio,skills,location,is_private,avatar_url,cover_url,website,instagram_url,linkedin_url,youtube_url,links,message_privacy,verification_badge,reward_badge')
      .eq('id', targetId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active) return;
        if (error) setMessage(error.message);
        else if (data) setProfilesById(current => ({ ...current, [targetId]: data as Profile }));
        else {
          missingProfileIdsRef.current.add(targetId);
          setMessage('Profile not found.');
        }
      });

  return () => { active = false; };
  }, [profileTargetId, session?.user.id]);

  useEffect(() => {
    const targetId = profileTargetId;
    if (!db || !session || currentPath !== '/profile' || !targetId || targetId === session.user.id || followBusyRef.current.has(targetId)) return;
    let active = true;
    void db.from('follows')
      .select('followed')
      .eq('follower', session.user.id)
      .eq('followed', targetId)
      .maybeSingle()
      .then(({ data, error }) => {
        if (!active || followBusyRef.current.has(targetId)) return;
        if (error) {
          setMessage(error.message);
          return;
        }
        setFollowing(current => {
          const next = new Set(current);
          if (data) next.add(targetId);
          else next.delete(targetId);
          return next;
        });
      });

  return () => { active = false; };
  }, [currentPath, profileTargetId, session?.user.id]);

useEffect(() => {
    const targetId = profileTargetId || session?.user.id;
    if (!db || !session || currentPath !== '/profile' || !targetId) return;
    let active = true;
    void (async () => {
      const { data, error } = await db.rpc('get_profile_counts', { target_user: targetId });
      if (!active) return;
      if (error) {
        setMessage(error.message);
        return;
      }
      const row = (Array.isArray(data) ? data[0] : data) as ProfileStats | undefined;
      if (!row) return;
      setProfileStats(current => ({ ...current, [targetId]: row }));
    })();

    return () => { active = false; };
  }, [currentPath, profileTargetId, session?.user.id]);

  useEffect(() => {
    const targetId = profileTargetId || session?.user.id;
    if (!db || !session || currentPath !== '/profile' || !targetId) return;
    let active = true;
    void db.rpc('record_profile_view', { target_user: targetId }).then(({ data, error }) => {
      if (!active) return;
      if (error) { setMessage(error.message); return; }
      setProfileViewCounts(current => ({ ...current, [targetId]: Number(data ?? 0) }));
    });
    return () => { active = false; };
  }, [currentPath, profileTargetId, session?.user.id]);

  async function loadProfileItems(reset = false) {
    const targetId = profileTargetId || session?.user.id;
    if (!db || !session || !targetId || currentPath !== '/profile') return;
    // Do not issue a posts query for a known private profile unless the current
    // account is an approved follower. RLS correctly rejects that query.
    const targetProfile = profilesById[targetId] ?? (profile?.id === targetId ? profile : null);
    if (targetId !== session.user.id && targetProfile?.is_private && !following.has(targetId) && !isAdmin) {
      profileLoadingRef.current = false;
      setProfileItems([]);
      setProfileHasMore(false);
      setProfilePageError('');
      setProfilePageLoading(false);
      return;
    }
    if (reset) {
      profileGenerationRef.current += 1;
      profileLoadingRef.current = false;
      profileCursorRef.current = null;
      setProfileItems([]);
      setProfileHasMore(true);
      setProfilePageError('');
    }
    if (profileLoadingRef.current) return;
    profileLoadingRef.current = true;
    const generation = profileGenerationRef.current;
    setProfilePageLoading(true);
    setProfilePageError('');
    try {
      const cursor = reset ? null : profileCursorRef.current;
      let rawPosts: Post[] = [];
      let rowCursor: PageCursor | null = null;
      let pageHasMore = false;
      let repostPage: PostRepost[] = [];

      if (profileTab === 'posts' || profileTab === 'reels') {
        let query = db.from('posts').select('*').eq('owner', targetId)
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20);
        query = profileTab === 'reels'
          ? query.eq('media_type', 'video').not('media_url', 'is', null)
          : query.neq('media_type', 'video');
        if (cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
        const { data, error } = await query;
        if (error) throw error;
        rawPosts = (data ?? []) as Post[];
        rowCursor = pageCursor(rawPosts);
        pageHasMore = hasNextPage(rawPosts, 20);
      } else if (profileTab === 'tagged') {
        // posts whose caption mentions this user; post visibility is still enforced by RLS
        const person = await db.from('profiles').select('username').eq('id', targetId).single();
        if (person.error) throw person.error;
        const username = String(person.data.username);
        let query = db.from('posts').select('*').ilike('content', `%@${username.replace(/_/g, '\\_')}%`)
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20);
        if (cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
        const { data, error } = await query;
        if (error) throw error;
        const rows = (data ?? []) as Post[];
        rowCursor = pageCursor(rows);
        pageHasMore = hasNextPage(rows, 20);
        const exact = new RegExp(`@${username}(?![A-Za-z0-9_])`, 'i');
        rawPosts = rows.filter(post => exact.test(post.content));
      } else if (profileTab === 'saved' && targetId === session.user.id) {
        let query = db.from('saved_items').select('post_id,created_at').eq('user_id', targetId).not('post_id', 'is', null)
          .order('created_at', { ascending: false }).order('post_id', { ascending: false }).limit(20);
        if (cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},post_id.lt.${cursor.id})`);
        const { data, error } = await query;
        if (error) throw error;
        const savedRows = (data ?? []) as { post_id: string; created_at: string }[];
        rowCursor = pageCursor(savedRows.map(row => ({ id: row.post_id, created_at: row.created_at })));
        pageHasMore = hasNextPage(savedRows, 20);
        const ids = savedRows.map(row => row.post_id);
        if (ids.length) {
          const result = await db.from('posts').select('*').in('id', ids);
          if (result.error) throw result.error;
          const map = new Map(((result.data ?? []) as Post[]).map(post => [post.id, post]));
          rawPosts = ids.flatMap(id => map.has(id) ? [map.get(id)!] : []);
        }
      } else if (profileTab === 'reposted') {
        let query = db.from('post_reposts').select('post_id,user_id,created_at').eq('user_id', targetId)
          .order('created_at', { ascending: false }).order('post_id', { ascending: false }).limit(20);
        if (cursor) query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},post_id.lt.${cursor.id})`);
        const { data, error } = await query;
        if (error) throw error;
        repostPage = (data ?? []) as PostRepost[];
        rowCursor = pageCursor(repostPage.map(row => ({ id: row.post_id, created_at: row.created_at })));
        pageHasMore = hasNextPage(repostPage, 20);
        const ids = repostPage.map(row => row.post_id);
        if (ids.length) {
          const result = await db.from('posts').select('*').in('id', ids);
          if (result.error) throw result.error;
          const map = new Map(((result.data ?? []) as Post[]).map(post => [post.id, post]));
          rawPosts = ids.flatMap(id => map.has(id) ? [map.get(id)!] : []);
        }
      }
      // accepted collab posts also belong to this profile's grid; kept inside the current page's date window
      if (profileTab === 'posts' || profileTab === 'reels') {
        const { data, error } = await db.from('post_collaborators').select('post:posts!inner(*)')
          .eq('user_id', targetId).eq('status', 'accepted').limit(200);
        if (error) throw error;
        const oldest = pageHasMore ? rowCursor?.created_at : undefined;
        const collabs = ((data ?? []) as unknown as { post: Post }[]).map(row => row.post).filter(post =>
          (profileTab === 'reels') === (post.media_type === 'video')
          && (!cursor || post.created_at < cursor.created_at)
          && (!oldest || post.created_at >= oldest));
        rawPosts = [...rawPosts, ...collabs].sort((a, b) => b.created_at.localeCompare(a.created_at));
      }
      if (generation !== profileGenerationRef.current) return;
      const enriched = await enrichPostRows(rawPosts);
      if (generation !== profileGenerationRef.current) return;
      if (profileTab === 'reposted' && repostPage.length) {
        setPostReposts(current => {
          const preserved = current.filter(item => item.user_id !== targetId);
          const own = new Map(current.filter(item => item.user_id === targetId).map(item => [item.post_id, item]));
          repostPage.forEach(item => own.set(item.post_id, item));
          return [...preserved, ...own.values()];
        });
      }
      profileCursorRef.current = rowCursor;
      setProfileHasMore(pageHasMore);
      setProfileItems(current => reset ? enriched : mergePageById(current, enriched));
      void loadCommentCounts(enriched.map(post => post.id));
    } catch (error) {
      if (generation === profileGenerationRef.current) {
        setProfilePageError(error instanceof Error ? error.message : 'Profile items could not be loaded.');
        setProfileHasMore(false);
      }
    } finally {
      if (generation === profileGenerationRef.current) {
        profileLoadingRef.current = false;
        setProfilePageLoading(false);
      }
    }
  }

  useEffect(() => {
    if (currentPath !== '/profile' || !session) return;
    const targetId = profileTargetId || session.user.id;
    // Wait for the public profile record before querying content. Private
    // accounts are protected by RLS, so querying early would produce a 403.
    if (targetId !== session.user.id && !profilesById[targetId] && profile?.id !== targetId) {
      setProfileItems([]);
      setProfileHasMore(false);
      setProfilePageLoading(true);
      return;
    }
    void loadProfileItems(true);
  }, [currentPath, profileTargetId, session?.user.id, profileTab, profilesById, profile, following, isAdmin]);

  useEffect(() => {
    if (currentPath !== '/profile' || !profileHasMore || profilePageLoading) return;
    const node = profileSentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void loadProfileItems(false);
    }, { rootMargin: '500px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [currentPath, profileHasMore, profilePageLoading, profileTab, profileTargetId, session?.user.id]);

  async function loadOlderMessages() {
    if (!db || !activeConversation || !messageCursorRef.current || olderMessagesLoadingRef.current || !hasOlderMessages) return;
    const cursor = messageCursorRef.current;
    const scroller = chatScrollRef.current;
    const previousHeight = scroller?.scrollHeight ?? 0;
    const previousTop = scroller?.scrollTop ?? 0;
    olderMessagesLoadingRef.current = true;
    setLoadingOlderMessages(true);
    try {
      const { data, error } = await db.from('messages').select('id,conversation_id,sender,content,message_type,attachment_path,attachment_mime,duration_seconds,reply_to,shared_post_id,shared_profile_id,forwarded_from,forwarded_from_name,edited_at,created_at')
        .eq('conversation_id', activeConversation)
        .gt('created_at', conversationUserSettings[activeConversation]?.cleared_at ?? '1970-01-01T00:00:00.000Z')
        .or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`)
        .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(30);
      if (error) throw error;
      const rawRows = (data ?? []) as Message[];
      if (!rawRows.length) {
        setHasOlderMessages(false);
        return;
      }
      const attachmentPaths = [...new Set(rawRows.flatMap(item => item.attachment_path ? [item.attachment_path] : []))];
      const { data: signedRows, error: signedError } = attachmentPaths.length
        ? await db.storage.from('trelqo-dm').createSignedUrls(attachmentPaths, 3600)
        : { data: [], error: null };
      if (signedError) throw signedError;
      const signedByPath = new Map((signedRows ?? []).flatMap(item => item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : []));
      const hydrated = rawRows.map(item => item.attachment_path && signedByPath.has(item.attachment_path)
        ? { ...item, attachment_url: signedByPath.get(item.attachment_path) }
        : item);
      const hiddenResult = rawRows.length
        ? await db.from('message_user_hides').select('message_id').eq('user_id', session?.user.id ?? '').in('message_id', rawRows.map(item => item.id))
        : { data: [], error: null };
      if (hiddenResult.error) throw hiddenResult.error;
      const hiddenIds = new Set(((hiddenResult.data ?? []) as { message_id: string }[]).map(row => row.message_id));
      const older = hydrated.filter(item => !hiddenIds.has(item.id)).reverse();
      setHiddenMessageIds(current => new Set([...current, ...hiddenIds]));
      setMessages(current => mergePageById(older, current).sort((left, right) =>
        left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id)));
      messageCursorRef.current = pageCursor(rawRows);
      setHasOlderMessages(hasNextPage(rawRows, 30));
      requestAnimationFrame(() => {
        if (scroller) scroller.scrollTop = previousTop + scroller.scrollHeight - previousHeight;
      });
    } catch (error) {
      setMessage(error instanceof Error ? `Older messages could not be loaded: ${error.message}` : 'Older messages could not be loaded.');
    } finally {
      olderMessagesLoadingRef.current = false;
      setLoadingOlderMessages(false);
    }
  }

  useEffect(() => {
    if (!db || !session || !activeConversation || (currentPath !== '/messages' && !floatingChatConversationId)) {
      setMessages([]);
      setHasOlderMessages(false);
      messageCursorRef.current = null;
      setMessagesReady(false);
      setMessageDraft('');
      setReplyToMessage(null);
      setConversationMembers([]);
      return;
    }
    let active = true;
    setMessages([]);
    setHasOlderMessages(false);
    messageCursorRef.current = null;
    setMessagesReady(false);
    setMessageDraft('');
    setReplyToMessage(null);
    setEditingMessageId('');
    setTypingMember('');
    const channel = db.channel(`conversation:${activeConversation}`, {
      config: { broadcast: { self: false }, presence: { key: session.user.id }, private: true },
    })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages', filter: `conversation_id=eq.${activeConversation}` }, payload => {
        if (!active) return;
        if (payload.eventType === 'DELETE') {
          const removed = payload.old as { id?: string };
          if (removed.id) setMessages(current => current.filter(item => item.id !== removed.id));
          return;
        }
        const rawMessage = payload.new as Message;
        const clearedAt = conversationUserSettings[activeConversation]?.cleared_at;
        if (clearedAt && rawMessage.created_at <= clearedAt) return;
        if (payload.eventType === 'UPDATE') {
          setMessages(current => current.map(item => item.id === rawMessage.id ? { ...item, ...rawMessage } : item));
          return;
        }
        const incoming = async () => {
          let resolvedMessage = rawMessage;
          if (rawMessage.attachment_path) {
            const { data, error } = await db.storage.from('trelqo-dm').createSignedUrl(rawMessage.attachment_path, 3600);
            if (error) setMessage(error.message);
            else resolvedMessage = { ...rawMessage, attachment_url: data.signedUrl };
          }
          if (!active) return;
          setMessages(current => mergePageById(current, [resolvedMessage]).sort((a, b) =>
            a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id)));
          if (rawMessage.sender !== session.user.id) void db.rpc('mark_conversation_read', { target_conversation: activeConversation });
        };
        void incoming();
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_reactions' }, () => {
        if (!active) return;
        const messageIds = messagesRef.current.map(item => item.id);
        if (!messageIds.length) return;
        void db.from('message_reactions').select('message_id,user_id,reaction').in('message_id', messageIds)
          .then(({ data, error }) => {
            if (!active) return;
            if (error) setMessage(error.message);
            else setMessageReactions((data ?? []) as MessageReaction[]);
          });
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'message_receipts' }, () => {
        if (!active) return;
        const messageIds = messagesRef.current.map(item => item.id);
        if (!messageIds.length) return;
        void db.from('message_receipts').select('message_id,user_id,delivered_at,read_at')
          .in('message_id', messageIds)
          .then(({ data, error }) => {
            if (!active) return;
            if (error) setMessage(error.message);
            else setMessageReceipts((data ?? []) as MessageReceipt[]);
          });
      })
      .on('broadcast', { event: 'typing' }, payload => {
        if (!active || payload.payload?.user_id === session.user.id) return;
        setTypingMember(String(payload.payload?.typing ? payload.payload?.name ?? 'Someone' : ''));
        if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
        if (payload.payload?.typing) typingTimerRef.current = setTimeout(() => setTypingMember(''), 2500);
      })
      .subscribe(status => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setMessage('Real-time chat connection failed. Check your Supabase Realtime configuration.');
      });
    typingChannelRef.current = channel;

    void (async () => {
      const [messagesResult, membersResult] = await Promise.all([
        db.from('messages').select('id,conversation_id,sender,content,message_type,attachment_path,attachment_mime,duration_seconds,reply_to,shared_post_id,shared_profile_id,forwarded_from,forwarded_from_name,edited_at,created_at').eq('conversation_id', activeConversation)
          .gt('created_at', conversationUserSettings[activeConversation]?.cleared_at ?? '1970-01-01T00:00:00.000Z')
          .order('created_at', { ascending: false }).order('id', { ascending: false }).limit(30),
        db.from('conversation_members').select('conversation_id,user_id,role,status,inbox_category,last_read_at')
          .eq('conversation_id', activeConversation),
      ]);
      if (!active) return;
      if (messagesResult.error || membersResult.error) {
        setMessage(messagesResult.error?.message ?? membersResult.error?.message ?? 'Conversation could not be loaded.');
        setMessagesReady(true);
        return;
      }
      setConversationMembers((membersResult.data ?? []) as ConversationMember[]);
      const newestFirst = (messagesResult.data ?? []) as Message[];
      const rows = newestFirst.slice().reverse();
      const hiddenResult = rows.length
        ? await db.from('message_user_hides').select('message_id').eq('user_id', session.user.id).in('message_id', rows.map(item => item.id))
        : { data: [], error: null };
      if (!active) return;
      if (hiddenResult.error) { setMessage(`Hidden messages could not be filtered: ${hiddenResult.error.message}`); setMessagesReady(true); return; }
      setHiddenMessageIds(new Set(((hiddenResult.data ?? []) as { message_id: string }[]).map(row => row.message_id)));
      messageCursorRef.current = pageCursor(newestFirst);
      setHasOlderMessages(hasNextPage(newestFirst, 30));
      setMessages(current => mergePageById(current, rows).sort((left, right) =>
        left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id)));
      setMessagesReady(true);

      const attachmentPaths = [...new Set(rows.flatMap(item => item.attachment_path ? [item.attachment_path] : []))];
      const ids = rows.map(item => item.id);
      void db.rpc('mark_conversation_read', { target_conversation: activeConversation })
        .then(({ error: readError }) => { if (active && readError) setMessage(readError.message); });
      if (ids.length) {
        void Promise.all([
          db.from('message_reactions').select('message_id,user_id,reaction').in('message_id', ids),
          db.from('message_receipts').select('message_id,user_id,delivered_at,read_at').in('message_id', ids),
        ]).then(([reactionsResult, receiptsResult]) => {
          if (!active) return;
        if (reactionsResult.error) setMessage(reactionsResult.error.message);
        else setMessageReactions((reactionsResult.data ?? []) as MessageReaction[]);
        if (receiptsResult.error) setMessage(receiptsResult.error.message);
        else setMessageReceipts((receiptsResult.data ?? []) as MessageReceipt[]);
        });
      } else {
        setMessageReactions([]);
        setMessageReceipts([]);
      }
      if (attachmentPaths.length) {
        void db.storage.from('trelqo-dm').createSignedUrls(attachmentPaths, 3600).then(({ data: signedRows, error: signedError }) => {
          if (!active) return;
          if (signedError) {
            setMessage(signedError.message);
            return;
          }
          const signedByPath = new Map((signedRows ?? []).flatMap(item => item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : []));
          setMessages(current => current.map(item => item.attachment_path && signedByPath.has(item.attachment_path)
            ? { ...item, attachment_url: signedByPath.get(item.attachment_path) }
            : item));
        });
      }
    })();
    const signedUrlRefreshTimer = setInterval(() => {
      if (!active || !db) return;
      const withAttachments = messagesRef.current.filter(item => item.attachment_path);
      if (!withAttachments.length) return;
      void Promise.all(withAttachments.map(async item => {
        const { data: signed } = await db.storage.from('trelqo-dm').createSignedUrl(item.attachment_path!, 3600);
        return signed ? { id: item.id, url: signed.signedUrl } : null;
      })).then(results => {
        if (!active) return;
        const map = new Map(results.flatMap(item => (item ? [[item.id, item.url] as const] : [])));
        if (map.size) {
          setMessages(current => current.map(msg => (map.has(msg.id) ? { ...msg, attachment_url: map.get(msg.id)! } : msg)));
        }
      });
    }, 45 * 60 * 1000);

  return () => {
      active = false;
      clearInterval(signedUrlRefreshTimer);
      if (typingTimerRef.current) clearTimeout(typingTimerRef.current);
      if (typingChannelRef.current === channel) typingChannelRef.current = null;
      void db.removeChannel(channel);
    };
  }, [activeConversation, chatReloadToken, conversationUserSettings[activeConversation]?.cleared_at, currentPath, floatingChatConversationId, session?.user.id]);

  useEffect(() => {
    if (!db || !session) return;
    const missingIds = [...new Set(messages.flatMap(item => item.shared_post_id && !sharedPostDetails[item.shared_post_id] ? [item.shared_post_id] : []))];
    if (!missingIds.length) return;
    let active = true;
    void db.from('posts').select('*').in('id', missingIds).then(async ({ data, error }) => {
      if (!active) return;
      if (error) { setMessage(`Shared Reel preview could not load: ${error.message}`); return; }
      try {
        const enriched = await enrichPostRows((data ?? []) as Post[]);
        if (active) setSharedPostDetails(current => ({ ...current, ...Object.fromEntries(enriched.map(post => [post.id, post])) }));
      } catch (error) {
        if (active) setMessage(error instanceof Error ? `Shared Reel preview could not load: ${error.message}` : 'Shared Reel preview could not load.');
      }
    });
    return () => { active = false; };
  }, [messages, session?.user.id]);

  useEffect(() => {
    if (!db || !session) return;
    const missingIds = [...new Set(messages.flatMap(item => item.shared_profile_id && !profilesById[item.shared_profile_id] ? [item.shared_profile_id] : []))];
    if (!missingIds.length) return;
    let active = true;
    void db.from('profiles').select('id,username,name,avatar_url,is_private,account_status').in('id', missingIds).eq('account_status', 'active').then(({ data, error }) => {
      if (!active) return;
      if (error) { setMessage(`Shared contact cards could not load: ${error.message}`); return; }
      setProfilesById(current => ({ ...current, ...Object.fromEntries(((data ?? []) as Pick<Profile, 'id' | 'username' | 'name' | 'avatar_url' | 'is_private' | 'account_status'>[]).map(person => [person.id, { ...(current[person.id] ?? emptyProfile(person.id)), ...person }])) }));
    });
    return () => { active = false; };
  }, [messages, profilesById, session?.user.id]);

  useEffect(() => {
    if (!db || !activeConversation || currentPath !== '/messages') return;
    let active = true;
    void db.from('conversation_nicknames').select('setter_user_id,target_user_id,nickname').eq('conversation_id', activeConversation)
      .then(({ data, error }) => {
        if (!active) return;
        if (error) { setConversationNicknames([]); if (!error.message.includes('conversation_nicknames')) setMessage(`Chat nicknames could not load: ${error.message}`); }
        else setConversationNicknames((data ?? []) as { setter_user_id: string; target_user_id: string; nickname: string }[]);
      });
    return () => { active = false; };
  }, [activeConversation, currentPath, session?.user.id]);

  useEffect(() => {
    const query = forwardSearch.trim();
    if (!db || !session || !forwardMessageId || query.length < 2) { setForwardPeople([]); return; }
    let active = true;
    const timer = window.setTimeout(async () => {
      const [byName, byUsername] = await Promise.all([
        db.from('profiles').select('id,username,name,avatar_url').ilike('name', `%${query}%`).eq('account_status', 'active').limit(12),
        db.from('profiles').select('id,username,name,avatar_url').ilike('username', `%${query}%`).eq('account_status', 'active').limit(12),
      ]);
      if (!active) return;
      const error = byName.error ?? byUsername.error;
      if (error) { setForwardPeople([]); setMessage(`Recipient search failed: ${error.message}`); return; }
      const unique = new Map<string, MessageProfile>();
      for (const row of [...(byName.data ?? []), ...(byUsername.data ?? [])] as MessageProfile[]) {
        if (row.id !== session.user.id && !searchBlockedUserIds.has(row.id)) unique.set(row.id, row);
      }
      setForwardPeople([...unique.values()].slice(0, 12));
    }, 220);
    return () => { active = false; window.clearTimeout(timer); };
  }, [forwardMessageId, forwardSearch, searchBlockedUserIds, session?.user.id]);

  useEffect(() => {
    if (!chatMenuOpen && !chatDetailsOpen) return;
    const closeOnOutside = (event: PointerEvent) => {
      if (!(event.target as HTMLElement | null)?.closest('.chat-menu-wrap')) setChatMenuOpen(false);
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setChatMenuOpen(false); setChatDetailsOpen(false); }
    };
    document.addEventListener('pointerdown', closeOnOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => { document.removeEventListener('pointerdown', closeOnOutside); document.removeEventListener('keydown', closeOnEscape); };
  }, [chatDetailsOpen, chatMenuOpen]);

  useEffect(() => {
    const query = messageSearch.trim()
      .replace(/[,%()*"'\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 100);
    if (!db || !session || !activeConversation || currentPath !== '/messages' || query.length < 2) {
      setMessageSearchResults([]);
      setMessageSearchLoading(false);
      setMessageSearchError('');
      return;
    }

    let active = true;
    setMessageSearchResults([]);
    setMessageSearchLoading(true);
    setMessageSearchError('');
    const timer = setTimeout(() => {
      void Promise.resolve(db.from('messages')
        .select('*')
        .eq('conversation_id', activeConversation)
        .ilike('content', `%${escapeIlikePattern(query)}%`)
        .order('created_at', { ascending: false })
        .limit(50)
        .then(async ({ data, error }) => {
          if (!active) return;
          if (error) {
            setMessageSearchError(error.message);
            setMessageSearchResults([]);
            setMessageSearchLoading(false);
            return;
          }
          const rows = (data ?? []) as Message[];
          const hydrated = await Promise.all(rows.map(async item => {
            if (!item.attachment_path) return item;
            const { data: signed, error: signedError } = await db.storage.from('trelqo-dm').createSignedUrl(item.attachment_path, 3600);
            if (signedError) {
              setMessageSearchError(signedError.message);
              return item;
            }
            return { ...item, attachment_url: signed.signedUrl };
          }));
          if (!active) return;
          setMessageSearchResults(hydrated.reverse());
          setMessageSearchLoading(false);
        }))
        .catch(error => {
          if (!active) return;
          setMessageSearchError(errorText(error));
          setMessageSearchLoading(false);
        });
    }, 250);


  return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [activeConversation, currentPath, messageSearch, session?.user.id]);

  useEffect(() => {
    const query = conversationSearch.trim()
      .replace(/[,%()*"'\\]/g, ' ')
      .replace(/\s+/g, ' ')
      .slice(0, 100)
      .trim();
    const acceptedConversationIds = conversations
      .filter(conversation => conversation.status === 'accepted')
      .map(conversation => conversation.id);
    if (!db || !session || currentPath !== '/messages' || query.length < 2 || !acceptedConversationIds.length) {
      setConversationMessageMatchIds(new Set());
      setConversationSearchLoading(false);
      setConversationSearchError('');
      return;
    }

    let active = true;
    setConversationMessageMatchIds(new Set());
    setConversationSearchLoading(true);
    setConversationSearchError('');
    const timer = setTimeout(() => {
      void Promise.resolve(db.from('messages')
        .select('conversation_id')
        .in('conversation_id', acceptedConversationIds)
        .ilike('content', `%${escapeIlikePattern(query)}%`)
        .order('created_at', { ascending: false })
        .limit(100)
        .then(({ data, error }) => {
          if (!active) return;
          setConversationSearchLoading(false);
          if (error) {
            setConversationSearchError(error.message);
            return;
          }
          setConversationMessageMatchIds(new Set((data ?? []).map(row => row.conversation_id as string)));
        }))
        .catch(error => {
          if (!active) return;
          setConversationSearchError(errorText(error));
          setConversationSearchLoading(false);
        });
    }, 250);


  return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [conversationSearch, conversations, currentPath, session?.user.id]);

  useEffect(() => {
    if (!db || !session) return;
    let active = true;
    const channel = db.channel(`inbox:${session.user.id}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'conversation_members', filter: `user_id=eq.${session.user.id}` }, () => {
        if (active) scheduleWorkspaceReload(session.user.id);
      })
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'conversations' }, () => {
        if (active) scheduleWorkspaceReload(session.user.id);
      })
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, payload => {
        const row = (payload.eventType === 'DELETE' ? payload.old : payload.new) as { sender?: string };
        if (active && row.sender !== session.user.id) {
          scheduleWorkspaceReload(session.user.id);
        }
      })
      .subscribe((status, error) => {
        if (!active) return;
        if (status === 'SUBSCRIBED') {
          setMessage(current => current === 'Inbox live updates could not connect.' ? '' : current);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('Inbox realtime subscription failed:', error ?? status);
          setMessage('Inbox live updates could not connect.');
        }
      });

  return () => {
      active = false;
      if (workspaceReloadTimerRef.current) clearTimeout(workspaceReloadTimerRef.current);
      void db.removeChannel(channel);
    };
  }, [session?.user.id, scheduleWorkspaceReload]);

  useEffect(() => {
    if (!db || !session) return;
    const channel = db.channel('trelqo-presence', { config: { presence: { key: session.user.id } } })
      .on('presence', { event: 'sync' }, () => {
        const ids = Object.values(channel.presenceState<{ user_id: string }>())
          .flat()
          .map(presence => presence.user_id);
        setOnlineUserIds(new Set(ids));
      })
      .subscribe(async status => {
        if (status === 'SUBSCRIBED') {
          const trackStatus = await channel.track({ user_id: session.user.id, online_at: new Date().toISOString() });
          if (trackStatus !== 'ok') setMessage(`Could not publish online status: ${trackStatus}`);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') {
          console.warn('Presence channel:', status);
                }
      });

  return () => {
      void db.removeChannel(channel);
      setOnlineUserIds(new Set());
    };
  }, [session?.user.id]);

  useEffect(() => {
    if (voiceRecording && !voicePaused) {
      const interval = setInterval(() => setVoiceSeconds(Math.floor((voiceElapsedMsRef.current + Date.now() - voiceStartedAtRef.current) / 1000)), 250);

  return () => clearInterval(interval);
    }
    return undefined;
  }, [voiceRecording, voicePaused]);

  useEffect(() => {
    discardVoiceRecording();
  }, [activeConversation, session?.user.id]);

  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  useEffect(() => {

  return () => {
      const recorder = mediaRecorderRef.current;
      if (recorder) {
        recorder.onstop = null;
        recorder.ondataavailable = null;
        if (recorder.state !== 'inactive') recorder.stop();
      }
      mediaStreamRef.current?.getTracks().forEach(track => track.stop());
      if (voicePreviewRef.current) URL.revokeObjectURL(voicePreviewRef.current);
    };
  }, []);

  useEffect(() => {
    if (!messagesReady) {
      lastScrolledMessageIdRef.current = '';
      return;
    }
    const lastId = messages[messages.length - 1]?.id ?? '';
    if (!lastId || lastId === lastScrolledMessageIdRef.current) return;
    lastScrolledMessageIdRef.current = lastId;
    chatScrollRef.current?.scrollTo({ top: chatScrollRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, messagesReady]);

  useEffect(() => {
    const onPointerDown = (event: MouseEvent) => {
      if (topbarRef.current && !topbarRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
        setAccountMenuOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      setMenuOpen(false);
      setAccountMenuOpen(false);
      setCreateKind(null);
      setNewMessageOpen(false);
      setNewGroupOpen(false);
      setGroupInviteMode(false);
      setForwardMessageId('');
      setMessageToShare(null);
      setProfilePostId('');
      setConnectionsKind(null);
      if (!accountBusy) setAccountManagerOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);

  return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [accountBusy]);

  useEffect(() => {
    document.documentElement.dataset.theme = darkMode ? 'dark' : 'light';
    try {
      localStorage.setItem('trelqo-theme', darkMode ? 'dark' : 'light');
    } catch {
      setMessage('Theme preference could not be saved in this browser.');
    }
  }, [darkMode]);

  useEffect(() => {
    const root = document.documentElement;
    root.style.fontSize = `${Math.min(1.2, Math.max(0.9, Number(profile?.font_scale ?? 1))) * 100}%`;
    root.dataset.reducedMotion = profile?.reduced_motion ? 'true' : 'false';
  }, [profile?.font_scale, profile?.reduced_motion]);

  useEffect(() => {
    if (!messageToShare || !db || !session) {
      setShareRecipients([]);
      setShareRecipientsLoading(false);
      return;
    }
    const followedIds = [...following];
    if (!followedIds.length) {
      setShareRecipients([]);
      setShareRecipientsLoading(false);
      return;
    }
    let active = true;
    setShareRecipientsLoading(true);
    const queryText = shareRecipientQuery.trim().slice(0, 50);
    const timer = setTimeout(() => {
      let query = db.from('profiles').select('id,username,name,avatar_url')
        .in('id', followedIds).order('name').limit(50);
      if (queryText) {
        const safeQuery = escapeIlikePattern(queryText);
        query = query.or(`name.ilike.%${safeQuery}%,username.ilike.%${safeQuery}%`);
      }
      void query.then(({ data, error }) => {
        if (!active) return;
        if (error) {
          setMessage(`Followed accounts could not be loaded: ${error.message}`);
          setShareRecipients([]);
        } else {
          setShareRecipients((data ?? []) as ConnectionPerson[]);
        }
        setShareRecipientsLoading(false);
      });
    }, 180);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [messageToShare, following, session?.user.id, shareRecipientQuery]);

  const currentSection = navigation.find(item => item.path === currentPath)?.label ?? 'Home';
  const defaultCreateKind: CreateKind = currentPath === '/jobs' ? 'job'
    : currentPath === '/services' ? 'service'
      : currentPath === '/marketplace' ? 'product'
        : currentPath === '/communities' ? 'community'
            : currentPath === '/business' ? 'business'
              : currentPath === '/ads' ? 'ad'
                : 'post';
  const normalizedSearch = search.trim().toLowerCase();
  const searchedPosts = useMemo(
    () => {
      let result = posts.filter(post => `${post.content} ${post.owner_name}`.toLowerCase().includes(normalizedSearch));
      if (feedRankedIds.length && (currentPath === '/' || currentPath === '/explore')) {
        const byId = new Map(result.map(post => [post.id, post]));
        const fresh = result.filter(post => post.owner === session?.user.id
          && (!feedRankedIds.includes(post.id) || Date.now() - Date.parse(post.created_at) < 10 * 60 * 1000));
        for (const post of fresh) byId.delete(post.id);
        result = [...fresh, ...feedRankedIds.flatMap(id => byId.has(id) ? [byId.get(id)!] : [])];
      }
      return result;
    },
    [posts, normalizedSearch, feedRankedIds, currentPath],
  );
  const searchedListings = useMemo(
    () => listings.filter(listing =>
      `${listing.title} ${listing.description} ${listing.category} ${listing.city} ${listing.owner_name}`.toLowerCase().includes(normalizedSearch)),
    [listings, normalizedSearch],
  );

  async function submitAuth(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db) return;
    setBusy(true);
    setMessage('');
    const result = signingUp
      ? await db.auth.signUp({
        email,
        password,
        options: { data: { name: name.trim() }, emailRedirectTo: getAppRedirectUrl('/') },
      })
      : await db.auth.signInWithPassword({ email, password });

    if (result.error?.message === 'Email not confirmed') {
      setUnconfirmedEmail(email);
      const { error } = await db.auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: getAppRedirectUrl('/') },
      });
      setMessage(error
        ? `Email not confirmed. ${error.message}`
        : 'Email not confirmed. A new verification link was sent. Check your inbox and spam folder, then log in again.');
    } else if (result.error) {
      setMessage(result.error.message);
    } else if (signingUp && !result.data.session) {
      setUnconfirmedEmail(email);
      setMessage('Account created. Open the confirmation link sent to your email before logging in.');
    } else {
      setMessage('');
      setUnconfirmedEmail('');
    }
    setBusy(false);
  }

  async function verifyLoginMfa(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !mfaFactorId || !mfaCode.trim()) return;
    setMfaBusy(true);
    setMfaError('');
    const result = mfaFactorType === 'recovery_code'
      ? await db.auth.mfa.recoveryCodes.verify({ code: mfaCode.trim() })
      : await db.auth.mfa.challengeAndVerify({ factorId: mfaFactorId, code: mfaCode.trim() });
    if (result.error) {
      setMfaError(result.error.message);
      setMfaBusy(false);
      return;
    }
    setMfaRequired(false);
    setMfaCode('');
    setMfaError('');
    setMfaBusy(false);
  }

  async function resendConfirmation() {
    if (!db || !unconfirmedEmail) return;
    setBusy(true);
    const { error } = await db.auth.resend({
      type: 'signup',
      email: unconfirmedEmail,
      options: { emailRedirectTo: getAppRedirectUrl('/') },
    });
    setMessage(error ? error.message : 'Confirmation email sent. Check your inbox and spam folder.');
    setBusy(false);
  }

  async function requestPasswordReset() {
    if (!db) return;
    if (!email.trim()) {
      setMessage('Enter your email address first.');
      return;
    }
    setBusy(true);
    setMessage('');
    const { error } = await db.auth.resetPasswordForEmail(email.trim(), {
      redirectTo: getAppRedirectUrl('/'),
    });
    setMessage(error ? error.message : 'Password reset link sent. Check your inbox and spam folder.');
    setBusy(false);
  }

  async function signInWithGoogle() {
    if (!db) return;
    setBusy(true);
    setMessage('');
    try {
      const { error } = await db.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: getAppRedirectUrl('/'),
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) {
        setMessage(`Google sign-in failed: ${error.message}. Ensure the Google provider and redirect URL (${getAppRedirectUrl('/')}) are enabled in Supabase Authentication.`);
        setBusy(false);
      }
    } catch (error) {
      setMessage(error instanceof Error ? `Google sign-in failed: ${error.message}` : 'Google sign-in could not start.');
      setBusy(false);
    }
  }

  async function updateRecoveredPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db) return;
    setBusy(true);
    setMessage('');
    const { error } = await db.auth.updateUser({ password });
    if (error) {
      setMessage(error.message);
      setBusy(false);
      return;
    }
    setPasswordRecovery(false);
    setPassword('');
    setMessage('Password updated successfully.');
    setBusy(false);
  }

  function saveDeviceAccount(account: DeviceAccount) {
    const accounts = parseDeviceAccounts(localStorage.getItem(deviceAccountsStorageKey));
    const nextAccounts = [...accounts.filter(item => item.id !== account.id), account];
    storeDeviceAccounts(nextAccounts);
    setDeviceAccounts(nextAccounts);
  }

  function openAccountManager(mode: 'login' | 'create' = 'login') {
    setAccountMode(mode);
    setAccountPassword('');
    setAccountAvatarFile(null);
    setAccountManagerOpen(true);
    setAccountMenuOpen(false);
    setMessage('');
  }

  function closeAccountManager() {
    if (accountBusy) return;
    setAccountManagerOpen(false);
    setAccountPassword('');
    setAccountAvatarFile(null);
  }

  async function addGoogleAccount() {
    if (!url || !key || accountBusy) return;
    const pendingKey = `trelqo-account-pending-${crypto.randomUUID()}`;
    const client = createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storageKey: pendingKey },
    });
    setAccountBusy(true);
    setMessage('Opening Google sign-in…');
    try {
      const { error } = await client.auth.signInWithOAuth({
        provider: 'google',
        options: {
          redirectTo: getAccountConfirmationUrl(pendingKey),
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) {
        setMessage(`Google sign-in failed: ${error.message}. Allow ${window.location.origin}/account-confirmation/** in Supabase Authentication URL Configuration.`);
        setAccountBusy(false);
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Google sign-in could not start.');
      setAccountBusy(false);
    }
  }

  async function switchAccount(userId: string, allowBusy = false, returnPath?: string) {
    if (!db || !session || accountBusy && !allowBusy) return false;
    if (userId === session.user.id) {
      setAccountManagerOpen(false);
      setMessage('This account is already active.');
      return true;
    }
    setAccountBusy(true);
    setMessage('Switching account…');
    try {
      const live = await db.auth.getSession();
      if (live.error) throw live.error;
      const current = live.data.session ?? session;
      const currentClient = getAccountAuthClient(current.user.id);
      const currentStored = await currentClient.auth.getSession();
      if (currentStored.error) throw currentStored.error;
      if (currentStored.data.session?.access_token !== current.access_token) {
        const { error } = await currentClient.auth.setSession({
          access_token: current.access_token,
          refresh_token: current.refresh_token,
        });
        if (error) throw error;
      }

      const targetClient = getAccountAuthClient(userId);
      const storedTarget = await targetClient.auth.getSession();
      if (storedTarget.error) throw storedTarget.error;
      if (!storedTarget.data.session) throw new Error('This account session is no longer available. Log in again to add it.');
      const targetSession = storedTarget.data.session;
      if (!targetSession || targetSession.user.id !== userId) {
        throw new Error('The saved session does not match this account. Log in again to add it.');
      }

      clearWorkspaceForAccountChange();
      const { data: activated, error } = await db.auth.setSession({
        access_token: targetSession.access_token,
        refresh_token: targetSession.refresh_token,
      });
      if (error) throw error;
      if (activated.session?.user.id !== userId) throw new Error('The selected account could not be activated. Please sign in to it again.');
      localStorage.setItem(activeDeviceAccountStorageKey, userId);
      setActiveAccountId(userId);
      setAccountManagerOpen(false);
      setAccountPassword('');
      navigate(returnPath ?? '/');
      const account = deviceAccounts.find(item => item.id === userId);
      setMessage(`Switched to ${account?.username ? `@${account.username}` : account?.name ?? 'account'}.`);
      return true;
    } catch (error) {
      const currentSession = await db.auth.getSession();
      if (currentSession.data.session?.user.id === session.user.id) void loadWorkspace(session.user.id);
      else setLoading(false);
      setMessage(error instanceof Error ? `Could not switch accounts: ${error.message}` : 'Could not switch accounts.');
      return false;
    } finally {
      setAccountBusy(false);
    }
  }

  async function submitDeviceAccount(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!url || !key || !db || accountBusy) return;
    const normalizedEmail = accountEmail.trim().toLowerCase();
    const normalizedUsername = accountUsername.trim().toLowerCase();
    const displayName = accountName.trim();
    const bio = accountBio.trim();
    if (accountMode === 'create') {
      if (!/^[a-z0-9_]{3,30}$/.test(normalizedUsername)) {
        setMessage('Username must be 3–30 characters and use only letters, numbers, and underscores.');
        return;
      }
      if (!displayName || displayName.length > 60) {
        setMessage('Enter a name between 1 and 60 characters.');
        return;
      }
      if (bio.length > 1000) {
        setMessage('Bio must be 1000 characters or fewer.');
        return;
      }
      if (accountAvatarFile) {
        if (!['image/jpeg', 'image/png', 'image/webp'].includes(accountAvatarFile.type) || accountAvatarFile.size > MAX_PROFILE_IMAGE_BYTES) {
          setMessage('Profile photo must be JPG, PNG or WebP and 10 MB or smaller.');
          return;
        }
      }
    }
    setAccountBusy(true);
    setMessage(accountMode === 'create' ? 'Creating your account…' : 'Signing in to account…');
    const pendingKey = `trelqo-account-pending-${crypto.randomUUID()}`;
    let retainPendingStorage = false;
    const pendingClient = createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: false, detectSessionInUrl: false, storageKey: pendingKey },
    });
    try {
      if (accountMode === 'login') {
        const { data, error } = await pendingClient.auth.signInWithPassword({
          email: normalizedEmail,
          password: accountPassword,
        });
        if (error) throw error;
        if (!data.session) throw new Error('Email confirmation is required before this account can be added.');
        const userId = data.session.user.id;
        const client = getAccountAuthClient(userId);
        const { error: saveError } = await client.auth.setSession({
          access_token: data.session.access_token,
          refresh_token: data.session.refresh_token,
        });
        if (saveError) throw saveError;
        const { data: profileData, error: profileError } = await client.from('profiles')
          .select('id,name,username,avatar_url')
          .eq('id', userId)
          .maybeSingle();
        if (profileError) throw profileError;
        const account = {
          id: userId,
          name: profileData?.name ?? 'Member',
          username: profileData?.username ?? '',
          avatar_url: profileData?.avatar_url ?? null,
        };
        saveDeviceAccount(account);
        await switchAccount(userId, true);
        return;
      }

      const { data: usernameMatch, error: usernameError } = await db.from('profiles')
        .select('id')
        .ilike('username', escapeIlikePattern(normalizedUsername))
        .maybeSingle();
      if (usernameError) throw usernameError;
      if (usernameMatch) throw new Error('That username is already taken.');

      const { data, error } = await pendingClient.auth.signUp({
        email: normalizedEmail,
        password: accountPassword,
        options: {
          data: { name: displayName, username: normalizedUsername, bio },
          emailRedirectTo: getAccountConfirmationUrl(pendingKey),
        },
      });
      if (error) throw error;
      if (data.user?.identities?.length === 0) {
        throw new Error('This email already has an account. Choose “Log in to existing” instead.');
      }
      if (!data.session) {
        retainPendingStorage = true;
        setMessage(`Account created. Verify the email from the link; it will add the account without logging out of your current account.${accountAvatarFile ? ' The selected photo must be uploaded after verification from Settings.' : ''}`);
        setAccountAvatarFile(null);
        return;
      }

      const userId = data.session.user.id;
      const client = getAccountAuthClient(userId);
      const { error: saveError } = await client.auth.setSession({
        access_token: data.session.access_token,
        refresh_token: data.session.refresh_token,
      });
      if (saveError) throw saveError;
      let avatarUrl: string | null = null;
      let profileWarning = '';
      if (accountAvatarFile) {
        const optimizedAvatar = await optimizePhotoForUpload(accountAvatarFile, 256, true);
        const fileName = sanitizeFileName(optimizedAvatar.name);
        const path = `${userId}/profile/avatar-${crypto.randomUUID()}-${fileName}`;
        try {
          const uploadedAvatar = await uploadResponsiveImage(client, 'avatars', path, optimizedAvatar, data.session.access_token, undefined, AVATAR_VARIANT_WIDTHS);
          avatarUrl = client.storage.from('avatars').getPublicUrl(uploadedAvatar.primaryPath).data.publicUrl;
        } catch (uploadError) {
          profileWarning = ` Account created, but profile photo upload failed: ${uploadError instanceof Error ? uploadError.message : 'Please try again from Settings.'}`;
        }
      }
      const { error: profileError } = await client.from('profiles').update({
        username: normalizedUsername,
        name: displayName,
        bio,
        ...(avatarUrl ? { avatar_url: avatarUrl } : {}),
      }).eq('id', userId);
      let account = { id: userId, name: displayName, username: normalizedUsername, avatar_url: avatarUrl };
      if (profileError) {
        profileWarning += ` Account created, but profile setup needs attention: ${profileError.message}`;
        const { data: existingProfile, error: readError } = await client.from('profiles')
          .select('id,name,username,avatar_url')
          .eq('id', userId)
          .maybeSingle();
        if (readError) profileWarning += ` Could not reload the saved profile: ${readError.message}`;
        else if (existingProfile) account = {
          id: userId,
          name: existingProfile.name ?? 'Member',
          username: existingProfile.username ?? '',
          avatar_url: existingProfile.avatar_url ?? null,
        };
      }
      saveDeviceAccount(account);
      setAccountPassword('');
      setAccountBio('');
      setAccountAvatarFile(null);
      const switched = await switchAccount(userId, true);
      if (profileWarning && switched) setMessage(profileWarning);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Could not add this account.');
    } finally {
      setAccountPassword('');
      if (!retainPendingStorage) {
        // signOut mat karein: ye saved account ka session bhi khatam kar deta hai
        Object.keys(localStorage)
          .filter(item => item.startsWith(pendingKey))
          .forEach(item => localStorage.removeItem(item));
      }
      setAccountBusy(false);
    }
  }

  async function removeDeviceAccount(userId: string, logOutAll = false) {
    if (!db || accountBusy) return;
    const label = deviceAccounts.find(item => item.id === userId)?.username;
    const confirmed = window.confirm(
      logOutAll
        ? 'Log out all accounts saved on this device? You will need to sign in again to use them.'
        : userId === session?.user.id
          ? `Log out of ${label ? `@${label}` : 'this account'} on this device? This does not delete the account.`
          : `Remove ${label ? `@${label}` : 'this account'} from this device? This does not delete the account.`,
    );
    if (!confirmed) return;
    setAccountBusy(true);
    setMessage(logOutAll ? 'Logging out of all accounts…' : 'Removing account…');
    try {
      if (logOutAll) {
        if (session?.user.id) {
          try { await removeCurrentPushSubscription(db, session.user.id); }
          catch (error) { console.warn('Push subscription cleanup failed during logout:', error); }
        }
        const results = await Promise.all([
          db.auth.signOut({ scope: 'local' }),
          ...deviceAccounts.map(account => getAccountAuthClient(account.id).auth.signOut({ scope: 'local' })),
        ]);
        const errors = results.flatMap(result => result.error ? [result.error.message] : []);
        if (errors.length) throw new Error(errors.join('; '));
        localStorage.removeItem(deviceAccountsStorageKey);
        localStorage.removeItem(activeDeviceAccountStorageKey);
        setDeviceAccounts([]);
        setActiveAccountId('');
        clearWorkspaceForAccountChange();
        setAccountManagerOpen(false);
        setMessage('Logged out of all accounts.');
        return;
      }

      const remaining = deviceAccounts.filter(account => account.id !== userId);
      if (userId === session?.user.id) {
        try { await removeCurrentPushSubscription(db, session.user.id); }
        catch (error) { console.warn('Push subscription cleanup failed during logout:', error); }
      }
      if (userId === session?.user.id && remaining.length) {
        const switched = await switchAccount(remaining[0].id, true);
        if (!switched) return;
      } else if (userId === session?.user.id) {
        clearWorkspaceForAccountChange();
        const { error } = await db.auth.signOut({ scope: 'local' });
        if (error) throw error;
      }
      const { error } = await getAccountAuthClient(userId).auth.signOut({ scope: 'local' });
      if (error) throw error;
      storeDeviceAccounts(remaining);
      setDeviceAccounts(remaining);
      if (userId === activeAccountId) {
        const nextActiveId = remaining[0]?.id ?? '';
        if (nextActiveId) localStorage.setItem(activeDeviceAccountStorageKey, nextActiveId);
        else localStorage.removeItem(activeDeviceAccountStorageKey);
        setActiveAccountId(nextActiveId);
      }
      setMessage('Account removed from this device. The Qlipzagram account itself was not deleted.');
    } catch (error) {
      setMessage(error instanceof Error ? `Account logout/removal failed: ${error.message}` : 'Account logout/removal failed.');
    } finally {
      setAccountBusy(false);
    }
  }

  async function signOut() {
    if (!db || !session) return;
    await removeDeviceAccount(session.user.id);
  }

  async function savePostDraft(
    formData: FormData,
    existingId: string | null,
    savedMedia: DraftMedia[],
    selectedFiles: File[],
    selectedCover: File | null,
    savedCoverUrl: string | null,
  ): Promise<PostDraft> {
    if (!db || !session) throw new Error('Sign in to save a post draft.');
    const draftId = existingId ?? crypto.randomUUID();
    const media = [...savedMedia];
    const uploaded: { bucket: 'posts' | 'videos'; path: string }[] = [];
    let coverUrl = savedCoverUrl;
    const files = selectedFiles.filter(file => file.size > 0);
    if (media.length + files.length > 10) throw new Error('A post draft can contain up to 10 images, or one video.');
    if (files.some(file => !(ALLOWED_POST_MEDIA_TYPES as readonly string[]).includes(file.type))) throw new Error('Choose JPG, PNG, WebP, GIF, MP4 or WebM files.');
    const hasVideo = media.some(item => item.media_type === 'video') || files.some(file => file.type.startsWith('video/'));
    if (hasVideo && media.length + files.length > 1) throw new Error('A video post can contain one video only.');
    try {
      const { data: authData } = await db.auth.getSession();
      const accessToken = authData.session?.access_token ?? session.access_token;
      for (const originalFile of files) {
        const file = originalFile.type.startsWith('image/') ? await optimizePhotoForUpload(originalFile)
          : await compressVideo(originalFile, percent => setMessage(`Compressing video… ${percent}%`));
        const mediaType = file.type.startsWith('video/') ? 'video' : 'image';
        const bucket: 'posts' | 'videos' = mediaType === 'video' ? 'videos' : 'posts';
        const path = `${session.user.id}/drafts/${draftId}/${crypto.randomUUID()}-${sanitizeFileName(file.name)}`;
        await uploadStorageObject(db, bucket, path, file, accessToken);
        uploaded.push({ bucket, path });
        let thumbnailUrl: string | null = null;
        if (mediaType === 'video') {
          const thumbnail = await createVideoThumbnail(file);
          if (thumbnail) {
            const thumbnailPath = `${session.user.id}/drafts/${draftId}/${crypto.randomUUID()}-${sanitizeFileName(thumbnail.name)}`;
            await uploadStorageObject(db, 'posts', thumbnailPath, thumbnail, accessToken);
            uploaded.push({ bucket: 'posts', path: thumbnailPath });
            thumbnailUrl = db.storage.from('posts').getPublicUrl(thumbnailPath).data.publicUrl;
          }
        }
        media.push({ bucket, path, url: db.storage.from(bucket).getPublicUrl(path).data.publicUrl, media_type: mediaType, name: file.name, thumbnail_url: thumbnailUrl });
      }
      if (selectedCover?.size) {
        if (!(ALLOWED_POST_MEDIA_TYPES as readonly string[]).includes(selectedCover.type) || !selectedCover.type.startsWith('image/')) throw new Error('Choose a supported image file for the cover.');
        const cover = await optimizePhotoForUpload(selectedCover);
        const path = `${session.user.id}/drafts/${draftId}/${crypto.randomUUID()}-${sanitizeFileName(cover.name)}`;
        await uploadStorageObject(db, 'posts', path, cover, accessToken);
        uploaded.push({ bucket: 'posts', path });
        coverUrl = db.storage.from('posts').getPublicUrl(path).data.publicUrl;
      }
      const get = (name: string) => String(formData.get(name) ?? '').trim();
      const draftValues = {
        id: draftId,
        owner: session.user.id,
        content: get('content').slice(0, 3000),
        visibility: (['public', 'private', 'only_me'].includes(get('visibility')) ? get('visibility') : 'public') as PostDraft['visibility'],
        allow_comments: formData.get('comment_audience') !== 'off',
        comment_audience: formData.get('comment_audience') === 'followers' ? 'followers' : 'everyone',
        allow_sharing: formData.get('allow_sharing') === 'on',
        allow_repost: formData.get('allow_repost') === 'on',
        allow_download: formData.get('allow_download') === 'on',
        hide_like_count: formData.get('hide_like_count') === 'on',
        location: get('location').slice(0, 160),
        alt_text: get('alt_text').slice(0, 500),
        media,
        cover_url: coverUrl,
        updated_at: new Date().toISOString(),
      };
      const { data, error } = await db.from('post_drafts').upsert(draftValues, { onConflict: 'id' }).select('*').single();
      if (error) throw error;
      const stored = data as PostDraft;
      const savedMediaSigned = await Promise.all(stored.media.map(async item => {
        const { data: signed } = await db.storage.from(item.bucket).createSignedUrl(item.path, 60 * 60);
        const thumbPath = item.thumbnail_url ? storagePathFromPublicUrl(item.thumbnail_url, 'posts') : null;
        const thumb = thumbPath ? await db.storage.from('posts').createSignedUrl(thumbPath, 60 * 60) : null;
        return { ...item, url: signed?.signedUrl ?? item.url, thumbnail_url: thumb?.data?.signedUrl ?? item.thumbnail_url };
      }));
      let savedCover = stored.cover_url ?? null;
      const coverPath = savedCover ? storagePathFromPublicUrl(savedCover, 'posts') : null;
      if (coverPath) savedCover = (await db.storage.from('posts').createSignedUrl(coverPath, 60 * 60)).data?.signedUrl ?? savedCover;
      const saved: PostDraft = { ...stored, media: savedMediaSigned, cover_url: savedCover };
      setPostDrafts(current => [saved, ...current.filter(item => item.id !== saved.id)].sort((left, right) => right.updated_at.localeCompare(left.updated_at)));
      const previous = postDrafts.find(item => item.id === saved.id);
      const removed = (previous?.media ?? []).filter(old => !media.some(next => next.bucket === old.bucket && next.path === old.path));
      if (removed.length) void Promise.all(removed.map(item => db.storage.from(item.bucket).remove([item.path])));
      if (previous?.cover_url && previous.cover_url !== coverUrl) {
        const oldPath = storagePathFromPublicUrl(previous.cover_url, 'posts');
        if (oldPath) void db.storage.from('posts').remove([oldPath]);
      }
      return saved;
    } catch (error) {
      if (uploaded.length) await Promise.all(uploaded.map(item => db.storage.from(item.bucket).remove([item.path])));
      throw error;
    }
  }

  async function deletePostDraft(draft: PostDraft) {
    if (!db || !session || draft.owner !== session.user.id) return;
    if (!window.confirm('Delete this draft and its saved media?')) return;
    const { error } = await db.from('post_drafts').delete().eq('id', draft.id).eq('owner', session.user.id);
    if (error) { setMessage(`Draft could not be deleted: ${error.message}`); return; }
    setPostDrafts(current => current.filter(item => item.id !== draft.id));
    const paths = draft.media.flatMap(item => {
      const ownPath = storagePathFromPublicUrl(item.url, item.bucket);
      const thumb = item.thumbnail_url ? storagePathFromPublicUrl(item.thumbnail_url, 'posts') : null;
      return [ownPath ? db.storage.from(item.bucket).remove([ownPath]) : Promise.resolve({ data: [], error: null }), thumb ? db.storage.from('posts').remove([thumb]) : Promise.resolve({ data: [], error: null })];
    });
    const coverPath = draft.cover_url ? storagePathFromPublicUrl(draft.cover_url, 'posts') : null;
    if (coverPath) paths.push(db.storage.from('posts').remove([coverPath]));
    const results = await Promise.all(paths);
    const cleanupError = results.find(result => result.error)?.error;
    setMessage(cleanupError ? `Draft deleted, but saved media cleanup failed: ${cleanupError.message}` : 'Draft deleted.');
  }

  async function submitCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !session) return;
    setBusy(true);
    setMessage('');
    const form = event.currentTarget;
    const formData = new FormData(form);
    const field = (key: string) => String(formData.get(key) ?? '').trim();
    let created = false;

    try {
    if (createKind === 'story') {
      const mediaFile = [formData.get('story_media'), formData.get('story_camera')]
        .find(value => value instanceof File && value.size > 0);
      const audioValue = formData.get('story_audio');
      const audioFile = audioValue instanceof File && audioValue.size > 0 ? audioValue : null;
      if (!(mediaFile instanceof File) && !field('caption') && !storyReelPost) {
        setMessage('Add a photo, video, or status text to publish a story.');
        setBusy(false);
        return;
      }
      if (mediaFile instanceof File && !(ALLOWED_POST_MEDIA_TYPES as readonly string[]).includes(mediaFile.type)) {
        setMessage('Choose a JPG, PNG, WebP, GIF, MP4 or WebM file for your story.');
        setBusy(false);
        return;
      }
      if (mediaFile instanceof File && !mediaFile.type.startsWith('video/') && mediaFile.size > 15 * 1024 * 1024) {
        setMessage('Story images must be 15 MB or smaller.');
        setBusy(false);
        return;
      }
      const allowedStoryAudio = ['audio/mpeg', 'audio/mp4', 'audio/aac', 'audio/ogg', 'audio/wav', 'audio/x-wav'];
      if (audioFile && !allowedStoryAudio.includes(audioFile.type)) {
        setMessage('Choose an MP3, M4A, AAC, OGG or WAV audio file for your story.');
        setBusy(false);
        return;
      }
      if (audioFile && audioFile.size > 20 * 1024 * 1024) {
        setMessage('Story audio must be 20 MB or smaller.');
        setBusy(false);
        return;
      }
      const uploadedPaths: { bucket: MediaBucket; path: string }[] = [];
      const uploadStoryFile = async (file: File, label: string) => {
        if (file.type.startsWith('image/')) file = await optimizePhotoForUpload(file);
        if (file.type.startsWith('video/')) file = await compressVideo(file, percent => setMessage(`Compressing video… ${percent}%`));
        const bucket: MediaBucket = file.type.startsWith('video/') ? 'videos' : file.type.startsWith('image/') ? 'posts' : 'trelqo-media';
        const path = `${session.user.id}/stories/${crypto.randomUUID()}-${sanitizeFileName(file.name)}`;
        const { data: freshSessionData } = await db.auth.getSession();
        const accessToken = freshSessionData.session?.access_token ?? session.access_token;
        let deliveryPath = path;
        if (file.type.startsWith('image/')) {
          const result = await uploadResponsiveImage(db, bucket, path, file, accessToken, percent => {
            setMessage(`Uploading ${label}… ${percent}%`);
          });
          deliveryPath = result.primaryPath;
          uploadedPaths.push(...result.paths.map(uploadPath => ({ bucket, path: uploadPath })));
        } else {
          await uploadStorageObject(db, bucket, path, file, accessToken, percent => {
            setMessage(`Uploading ${label}… ${percent}%`);
          });
          uploadedPaths.push({ bucket, path });
        }
        return db.storage.from(bucket).getPublicUrl(deliveryPath).data.publicUrl;
      };
      try {
        const mediaUrl = mediaFile instanceof File ? await uploadStoryFile(mediaFile, 'story media') : null;
        const audioUrl = audioFile ? await uploadStoryFile(audioFile, 'story audio') : null;
        setMessage('Publishing story…');
        const { data, error } = await db.from('stories').insert({
          owner: session.user.id,
          caption: field('caption'),
          media_url: mediaUrl,
          media_type: mediaFile instanceof File ? (mediaFile.type.startsWith('video/') ? 'video' : 'image') : null,
          audio_url: audioUrl,
          shared_post_id: storyReelPost?.id ?? null,
        }).select('id,owner,caption,media_url,media_type,audio_url,shared_post_id,created_at,expires_at').single();
        if (error) throw error;
        const row = data as Omit<Story, 'owner_name' | 'owner_avatar_url'>;
        setStories(current => [{
          ...row,
          owner_name: profile?.name ?? 'Member',
          owner_avatar_url: profile?.avatar_url ?? null,
          shared_reel: storyReelPost ? { id: storyReelPost.id, owner_name: storyReelPost.owner_name, content: storyReelPost.content, media_url: storyReelPost.media_url, thumbnail_url: storyReelPost.thumbnail_url ?? null } : null,
        }, ...current]);
        setMessage('Story shared. It will disappear after 24 hours.');
        created = true;
      } catch (error) {
        if (uploadedPaths.length) await Promise.all(uploadedPaths.map(object => db.storage.from(object.bucket).remove([object.path])));
        throw error;
      }
    } else if (createKind === 'post') {
      // Confirm the active identity with Supabase Auth before building the
      // owner field. The database policy remains the authority for ownership.
      const { data: currentAuth, error: authError } = await db.auth.getUser();
      if (authError) throw authError;
      const publisherId = currentAuth.user?.id;
      if (!publisherId) {
        setMessage('Your session expired. Sign in again before publishing.');
        setBusy(false);
        return;
      }
      let mediaUrl: string | null = null;
      let mediaUrls: string[] = [];
      let thumbnailUrl: string | null = null;
      let mediaType: 'image' | 'video' = 'image';
      const uploadedObjects: { bucket: MediaBucket; path: string }[] = [];
      const mediaFiles = [...formData.getAll('media'), ...formData.getAll('video_media'), ...formData.getAll('camera_media')]
        .filter((value): value is File => value instanceof File && value.size > 0);
      const draftMedia = postDraftToEdit?.media ?? [];
      const currentMediaUrls = editingPost ? (editingPost.media_urls?.length ? editingPost.media_urls : editingPost.media_url ? [editingPost.media_url] : []) : [];
      if (mediaFiles.length) {
        if (mediaFiles.length > 10) {
          setMessage('A post can contain up to 10 images.');
          setBusy(false);
          return;
        }
        if (mediaFiles.some(file => !(ALLOWED_POST_MEDIA_TYPES as readonly string[]).includes(file.type))) {
          setMessage('Choose JPG, PNG, WebP, GIF, MP4 or WebM files.');
          setBusy(false);
          return;
        }
        const containsVideo = mediaFiles.some(file => file.type.startsWith('video/'));
        if (containsVideo && mediaFiles.length > 1) {
          setMessage('A video post can contain one video. Create a separate post for additional media.');
          setBusy(false);
          return;
        }
        mediaType = containsVideo ? 'video' : 'image';
        const preparedFiles = mediaType === 'video'
          ? [await compressVideo(mediaFiles[0], percent => setMessage(`Compressing video… ${percent}%`))]
          : await Promise.all(mediaFiles.map(file => optimizePhotoForUpload(file)));
        if (preparedFiles.some(file => file.size > (mediaType === 'video' ? 50 : 15) * 1024 * 1024)
          || (mediaType === 'image' && preparedFiles.reduce((total, file) => total + file.size, 0) > 40 * 1024 * 1024)) {
          setMessage(mediaType === 'video' ? 'Videos must be 50 MB or smaller.' : 'Each image must be 15 MB or smaller and the full post must be 40 MB or smaller.');
          setBusy(false);
          return;
        }
        const useCloud = (await db.from('profiles').select('is_private').eq('id', publisherId).single()).data?.is_private === false && !['private', 'only_me'].includes(field('visibility'));
        console.log('CLOUD CHECK', useCloud, location.host);
        const bucket: MediaBucket = mediaType === 'video' ? 'videos' : 'posts';
        const { data: freshSessionData } = await db.auth.getSession();
        const accessToken = freshSessionData.session?.access_token ?? session.access_token;
        try {
          for (let index = 0; index < preparedFiles.length; index += 1) {
            const uploadMedia = preparedFiles[index];
            if (useCloud) {
              setMessage('Uploading...');
              mediaUrls.push(await uploadToCloudinary(uploadMedia, publisherId));
              continue;
            }
            const path = `${publisherId}/${mediaType}/${crypto.randomUUID()}-${sanitizeFileName(uploadMedia.name)}`;
            setMessage(`Uploading ${mediaType === 'video' ? 'video' : `image ${index + 1} of ${preparedFiles.length}`}…`);
            let deliveryPath = path;
            if (mediaType === 'image') {
              const uploadedImage = await uploadResponsiveImage(db, bucket, path, uploadMedia, accessToken, percent => {
                setMessage(`Uploading image ${index + 1} of ${preparedFiles.length}… ${percent}%`);
              });
              deliveryPath = uploadedImage.primaryPath;
              uploadedObjects.push(...uploadedImage.paths.map(uploadPath => ({ bucket, path: uploadPath })));
            } else {
              await uploadStorageObject(db, bucket, path, uploadMedia, accessToken, percent => {
                setMessage(`Uploading video… ${percent}%`);
              });
              uploadedObjects.push({ bucket, path });
            }
            mediaUrls.push(db.storage.from(bucket).getPublicUrl(deliveryPath).data.publicUrl);
          }
          if (mediaType === 'video' && useCloud) {
            thumbnailUrl = mediaUrls[0].replace('q_auto,', 'so_0,q_auto,').replace(/\.\w+$/, '.jpg');
          } else if (mediaType === 'video') {
            const thumbnail = await createVideoThumbnail(preparedFiles[0]);
            if (thumbnail) {
              const thumbnailPath = `${publisherId}/thumbnails/${crypto.randomUUID()}-${sanitizeFileName(thumbnail.name)}`;
              await uploadStorageObject(db, 'posts', thumbnailPath, thumbnail, accessToken);
              uploadedObjects.push({ bucket: 'posts', path: thumbnailPath });
              thumbnailUrl = db.storage.from('posts').getPublicUrl(thumbnailPath).data.publicUrl;
            }
          }
        } catch (error) {
          await Promise.all(uploadedObjects.map(object => db.storage.from(object.bucket).remove([object.path])));
          throw error;
        }
        mediaUrl = mediaUrls[0] ?? null;
      }
      if (!mediaFiles.length && draftMedia.length) {
        const copied: DraftMedia[] = [];
        for (const item of draftMedia) {
          const destination = `${publisherId}/${item.media_type}/${crypto.randomUUID()}-${sanitizeFileName(item.name)}`;
          const { error } = await db.storage.from(item.bucket).copy(item.path, destination);
          if (error) throw error;
          uploadedObjects.push({ bucket: item.bucket, path: destination });
          let thumbnailUrl = item.thumbnail_url ?? null;
          if (item.thumbnail_url) {
            const thumbnailPath = storagePathFromPublicUrl(item.thumbnail_url, 'posts');
            if (thumbnailPath) {
              const copiedThumb = `${publisherId}/thumbnails/${crypto.randomUUID()}-${sanitizeFileName(item.name)}.jpg`;
              const result = await db.storage.from('posts').copy(thumbnailPath, copiedThumb);
              if (result.error) throw result.error;
              uploadedObjects.push({ bucket: 'posts', path: copiedThumb });
              thumbnailUrl = db.storage.from('posts').getPublicUrl(copiedThumb).data.publicUrl;
            }
          }
          copied.push({ ...item, path: destination, url: db.storage.from(item.bucket).getPublicUrl(destination).data.publicUrl, thumbnail_url: thumbnailUrl });
        }
        mediaUrls = copied.map(item => item.url);
        mediaUrl = mediaUrls[0] ?? null;
        mediaType = copied[0]?.media_type ?? 'image';
        thumbnailUrl = copied[0]?.thumbnail_url ?? null;
      } else if (!mediaFiles.length && currentMediaUrls.length) {
        mediaUrls = currentMediaUrls;
        mediaUrl = currentMediaUrls[0] ?? null;
        mediaType = editingPost?.media_type ?? 'image';
        thumbnailUrl = editingPost?.thumbnail_url ?? null;
      }
      const coverValue = formData.get('cover_media');
      if (coverValue instanceof File && coverValue.size) {
        if (!(ALLOWED_POST_MEDIA_TYPES as readonly string[]).includes(coverValue.type) || !coverValue.type.startsWith('image/')) throw new Error('Choose a supported image for the post cover.');
        const cover = await optimizePhotoForUpload(coverValue);
        const path = `${publisherId}/thumbnails/${crypto.randomUUID()}-${sanitizeFileName(cover.name)}`;
        const { data: fresh } = await db.auth.getSession();
        await uploadStorageObject(db, 'posts', path, cover, fresh.session?.access_token ?? session.access_token);
        uploadedObjects.push({ bucket: 'posts', path });
        thumbnailUrl = db.storage.from('posts').getPublicUrl(path).data.publicUrl;
      } else if (postDraftToEdit?.cover_url) {
        const source = storagePathFromPublicUrl(postDraftToEdit.cover_url, 'posts');
        if (source) {
          const path = `${publisherId}/thumbnails/${crypto.randomUUID()}-${sanitizeFileName('cover.jpg')}`;
          const { error } = await db.storage.from('posts').copy(source, path);
          if (error) throw error;
          uploadedObjects.push({ bucket: 'posts', path });
          thumbnailUrl = db.storage.from('posts').getPublicUrl(path).data.publicUrl;
        }
      }
      setMessage('Publishing post…');
      const postValues = {
        owner: publisherId,
        content: field('content'),
        media_url: mediaUrl,
        media_urls: mediaUrls,
        thumbnail_url: thumbnailUrl,
        media_type: mediaType,
        visibility: ['public', 'private', 'only_me'].includes(field('visibility')) ? field('visibility') : 'public',
        allow_download: formData.get('allow_download') === 'on',
        allow_comments: formData.get('comment_audience') !== 'off',
        comment_audience: formData.get('comment_audience') === 'followers' ? 'followers' : 'everyone',
        allow_sharing: formData.get('allow_sharing') === 'on',
        allow_repost: formData.get('allow_repost') === 'on',
        hide_like_count: formData.get('hide_like_count') === 'on',
        location: field('location'),
        alt_text: field('alt_text'),
      };
      const query = editingPost
        ? db.from('posts').update(postValues).eq('id', editingPost.id).eq('owner', publisherId)
        : db.from('posts').insert(postValues);
      const { data: publishedPost, error } = await query.select('*').single();
      const inviteError = !error ? await inviteCollaborators(db, publishedPost.id, field('collab_ids')) : null;
      if (inviteError) window.alert(`Post published, but a collab invite failed: ${inviteError}`);
      if (error) {
        if (uploadedObjects.length) {
          const cleanupResults = await Promise.all(uploadedObjects.map(object => db.storage.from(object.bucket).remove([object.path])));
          const cleanupError = cleanupResults.find(result => result.error)?.error;
          const failureMessage = publishErrorMessage(error);
          setMessage(cleanupError ? `${failureMessage} (media cleanup failed: ${cleanupError.message})` : failureMessage);
        } else {
          setMessage(publishErrorMessage(error));
        }
      } else {
        const post: Post = {
          ...publishedPost,
          owner_name: profile?.name ?? 'Member',
          owner_username: profile?.username,
          owner_avatar_url: profile?.avatar_url ?? null,
          like_count: editingPost?.like_count ?? 0,
        };
        const [signedPost] = await signPostRows([post]);
        setPosts(current => [signedPost, ...current.filter(item => item.id !== post.id)]);
        setReelPosts(current => [signedPost, ...current.filter(item => item.id !== post.id)]);
        setProfileItems(current => current.map(item => item.id === post.id ? signedPost : item));
        window.dispatchEvent(new Event('trelqo:post-updated'));
        setComments(current => ({ ...current, [post.id]: [] }));
        if (postDraftToEdit) {
          await db.from('post_drafts').delete().eq('id', postDraftToEdit.id).eq('owner', publisherId);
          const oldDraftObjects = postDraftToEdit.media.flatMap(item => [
            db.storage.from(item.bucket).remove([item.path]),
            ...(item.thumbnail_url ? [(() => { const path = storagePathFromPublicUrl(item.thumbnail_url, 'posts'); return path ? db.storage.from('posts').remove([path]) : Promise.resolve({ data: [], error: null }); })()] : []),
          ]);
          if (postDraftToEdit.cover_url) {
            const path = storagePathFromPublicUrl(postDraftToEdit.cover_url, 'posts');
            if (path) oldDraftObjects.push(db.storage.from('posts').remove([path]));
          }
          await Promise.all(oldDraftObjects);
          setPostDrafts(current => current.filter(item => item.id !== postDraftToEdit.id));
          setPostDraftToEdit(null);
        }
        if (editingPost) setEditingPost(null);
        setMessage(editingPost ? 'Post updated.' : 'Post published.');
        created = true;
      }
    } else if (createKind === 'ad') {
      const adFile = formData.get('ad_media');
      const destinationUrl = safeHttpUrl(field('destination_url'));
      const placements = formData.getAll('placements').map(String).filter(value => ['feed', 'reels', 'explore'].includes(value));
      const startsAt = new Date(field('starts_at'));
      const endsAt = new Date(field('ends_at'));
      if (!(adFile instanceof File) || !adFile.size) throw new Error('Choose an image or video for your advertisement.');
      if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'].includes(adFile.type) || (!adFile.type.startsWith('video/') && adFile.size > 30 * 1024 * 1024)) {
        throw new Error('Ad media must be JPG, PNG, WebP, GIF, MP4 or WebM (images 30 MB or smaller).');
      }
      if (!destinationUrl) throw new Error('Enter a valid HTTP or HTTPS destination URL.');
      if (!placements.length || Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
        throw new Error('Choose at least one placement and a valid campaign schedule.');
      }
      const uploadMedia = adFile.type.startsWith('video/')
        ? await compressVideo(adFile, percent => setMessage(`Compressing video… ${percent}%`))
        : await optimizePhotoForUpload(adFile);
      const cloudUrl = await uploadToCloudinary(uploadMedia, session.user.id);
      const { data: savedCampaign, error } = await db.from('ad_campaigns').insert({
        owner: session.user.id,
        title: field('title'),
        content: field('content'),
        budget: Number(field('budget')),
        daily_budget: field('daily_budget') ? Number(field('daily_budget')) : null,
        audience: field('audience'),
        media_url: cloudUrl,
        media_type: adFile.type.startsWith('video/') ? 'video' : 'image',
        destination_url: destinationUrl,
        call_to_action: field('call_to_action') || 'Learn more',
        placements,
        starts_at: startsAt.toISOString(),
        ends_at: endsAt.toISOString(),
        status: 'paused',
        review_status: 'submitted',
      }).select('*').single();
      if (error) {
        
        throw error;
      }
      setCampaigns(current => [savedCampaign as Campaign, ...current]);
      setMessage('Ad submitted for review. It will deliver only after an administrator approves it.');
      created = true;
    } else if (createKind) {
      const details: Record<string, string> = {};
      if (createKind === 'job') details.job_type = field('jobType');
      const { error } = await db.from('listings').insert({
        owner: session.user.id,
        kind: createKind,
        title: field('title'),
        description: field('description'),
        category: field('category'),
        city: field('city') || 'Remote',
        price: Number(field('price')) || 0,
        details,
      });
      if (error) setMessage(error.message);
      else {
        setMessage('Published successfully.');
        created = true;
      }
    }

    if (created) {
      if (createKind === 'post') { window.dispatchEvent(new Event('trelqo:verified-activity-updated')); setHomeComposerText(''); setPostUploadIntent(null); }
      setCreateKind(null);
      setStoryReelPost(null);
      await loadWorkspace(session.user.id);
    }
    } catch (error) {
      setMessage(publishErrorMessage(error));
    } finally {
    setBusy(false);
    }
  }

  async function toggleLike(post: Post) {
    if (!db || !session || likeMutationsRef.current.has(post.id)) return;
    const alreadyLiked = likedPosts.has(post.id);
    const delta = alreadyLiked ? -1 : 1;
    likeMutationsRef.current.add(post.id);
    setLikedPosts(current => {
      const next = new Set(current);
      if (alreadyLiked) next.delete(post.id); else next.add(post.id);
      return next;
    });
    setPosts(current => current.map(item => item.id === post.id
      ? { ...item, like_count: Math.max(0, item.like_count + delta) }
      : item));
    setReelPosts(current => current.map(item => item.id === post.id
      ? { ...item, like_count: Math.max(0, item.like_count + delta) }
      : item));
    try {
      const result = alreadyLiked
        ? await db.from('post_likes').delete().eq('post_id', post.id).eq('user_id', session.user.id)
        : await db.from('post_likes').insert({ post_id: post.id, user_id: session.user.id });
      if (result.error) throw result.error;
      if (!alreadyLiked && post.owner !== session.user.id) {
        void db.functions.invoke('dispatch-activity-push', { body: { kind: 'post_like', target_type: 'post', target_id: post.id } });
      }
    } catch (error) {
      setLikedPosts(current => {
        const next = new Set(current);
        if (alreadyLiked) next.add(post.id); else next.delete(post.id);
        return next;
      });
      setPosts(current => current.map(item => item.id === post.id ? { ...item, like_count: Math.max(0, item.like_count - delta) } : item));
      setReelPosts(current => current.map(item => item.id === post.id ? { ...item, like_count: Math.max(0, item.like_count - delta) } : item));
      setMessage(error instanceof Error ? error.message : 'Could not update reel like.');
    } finally {
      likeMutationsRef.current.delete(post.id);
    }
  }

  async function toggleSaved(type: 'post' | 'listing', id: string, legacy = false) {
    if (!db || !session) return;
    if (legacy) {
      setMessage('This older service listing cannot be saved. Save a new listing instead.');
      return;
    }
    const keyName = `${type}:${id}`;
    const exists = savedItems.has(keyName);
    let query = db.from('saved_items').delete().eq('user_id', session.user.id);
    const result = exists
      ? await (type === 'post' ? query.eq('post_id', id) : query.eq('listing_id', id))
      : await db.from('saved_items').insert(type === 'post'
        ? { user_id: session.user.id, post_id: id }
        : { user_id: session.user.id, listing_id: id });
    if (result.error) {
      setMessage(result.error.message);
      return;
    }
    setSavedItems(current => {
      const next = new Set(current);
      if (exists) next.delete(keyName); else next.add(keyName);
      return next;
    });
  }

  async function reconcileFollowStatus(otherId: string): Promise<'following' | 'requested' | 'none' | null> {
    if (!db || !session) return null;
    const [followResult, requestResult] = await Promise.all([
      db.from('follows').select('follower').eq('follower', session.user.id).eq('followed', otherId).maybeSingle(),
      db.from('follow_requests').select('status').eq('requester', session.user.id).eq('target', otherId).maybeSingle(),
    ]);
    if (followResult.error || requestResult.error) return null;
    const state = followResult.data ? 'following' : requestResult.data?.status === 'pending' ? 'requested' : 'none';
    setFollowing(current => { const next = new Set(current); if (state === 'following') next.add(otherId); else next.delete(otherId); return next; });
    setPendingFollowTargets(current => { const next = new Set(current); if (state === 'requested') next.add(otherId); else next.delete(otherId); return next; });
    return state;
  }

  async function toggleFollow(otherId: string, privateOverride?: boolean) {
    if (!db || !session || otherId === session.user.id || followBusyRef.current.has(otherId)) return;
    const wasFollowing = following.has(otherId);
    const wasPending = pendingFollowTargets.has(otherId);
    const targetIsPrivate = privateOverride ?? profilesById[otherId]?.is_private === true;
    const optimisticFollow = !wasFollowing && !wasPending && !targetIsPrivate;
    const optimisticDelta = wasFollowing ? -1 : optimisticFollow ? 1 : 0;
    followBusyRef.current.add(otherId);
    setFollowBusyIds(current => new Set(current).add(otherId));

    if (wasFollowing) {
      setFollowing(current => { const next = new Set(current); next.delete(otherId); return next; });
      setPendingFollowTargets(current => { const next = new Set(current); next.delete(otherId); return next; });
    } else if (wasPending) {
      setPendingFollowTargets(current => { const next = new Set(current); next.delete(otherId); return next; });
    } else if (targetIsPrivate) {
      setPendingFollowTargets(current => new Set(current).add(otherId));
    } else {
      setFollowing(current => new Set(current).add(otherId));
    }
    const applyCountDelta = (delta: number) => {
      if (!delta) return;
      setProfileStats(current => {
        return {
          ...current,
          ...(current[otherId] ? { [otherId]: { ...current[otherId], followers: Math.max(0, current[otherId].followers + delta) } } : {}),
          ...(current[session.user.id] ? { [session.user.id]: { ...current[session.user.id], following: Math.max(0, current[session.user.id].following + delta) } } : {}),
        };
      });
    };
    applyCountDelta(optimisticDelta);

    try {
      if (wasFollowing) {
        const { error } = await db.from('follows').delete().eq('follower', session.user.id).eq('followed', otherId);
        if (error) throw error;
      } else if (wasPending) {
        const { error } = await db.from('follow_requests').delete().eq('requester', session.user.id).eq('target', otherId);
        if (error) throw error;
        setMessage('Follow request cancelled.');
      } else {
        const { data: status, error } = await db.rpc('request_or_follow_user', { target_user: otherId });
        if (error) throw error;
        void db.rpc('my_activity_limits').then(({ data }) => {
          if (data) setMessage(`${status === 'requested' ? 'Follow request sent. ' : ''}${Math.max(0, 10 - Number((data as { follow: number }).follow))} follows remaining in your 24-hour allowance.`);
        });
        if (status === 'requested') {
          setFollowing(current => { const next = new Set(current); next.delete(otherId); return next; });
          setPendingFollowTargets(curr => new Set(curr).add(otherId));
          if (optimisticFollow) applyCountDelta(-1);
          setMessage('Follow request sent.');
        } else {
          setFollowing(curr => new Set(curr).add(otherId));
          setPendingFollowTargets(current => { const next = new Set(current); next.delete(otherId); return next; });
          if (!optimisticFollow) applyCountDelta(1);
          void db.functions.invoke('dispatch-follow-push', { body: { recipient_id: otherId } }).then(({ error: pushError }) => {
            if (pushError) console.warn('Follow push could not be dispatched:', pushError.message);
          });
        }
      }
    } catch (error) {
      const reconciled = await reconcileFollowStatus(otherId);
      const serverFollowing = reconciled === null ? wasFollowing : reconciled === 'following';
      const expectedCountDelta = (serverFollowing ? 1 : 0) - (wasFollowing ? 1 : 0);
      applyCountDelta(expectedCountDelta - optimisticDelta);
      if (reconciled === null) {
        setFollowing(current => { const next = new Set(current); if (wasFollowing) next.add(otherId); else next.delete(otherId); return next; });
        setPendingFollowTargets(current => { const next = new Set(current); if (wasPending) next.add(otherId); else next.delete(otherId); return next; });
      }
      const operationSucceeded = wasFollowing || wasPending
        ? reconciled === 'none'
        : reconciled === 'following' || reconciled === 'requested';
      if (operationSucceeded) {
        if (reconciled === 'requested') setMessage('Follow request sent.');
        else setMessage(wasPending ? 'Follow request cancelled.' : wasFollowing ? '' : 'You are following this account.');
        return;
      }
      const detail = errorText(error);
      const normalized = detail.toLowerCase();
      setMessage(normalized.includes('daily follow limit') ? detail : normalized.includes('request_or_follow_user') || normalized.includes('pgrst202')
        ? 'Follow is not configured on this Supabase project yet. Apply migration 030_follow_request_rpc_repair.sql, then reload the app.'
        : normalized.includes('unavailable for this account')
          ? 'You cannot follow this account. One of the accounts may have blocked the other.'
          : `Follow failed: ${detail}`);
    } finally {
      followBusyRef.current.delete(otherId);
      setFollowBusyIds(current => {
        const next = new Set(current);
        next.delete(otherId);
        return next;
      });
    }
  }

  async function showConnections(kind: 'followers' | 'following', profileId: string, search = '') {
    if (!db) return;
    setConnectionsKind(kind);
    setConnectionsSearch(search);
    setConnectionsLoading(true);
    setConnectionsError('');
    setConnectionProfiles([]);
    setConnectionsCursor(null);
    const { data, error } = await db.rpc('get_profile_connections_page', {
      target_user: profileId, kind, p_before_name: null, p_before_id: null, p_limit: 20, p_search: search.trim(),
    });
    if (error) {
      const fallback = await db.rpc('get_profile_connections', { target_user: profileId, kind });
      if (fallback.error) {
        setConnectionsError(`Could not load this list: ${fallback.error.message}`);
        setConnectionsLoading(false);
        return;
      }
      const fallbackRows = (fallback.data ?? []) as ConnectionPerson[];
      const fallbackBadges = fallbackRows.length
        ? await db.from('profiles').select('id,verification_badge,reward_badge').in('id', fallbackRows.map(person => person.id))
        : { data: [] };
      const badgeById = new Map(((fallbackBadges.data ?? []) as { id: string; verification_badge?: Profile['verification_badge']; reward_badge?: Profile['reward_badge'] }[]).map(row => [row.id, row]));
      setConnectionProfiles(fallbackRows.map(person => ({ ...person, verification_badge: badgeById.get(person.id)?.verification_badge ?? null, reward_badge: badgeById.get(person.id)?.reward_badge ?? null })));
      setConnectionsHasMore(false);
      setConnectionsLoading(false);
      return;
    }
    const page = data as { items?: ConnectionPerson[]; nextCursor?: { name: string; id: string } | null; hasMore?: boolean };
    let people = page.items ?? [];
    let nextCursor = page.nextCursor ?? null;
    let hasMore = Boolean(page.hasMore);
    const expectedConnections = profileStats[profileId]?.[kind] ?? 0;
    if (!people.length && expectedConnections > 0) {
      const fallback = await db.rpc('get_profile_connections', { target_user: profileId, kind });
      if (!fallback.error && Array.isArray(fallback.data)) {
        people = fallback.data as ConnectionPerson[];
        nextCursor = null;
        hasMore = false;
      } else if (fallback.error) {
        setConnectionsError(`Could not load this list: ${fallback.error.message}`);
      }
    }
    const badgeResult = people.length
      ? await db.from('profiles').select('id,verification_badge,reward_badge').in('id', people.map(person => person.id))
      : { data: [] };
    const badgeById = new Map(((badgeResult.data ?? []) as { id: string; verification_badge?: Profile['verification_badge']; reward_badge?: Profile['reward_badge'] }[]).map(row => [row.id, row]));
    setConnectionProfiles(people.map(person => ({ ...person, verification_badge: badgeById.get(person.id)?.verification_badge ?? null, reward_badge: badgeById.get(person.id)?.reward_badge ?? null })));
    setConnectionsCursor(nextCursor);
    setConnectionsHasMore(hasMore);
    setConnectionsLoading(false);
  }

  async function loadMoreConnections() {
    if (!db || !connectionsKind || !viewedProfileId || !connectionsCursor || connectionsLoading) return;
    setConnectionsLoading(true);
    const { data, error } = await db.rpc('get_profile_connections_page', {
      target_user: viewedProfileId,
      kind: connectionsKind,
      p_before_name: connectionsCursor.name,
      p_before_id: connectionsCursor.id,
      p_limit: 20,
      p_search: connectionsSearch.trim(),
    });
    if (error) {
      setConnectionsError(`Could not load more accounts: ${error.message}`);
      setConnectionsLoading(false);
      return;
    }
    const page = data as { items?: ConnectionPerson[]; nextCursor?: { name: string; id: string } | null; hasMore?: boolean };
    const people = page.items ?? [];
    const badgeResult = people.length
      ? await db.from('profiles').select('id,verification_badge,reward_badge').in('id', people.map(person => person.id))
      : { data: [] };
    const badgeById = new Map(((badgeResult.data ?? []) as { id: string; verification_badge?: Profile['verification_badge']; reward_badge?: Profile['reward_badge'] }[]).map(row => [row.id, row]));
    setConnectionProfiles(current => mergePageById(current, people.map(person => ({ ...person, verification_badge: badgeById.get(person.id)?.verification_badge ?? null, reward_badge: badgeById.get(person.id)?.reward_badge ?? null }))));
    setConnectionsCursor(page.nextCursor ?? null);
    setConnectionsHasMore(Boolean(page.hasMore));
    setConnectionsLoading(false);
  }

  async function removeFollower(followerId: string) {
    if (!db || !session) return;
    const { error } = await db.from('follows').delete().eq('follower', followerId).eq('followed', session.user.id);
    if (error) {
      setMessage(error.message);
      return;
    }
    setConnectionProfiles(current => current.filter(person => person.id !== followerId));
    setProfileStats(current => {
      const stats = current[session.user.id] ?? { followers: 0, following: 0, posts: 0, reels: 0 };
      return { ...current, [session.user.id]: { ...stats, followers: Math.max(0, stats.followers - 1) } };
    });
    setMessage('Follower removed.');
  }

  async function toggleRepost(postId: string) {
    if (!db || !session) return;
    const exists = postReposts.some(item => item.post_id === postId && item.user_id === session.user.id);
    const result = exists
      ? await db.from('post_reposts').delete().eq('post_id', postId).eq('user_id', session.user.id)
      : await db.from('post_reposts').insert({ post_id: postId, user_id: session.user.id });
    if (result.error) {
      setMessage(result.error.message);
      return;
    }
    setPostReposts(current => exists
      ? current.filter(item => item.post_id !== postId || item.user_id !== session.user.id)
      : [...current, { post_id: postId, user_id: session.user.id, created_at: new Date().toISOString() }]);
    setMessage(exists ? 'Repost removed.' : 'Reel reposted.');
  }

  async function downloadVideoPost(post: Post, sourceOverride?: string) {
    if (downloadingVideoIds.has(post.id)) return;
    const isImage = post.media_type === 'image';
    const kind = isImage ? 'photo' : 'video';
    if (!post.media_url && !post.media_urls?.length) {
      setMessage(`This ${kind} is unavailable for download.`);
      return;
    }
    const currentUserId = session?.user.id ?? '';
    if (post.owner !== currentUserId && !isAdmin) {
      // Feed rows can be stale or incomplete, so ask the database for the creator's current choice.
      const latest = db ? await db.from('posts').select('allow_download').eq('id', post.id).maybeSingle() : null;
      if (latest?.error) {
        setMessage(`Download permission could not be checked: ${latest.error.message}`);
        return;
      }
      if (!(latest?.data ? latest.data.allow_download : post.allow_download)) {
        setMessage(`The creator has not enabled downloads for this ${kind}.`);
        return;
      }
    }
    if (isImage) {
      await downloadImagePost(post, sourceOverride);
      return;
    }
    if (!post.media_url) return;
    const source = sourceOverride || post.media_url;
    setDownloadingVideoIds(current => new Set(current).add(post.id));
    setMessage('Downloading original video…');
    try {
      const response = await fetch(source);
      if (!response.ok) throw new Error('The original video could not be downloaded.');
      let original: Blob;
      const totalBytes = Number(response.headers.get('content-length'));
      if (response.body) {
        const reader = response.body.getReader();
        const chunks: BlobPart[] = [];
        let receivedBytes = 0;
        let lastReportedPercent = -10;
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value) {
            chunks.push(value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer);
            receivedBytes += value.byteLength;
            if (totalBytes > 0) {
              const percent = Math.floor(receivedBytes / totalBytes * 100);
              if (percent - lastReportedPercent >= 10 || percent === 100) {
                lastReportedPercent = percent;
                setMessage(`Downloading original video ${percent}%…`);
              }
            }
          }
        }
        original = new Blob(chunks, { type: response.headers.get('content-type') || 'video/mp4' });
      } else {
        original = await response.blob();
      }

      const creatorUsername = post.owner_username || (db
        ? ((await db.from('profiles').select('username').eq('id', post.owner).maybeSingle()).data as { username?: string | null } | null)?.username
        : null);
      if (!creatorUsername) throw new Error('The creator username could not be loaded for this video.');
      const { watermarkVideo } = await import('../lib/video-watermark');
      const watermarked = await watermarkVideo(original, creatorUsername, post.owner, progress => {
        setMessage(`Applying QLIPZAGRAM watermark ${Math.round(progress * 100)}%…`);
      });
      const fileName = `qlipzagram-video-${post.id}.${watermarked.extension}`;
      const file = new File([watermarked.blob], fileName, { type: watermarked.blob.type });
      const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (isIos && navigator.canShare?.({ files: [file] }) && navigator.share) {
        try {
          await navigator.share({ files: [file], title: 'QLIPZAGRAM video' });
          setMessage('Watermarked video ready to save or share.');
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') {
            setMessage('Video download cancelled.');
            return;
          }
        }
      }
      const objectUrl = URL.createObjectURL(file);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      anchor.download = fileName;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      setMessage('Watermarked video download started.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Video download failed.');
    } finally {
      setDownloadingVideoIds(current => {
        const next = new Set(current);
        next.delete(post.id);
        return next;
      });
    }
  }

  async function downloadImagePost(post: Post, sourceOverride?: string) {
    const sources = sourceOverride
      ? [sourceOverride]
      : post.media_urls?.length ? post.media_urls : post.media_url ? [post.media_url] : [];
    setDownloadingVideoIds(current => new Set(current).add(post.id));
    setMessage('Preparing photo…');
    try {
      const creatorUsername = post.owner_username || (db
        ? ((await db.from('profiles').select('username').eq('id', post.owner).maybeSingle()).data as { username?: string | null } | null)?.username
        : null);
      if (!creatorUsername) throw new Error('The creator username could not be loaded for this photo.');
      const { watermarkImage } = await import('../lib/video-watermark');
      const files: File[] = [];
      for (const [index, source] of sources.entries()) {
        const response = await fetch(source);
        if (!response.ok) throw new Error('The photo could not be downloaded.');
        const result = await watermarkImage(await response.blob(), creatorUsername, post.owner);
        const suffix = sources.length > 1 ? `-${index + 1}` : '';
        files.push(new File([result.blob], `qlipzagram-photo-${post.id}${suffix}.${result.extension}`, { type: result.blob.type }));
      }
      const isIos = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
      if (isIos && navigator.canShare?.({ files }) && navigator.share) {
        try {
          await navigator.share({ files, title: 'QLIPZAGRAM photo' });
          setMessage('Photo ready to save or share.');
          return;
        } catch (error) {
          if (error instanceof DOMException && error.name === 'AbortError') {
            setMessage('Photo download cancelled.');
            return;
          }
        }
      }
      for (const file of files) {
        const objectUrl = URL.createObjectURL(file);
        const anchor = document.createElement('a');
        anchor.href = objectUrl;
        anchor.download = file.name;
        document.body.appendChild(anchor);
        anchor.click();
        anchor.remove();
        window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
      }
      setMessage('Photo download started.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Photo download failed.');
    } finally {
      setDownloadingVideoIds(current => {
        const next = new Set(current);
        next.delete(post.id);
        return next;
      });
    }
  }

  function shareReel(post: Post) {
    setMessageToShare(post);
    setShareRecipientQuery('');
    setShareRecipientIds(new Set());
  }

  async function shareOutsideDM(post: Post) {
    const shareUrl = new URL('/', window.location.origin);
    shareUrl.searchParams.set('view', '/reels');
    shareUrl.searchParams.set('reel', post.id);
    try {
      if (navigator.share) {
        await navigator.share({ title: 'Qlipzagram Reel', text: post.content, url: shareUrl.toString() });
      } else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl.toString());
        setMessage('Reel link copied.');
      } else {
        setMessage('Sharing is not supported by this browser.');
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setMessage(error instanceof Error ? `Could not share reel: ${error.message}` : 'Could not share reel.');
    }
  }

  function copyReelLink(post: Post) {
    const shareUrl = new URL('/', window.location.origin);
    shareUrl.searchParams.set('view', '/reels');
    shareUrl.searchParams.set('reel', post.id);
    if (!navigator.clipboard) { setMessage('Clipboard access is unavailable. Use Share outside Qlipzagram.'); return; }
    void navigator.clipboard.writeText(shareUrl.toString())
      .then(() => setMessage('Reel link copied. Send it to friends or paste it into another app.'))
      .catch(() => setMessage('Could not copy the reel link. Use Share outside Qlipzagram to open your phone share menu.'));
  }

  function copyPostLink(post: Post) {
    const shareUrl = new URL('/', window.location.origin);
    shareUrl.searchParams.set('post', post.id);
    if (!navigator.clipboard) { setMessage('Clipboard access is unavailable. Use Share to send this post.'); return; }
    void navigator.clipboard.writeText(shareUrl.toString())
      .then(() => setMessage('Post link copied.'))
      .catch(() => setMessage('Could not copy the post link.'));
  }

  function postCardMenuProps(post: Post) {
    return {
      onEditPost: (item: Post, step = 1) => { setEditingPost(item); setPostDraftToEdit(null); setPostEditorStep(step); setCreateKind('post'); },
      onCopyLink: copyPostLink,
      onDownload: (item: Post) => { void downloadVideoPost(item); },
      onAddToStory: (item: Post) => { setStoryReelPost(item); setCreateKind('story'); },
      onToggleComments: togglePostComments,
      onBlock: (userId: string) => void blockUser(userId),
      onRecommendationFeedback: (item: Post, feedback: 'not_interested' | 'less_like_this' | 'more_like_this' | 'hide_creator' | 'mute_hashtag', tag?: string) => void applyReelFeedback(item, feedback, tag),
    };
  }

  async function togglePostComments(post: Post) {
    if (!db || !session || post.owner !== session.user.id) return;
    const allowComments = post.allow_comments === false;
    const { data, error } = await db.from('posts').update({ allow_comments: allowComments })
      .eq('id', post.id).eq('owner', session.user.id).select('allow_comments').single();
    if (error) { setMessage(`Comment setting could not be changed: ${error.message}`); return; }
    setPosts(current => current.map(item => item.id === post.id ? { ...item, allow_comments: data.allow_comments } : item));
    setReelPosts(current => current.map(item => item.id === post.id ? { ...item, allow_comments: data.allow_comments } : item));
    setProfileItems(current => current.map(item => item.id === post.id ? { ...item, allow_comments: data.allow_comments } : item));
    setMessage(data.allow_comments ? 'Comments are on.' : 'Comments are off.');
  }

  function shareReelOnWhatsApp(post: Post) {
    const shareUrl = new URL('/', window.location.origin);
    shareUrl.searchParams.set('view', '/reels');
    shareUrl.searchParams.set('reel', post.id);
    const text = `${post.owner_name} shared a reel on Qlipzagram CONNECT${post.content ? `: ${post.content}` : ''} ${shareUrl.toString()}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
  }

  function profileShareUrl(profileId: string) {
    const shareUrl = new URL('/', window.location.origin);
    shareUrl.searchParams.set('view', '/profile');
    shareUrl.searchParams.set('user', profileId);
    return shareUrl.toString();
  }

  function shareProfile(profileId: string, displayName: string) {
    setProfileShareTarget({ id: profileId, name: displayName });
  }

  async function shareProfileOutsideApps() {
    if (!profileShareTarget) return;
    const shareUrl = profileShareUrl(profileShareTarget.id);
    try {
      if (navigator.share) await navigator.share({ title: `${profileShareTarget.name} on Qlipzagram`, url: shareUrl });
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(shareUrl);
        setMessage('Profile link copied.');
        setProfileShareTarget(null);
      } else setMessage('Sharing is not supported by this browser.');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      if (navigator.clipboard) {
        try {
          await navigator.clipboard.writeText(shareUrl);
          setMessage('Profile link copied.');
          setProfileShareTarget(null);
          return;
        } catch { /* Keep the share panel open so another method remains available. */ }
      }
      setMessage(error instanceof Error ? `Could not share profile: ${error.message}` : 'Could not share profile.');
    }
  }

  async function copyProfileShareLink() {
    if (!profileShareTarget) return;
    try {
      await navigator.clipboard.writeText(profileShareUrl(profileShareTarget.id));
      setMessage('Profile link copied.');
      setProfileShareTarget(null);
    } catch {
      setMessage('Could not copy the profile link. Try Other apps to share it.');
    }
  }

  function shareProfileOnWhatsApp() {
    if (!profileShareTarget) return;
    const text = `${profileShareTarget.name} on Qlipzagram ${profileShareUrl(profileShareTarget.id)}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    setProfileShareTarget(null);
  }

  async function inviteFriends() {
    const inviteUrl = `${window.location.origin}/`;
    try {
      if (navigator.share) await navigator.share({ title: 'Join Qlipzagram CONNECT', text: 'Connect, share reels and chat with me on Qlipzagram CONNECT.', url: inviteUrl });
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(inviteUrl);
        setMessage('Qlipzagram invite link copied. Share it with your friends.');
      } else setMessage('Sharing is not supported by this browser.');
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return;
      setMessage(error instanceof Error ? `Could not share invite: ${error.message}` : 'Could not share invite.');
    }
  }

  async function addComment(postId: string, content: string, parentId: string | null = null): Promise<boolean> {
    if (!db || !session) return false;
    const { data, error } = await db.from('post_comments').insert({
      post_id: postId,
      owner: session.user.id,
      content,
      ...(parentId ? { parent_id: parentId } : {}),
    }).select('*').single();
    if (error) {
      setMessage(error.message);
      return false;
    }
    const inserted = data as Omit<Comment, 'owner_name'>;
    if (parentId || postId) {
      void db.functions.invoke('dispatch-activity-push', { body: { kind: parentId ? 'comment_reply' : 'post_comment', target_type: 'post', target_id: postId } });
    }
    if (commentsLoadedRef.current.has(postId)) {
      const ownName = profile?.name ?? 'Member';
      setComments(current => ({
        ...current,
        [postId]: [...(current[postId] ?? []).filter(item => item.id !== inserted.id), { ...inserted, owner_name: ownName }]
          .sort((left, right) => left.created_at.localeCompare(right.created_at) || left.id.localeCompare(right.id)),
      }));
    }
    setCommentCounts(current => current[postId] === undefined ? current : { ...current, [postId]: current[postId] + 1 });
    return true;
  }

  async function deletePost(post: Post): Promise<boolean> {
    if (!db || !session || post.owner !== session.user.id) return false;
    if (!window.confirm('Delete this post? This action cannot be undone.')) return false;
    const { error } = await db.from('posts').delete().eq('id', post.id).eq('owner', session.user.id);
    if (error) {
      setMessage(error.message);
      return false;
    }
    const mediaUrls = [...new Set([post.media_url, ...(post.media_urls ?? []), post.thumbnail_url]
      .filter((value): value is string => Boolean(value))
      .flatMap(value => [value, ...responsiveImageVariantUrls(value)]))];
    const cleanup = await Promise.all(mediaUrls.flatMap(mediaUrl => {
      const bucket = storageBucketFromUrl(mediaUrl);
      const path = bucket ? storagePathFromPublicUrl(mediaUrl, bucket) : null;
      return bucket && path ? [db.storage.from(bucket).remove([path])] : [];
    }));
    const cleanupError = cleanup.find(result => result.error)?.error;
    if (cleanupError) setMessage(`Post deleted, but media cleanup failed: ${cleanupError.message}`);
    const cloudUrls = mediaUrls.filter(url => url.startsWith('https://res.cloudinary.com/'));
    if (cloudUrls.length) {
      void db.functions.invoke('delete-cloudinary', { body: { urls: cloudUrls } }).then(({ error: cloudError }) => {
        if (cloudError) setMessage('Post deleted, but Cloudinary cleanup failed.');
      });
    }
    window.dispatchEvent(new Event('trelqo:verified-activity-updated'));
    setPosts(current => current.filter(item => item.id !== post.id));
    setReelPosts(current => current.filter(item => item.id !== post.id));
    setProfilePostId(current => (current === post.id ? '' : current));
    setProfileStats(current => {
      const stats = current[session.user.id];
      if (!stats) return current;
      const isReel = post.media_type === 'video' && Boolean(post.media_url);
      return {
        ...current,
        [session.user.id]: {
          ...stats,
          posts: isReel ? stats.posts : Math.max(0, stats.posts - 1),
          reels: isReel ? Math.max(0, stats.reels - 1) : stats.reels,
        },
      };
    });
    window.dispatchEvent(new Event('trelqo:post-deleted'));
    if (!mediaUrls.length) setMessage('Post deleted.');
    return true;
  }

  async function deleteComment(postId: string, commentId: string) {
    if (!db || !session) return;
    const { error } = await db.from('post_comments').delete().eq('id', commentId).eq('owner', session.user.id);
    if (error) {
      setMessage(error.message);
      return;
    }
    setComments(current => ({
      ...current,
      [postId]: (current[postId] ?? []).filter(item => item.id !== commentId),
    }));
    setCommentCounts(current => current[postId] === undefined ? current : { ...current, [postId]: Math.max(0, current[postId] - 1) });
  }

  async function editComment(postId: string, commentId: string, content: string): Promise<boolean> {
    if (!db || !session) return false;
    const normalizedContent = content.trim();
    if (!normalizedContent || normalizedContent.length > 1000) return false;
    const { error } = await db.from('post_comments').update({ content: normalizedContent })
      .eq('id', commentId).eq('post_id', postId).eq('owner', session.user.id);
    if (error) {
      setMessage(error.message);
      return false;
    }
    setComments(current => ({
      ...current,
      [postId]: (current[postId] ?? []).map(item => item.id === commentId ? { ...item, content: normalizedContent } : item),
    }));
    return true;
  }

  async function toggleListingAction(listing: Listing, action: 'apply' | 'attend' | 'join') {
    if (!db || !session || listing.legacy) return;
    const keyName = `${listing.id}:${action}`;
    const exists = Boolean(listingActions[keyName]);
    const result = exists
      ? await db.from('listing_actions').delete().eq('listing_id', listing.id).eq('user_id', session.user.id).eq('action', action)
      : await db.from('listing_actions').insert({ listing_id: listing.id, user_id: session.user.id, action });
    if (result.error) {
      setMessage(result.error.message);
      return;
    }
    setListingActions(current => {
      const next = { ...current };
      if (exists) delete next[keyName]; else next[keyName] = action;
      return next;
    });
  }

  async function startConversation(otherId: string, listingId: string | null = null) {
    if (!db || !session || otherId === session.user.id || messageBusy) return;
    setMessageBusy(true);
    setMessage('');
    try {
      const { data, error } = await db.rpc('start_conversation', {
        other_user: otherId,
        about_listing: listingId,
      });
      if (error) {
        setMessage(error.message);
        return;
      }
      if (typeof data !== 'string' || !data) {
        setMessage('The conversation was created but could not be opened. Please try again.');
        return;
      }
      const { data: ownMember } = await db.from('conversation_members')
        .select('status,inbox_category')
        .eq('conversation_id', data)
        .eq('user_id', session.user.id)
        .maybeSingle();
      const targetProfile = profilesById[otherId] ?? messagePeople.find(person => person.id === otherId);
      const realStatus = (ownMember?.status ?? 'accepted') as Conversation['status'];
      const realCategory = (ownMember?.inbox_category ?? 'primary') as Conversation['inbox_category'];
      const conversation: Conversation = {
        id: data,
        other_id: otherId,
        other_name: targetProfile?.name ?? 'Member',
        other_username: targetProfile?.username ?? '',
        other_avatar_url: targetProfile?.avatar_url ?? null,
        listing_id: listingId,
        is_group: false,
        title: '',
        status: realStatus,
        inbox_category: realCategory,
        last_message: '',
        last_message_at: new Date().toISOString(),
        unread_count: 0,
      };
      navigate('/messages');
      setConversationSearch('');
      setMessageSearch('');
      setInboxTab(realStatus === 'pending' ? 'requests' : 'messages');
      setConversations(current => [conversation, ...current.filter(item => item.id !== data)]);
      setActiveConversation(data);
      setMessages([]);
      setMessagesReady(false);
      setConversationMembers([]);
      setMessageReactions([]);
      setMessageReceipts([]);
      setNewMessageOpen(false);
      setNewGroupOpen(false);
      setMobileChatOpen(true);
      void loadWorkspace(session.user.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The conversation could not be opened.');
    } finally {
      setMessageBusy(false);
    }
  }

  async function createGroupConversation() {
    if (!db || !session || messageBusy) return;
    setMessageBusy(true);
    const { data, error } = await db.rpc('create_group_conversation', {
      member_ids: selectedGroupMembers,
      group_title: newGroupTitle.trim(),
    });
    if (error) {
      setMessage(error.message);
      setMessageBusy(false);
      return;
    }
    setActiveConversation(data as string);
    setNewGroupOpen(false);
    setSelectedGroupMembers([]);
    setNewGroupTitle('');
    navigate('/messages');
    setMobileChatOpen(true);
    await loadWorkspace(session.user.id);
    setMessageBusy(false);
  }

  async function respondToRequest(conversationId: string, accept: boolean) {
    if (!db) return;
    const { error } = await db.rpc('respond_to_message_request', { target_conversation: conversationId, accept_request: accept });
    if (error) {
      setMessage(error.message);
      return;
    }
    setMessage(accept ? 'Message request accepted.' : 'Message request declined.');
    if (!accept && activeConversation === conversationId) {
      setActiveConversation('');
      setMobileChatOpen(false);
    } else if (accept && activeConversation === conversationId) {
      setChatReloadToken(current => current + 1);
    }
    await loadWorkspace(session?.user.id ?? '');
  }

  async function blockConversationUser(conversation: Conversation) {
    if (!db || !session) return;
    if (!window.confirm(`Block ${conversation.other_name}? They will no longer be able to message you.`)) return;
    const { error } = await db.rpc('block_message_user', { target_user: conversation.other_id });
    if (error) {
      setMessage(error.message);
      return;
    }
    if (conversation.status === 'pending') {
      const { error: declineError } = await db.rpc('respond_to_message_request', { target_conversation: conversation.id, accept_request: false });
      if (declineError) {
        setMessage(`Account blocked, but request cleanup failed: ${declineError.message}`);
        return;
      }
    }
    if (activeConversation === conversation.id) {
      setActiveConversation('');
      setMobileChatOpen(false);
    }
    setMessage('Account blocked. This conversation is no longer accessible.');
    await loadWorkspace(session.user.id);
  }

  async function unblockMessageUser(userId: string) {
    if (!db || !session) return;
    const { error } = await db.from('blocked_users').delete().eq('user_id', session.user.id).eq('blocked_user_id', userId);
    if (error) setMessage(error.message);
    else {
      setBlockedUsers(current => current.filter(person => person.id !== userId));
      setMessage('Account unblocked.');
      await loadWorkspace(session.user.id);
    }
  }

  async function saveConversationSetting(patch: Partial<{ muted_messages: boolean; muted_calls: boolean; theme: string; cleared_at: string | null; hidden_at: string | null }>) {
    if (!db || !session || !activeConversation) return false;
    const current = conversationUserSettings[activeConversation] ?? { muted_messages: false, muted_calls: false, theme: 'default', cleared_at: null, hidden_at: null };
    const next = { ...current, ...patch };
    const { error } = await db.from('conversation_user_settings').upsert({ conversation_id: activeConversation, user_id: session.user.id, ...next, updated_at: new Date().toISOString() }, { onConflict: 'conversation_id,user_id' });
    if (error) { setMessage(`Chat setting could not be saved: ${error.message}`); return false; }
    setConversationUserSettings(value => ({ ...value, [activeConversation]: next }));
    return true;
  }

  async function clearConversationForMe() {
    if (!selectedConversation || !window.confirm('Clear this conversation from your chat history? Messages will remain visible to other participants, and new messages will still appear here.')) return;
    const clearedAt = new Date().toISOString();
    if (await saveConversationSetting({ cleared_at: clearedAt })) {
      setMessages([]);
      setMessageSearchResults([]);
      setSelectedMessageIds(new Set());
      setMessage('Conversation cleared from your history.');
      setChatMenuOpen(false);
    }
  }

  async function deleteConversationForMe() {
    if (!selectedConversation || !window.confirm('Remove this chat from your inbox? The other participants will keep their conversation. A new message will bring this chat back.')) return;
    if (await saveConversationSetting({ hidden_at: new Date().toISOString() })) {
      setConversations(current => current.filter(item => item.id !== selectedConversation.id));
      setActiveConversation('');
      setMobileChatOpen(false);
      setChatDetailsOpen(false);
      setChatMenuOpen(false);
      setMessage('Chat removed from your inbox.');
    }
  }

  async function saveConversationNickname(targetUserId: string, nickname: string) {
    if (!db || !session || !activeConversation) return;
    const cleaned = nickname.trim();
    const result = cleaned
      ? await db.from('conversation_nicknames').upsert({ conversation_id: activeConversation, setter_user_id: session.user.id, target_user_id: targetUserId, nickname: cleaned, updated_at: new Date().toISOString() }, { onConflict: 'conversation_id,setter_user_id,target_user_id' })
      : await db.from('conversation_nicknames').delete().eq('conversation_id', activeConversation).eq('setter_user_id', session.user.id).eq('target_user_id', targetUserId);
    if (result.error) { setMessage(`Nickname could not be saved: ${result.error.message}`); return; }
    setConversationNicknames(current => cleaned
      ? [...current.filter(item => !(item.setter_user_id === session.user.id && item.target_user_id === targetUserId)), { setter_user_id: session.user.id, target_user_id: targetUserId, nickname: cleaned }]
      : current.filter(item => !(item.setter_user_id === session.user.id && item.target_user_id === targetUserId)));
    setNicknameEditorOpen(false);
    setNicknameTargetId('');
    setMessage(cleaned ? 'Nickname saved for this chat.' : 'Nickname removed.');
  }

  async function reportMessage(message: Message) {
    if (!db || !session || message.sender === session.user.id) return;
    const reasonInput = window.prompt('Why are you reporting this message? Platform moderators may review this specific reported message. (3–500 characters)', 'Inappropriate message');
    if (reasonInput === null) return;
    const reason = reasonInput.trim();
    if (reason.length < 3 || reason.length > 500) {
      setMessage('Report reason must be between 3 and 500 characters.');
      return;
    }
    const { error } = await db.from('message_reports').insert({
      reporter_id: session.user.id,
      reported_user_id: message.sender,
      message_id: message.id,
      reason,
    });
    if (error) setMessage(error.message);
    else setMessage('Report submitted.');
  }

  function sendTyping(typing: boolean) {
    const channel = typingChannelRef.current;
    if (!channel || !session) return;
    void channel.send({
      type: 'broadcast',
      event: 'typing',
      payload: { user_id: session.user.id, name: profile?.name ?? 'Member', typing },
    }).then(status => {
      if (status !== 'ok') setMessage('Typing status could not be sent.');
    });
  }

  async function persistMessage(values: {
    conversationId?: string;
    content: string;
    messageType?: Message['message_type'];
    attachmentPath?: string | null;
    attachmentMime?: string | null;
    durationSeconds?: number | null;
    replyTo?: string | null;
    sharedPostId?: string | null;
    forwardedFrom?: string | null;
  }): Promise<Message | null> {
    if (!db || !session) return null;
    const { data, error } = await db.from('messages').insert({
      conversation_id: values.conversationId ?? activeConversation,
      sender: session.user.id,
      content: values.content.trim(),
      message_type: values.messageType ?? 'text',
      attachment_path: values.attachmentPath ?? null,
      attachment_mime: values.attachmentMime ?? null,
      duration_seconds: values.durationSeconds ?? null,
      reply_to: values.replyTo ?? null,
      shared_post_id: values.sharedPostId ?? null,
      forwarded_from: values.forwardedFrom ?? null,
    }).select('*').single();
    if (error) {
      setMessage(error.message);
      if (values.attachmentPath) {
        const { error: removeError } = await db.storage.from('trelqo-dm').remove([values.attachmentPath]);
        if (removeError) setMessage(`${error.message}. Uploaded file cleanup failed: ${removeError.message}`);
      }
      return null;
    }
    let row = data as Message;
    void db.functions.invoke('dispatch-activity-push', { body: { kind: 'message', target_type: 'conversation', target_id: row.conversation_id } });
    if (row.attachment_path) {
      const { data: signed, error: signedError } = await db.storage.from('trelqo-dm').createSignedUrl(row.attachment_path, 3600);
      if (signedError) setMessage(signedError.message);
      else row = { ...row, attachment_url: signed.signedUrl };
    }
    if ((values.conversationId ?? activeConversation) === activeConversation) {
      setMessages(current => current.some(item => item.id === row.id) ? current : [...current, row].sort((a, b) => a.created_at.localeCompare(b.created_at)));
    }
    void loadWorkspace(session.user.id);
    return row;
  }

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !session || !activeConversation || messageSendingRef.current) return;
    const content = messageDraft.trim();
    if (!content) return;
    messageSendingRef.current = true;
    try {
      if (!await persistMessage({ content, replyTo: replyToMessage?.id })) return;
      setMessageDraft('');
      setReplyToMessage(null);
      sendTyping(false);
    } finally {
      messageSendingRef.current = false;
    }
  }

  async function sendAttachment(file: File) {
    if (!db || !session || !activeConversation || attachmentUploading) return;
    if (file.size > MAX_DM_ATTACHMENT_BYTES) {
      setMessage('Direct-message attachments must be 25 MB or smaller.');
      return;
    }
    const messageType: Message['message_type'] = (ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type) ? 'image'
      : file.type === 'video/mp4' || file.type === 'video/webm' ? 'video'
        : (ALLOWED_DM_DOCUMENT_TYPES as readonly string[]).includes(file.type) ? 'file' : 'text';
    if (messageType === 'text') {
      setMessage('Choose a supported image, MP4/WebM video, PDF, text, CSV, Word, Excel or PowerPoint file.');
      return;
    }
    setAttachmentUploading(true);
    setAttachmentUploadProgress(0);
    const abortController = new AbortController();
    attachmentAbortRef.current = abortController;
    const extension = safeFileExtension(file.name, file.type);
    const path = `${activeConversation}/${session.user.id}/${crypto.randomUUID()}.${extension}`;
    try {
      await uploadResumableMedia(file, path, session.access_token, setAttachmentUploadProgress, 'trelqo-dm', abortController.signal, '300');
      const row = await persistMessage({
        content: messageDraft.trim() || (messageType === 'image' ? file.name : messageType === 'video' ? 'Video' : file.name),
        messageType,
        attachmentPath: path,
        attachmentMime: file.type,
        replyTo: replyToMessage?.id,
      });
      if (row) {
        setMessageDraft('');
        setReplyToMessage(null);
      }
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') setMessage('Upload cancelled.');
      else setMessage(error instanceof Error ? `Attachment upload failed: ${error.message}` : 'Attachment upload failed.');
    } finally {
      if (attachmentAbortRef.current === abortController) attachmentAbortRef.current = null;
      setAttachmentUploading(false);
    }
  }

  async function startVoiceRecording() {
    if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
      setMessage('Voice recording is not supported by this browser.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaStreamRef.current = stream;
      const mimeType = ['audio/webm;codecs=opus', 'audio/webm', 'audio/ogg'].find(type => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      voiceChunksRef.current = [];
      voiceElapsedMsRef.current = 0;
      voiceStartedAtRef.current = Date.now();
      setVoiceSeconds(0);
      setVoiceBlob(null);
      if (voicePreviewRef.current) URL.revokeObjectURL(voicePreviewRef.current);
      voicePreviewRef.current = '';
      setVoicePreviewUrl('');
      recorder.ondataavailable = event => {
        if (event.data.size) voiceChunksRef.current.push(event.data);
      };
      recorder.onerror = () => setMessage('Voice recording stopped unexpectedly. Please try again.');
      recorder.onstop = () => {
        const blob = new Blob(voiceChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        const preview = URL.createObjectURL(blob);
        voicePreviewRef.current = preview;
        setVoiceBlob(blob);
        setVoicePreviewUrl(preview);
        setVoiceRecording(false);
        setVoicePaused(false);
        mediaStreamRef.current?.getTracks().forEach(track => track.stop());
        mediaStreamRef.current = null;
      };
      recorder.start();
      mediaRecorderRef.current = recorder;
      setVoiceRecording(true);
      setVoicePaused(false);
    } catch (error) {
      mediaStreamRef.current?.getTracks().forEach(track => track.stop());
      mediaStreamRef.current = null;
      setMessage(error instanceof Error ? `Microphone access failed: ${error.message}` : 'Microphone access failed. Check browser permission.');
    }
  }

  function pauseVoiceRecording() {
    const recorder = mediaRecorderRef.current;
    if (!recorder) return;
    if (recorder.state === 'recording') {
      voiceElapsedMsRef.current += Date.now() - voiceStartedAtRef.current;
      recorder.pause();
      setVoicePaused(true);
    } else if (recorder.state === 'paused') {
      voiceStartedAtRef.current = Date.now();
      recorder.resume();
      setVoicePaused(false);
    }
  }

  function stopVoiceRecording() {
    const recorder = mediaRecorderRef.current;
    if (recorder && recorder.state !== 'inactive') {
      if (recorder.state === 'recording') voiceElapsedMsRef.current += Date.now() - voiceStartedAtRef.current;
      setVoiceSeconds(Math.floor(voiceElapsedMsRef.current / 1000));
      recorder.stop();
    }
  }

  function discardVoiceRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.onstop = null;
      mediaRecorderRef.current.ondataavailable = null;
      mediaRecorderRef.current.stop();
    }
    mediaStreamRef.current?.getTracks().forEach(track => track.stop());
    mediaStreamRef.current = null;
    mediaRecorderRef.current = null;
    if (voicePreviewRef.current) URL.revokeObjectURL(voicePreviewRef.current);
    voicePreviewRef.current = '';
    setVoiceBlob(null);
    setVoicePreviewUrl('');
    setVoiceRecording(false);
    setVoicePaused(false);
    setVoiceSeconds(0);
  }

  async function sendVoiceMessage() {
    if (!db || !session || !activeConversation || !voiceBlob || attachmentUploading) return;
    if (voiceBlob.size > MAX_DM_ATTACHMENT_BYTES) {
      setMessage('Voice notes must be 25 MB or smaller.');
      return;
    }
    setAttachmentUploading(true);
    const mimeType = voiceBlob.type.split(';')[0] || 'audio/webm';
    const extension = mimeType.includes('ogg') ? 'ogg' : mimeType.includes('mp4') ? 'm4a' : 'webm';
    const path = `${activeConversation}/${session.user.id}/${crypto.randomUUID()}.${extension}`;
    const file = new File([voiceBlob], `voice-note.${extension}`, { type: mimeType });
    const { error } = await db.storage.from('trelqo-dm').upload(path, file, { contentType: mimeType, cacheControl: '300', upsert: false });
    if (error) {
      setMessage(error.message);
      setAttachmentUploading(false);
      return;
    }
    const durationSeconds = Math.max(0.5, Number(((voiceElapsedMsRef.current || voiceSeconds * 1000) / 1000).toFixed(1)));
    const row = await persistMessage({
      content: 'Voice message',
      messageType: 'voice',
      attachmentPath: path,
      attachmentMime: mimeType,
      durationSeconds,
      replyTo: replyToMessage?.id,
    });
    if (row) {
      if (voicePreviewRef.current) URL.revokeObjectURL(voicePreviewRef.current);
      voicePreviewRef.current = '';
      setVoiceBlob(null);
      setVoicePreviewUrl('');
      setReplyToMessage(null);
    }
    setAttachmentUploading(false);
  }

  async function editMessage(messageId: string) {
    if (!db || !editMessageDraft.trim()) return;
    const { error } = await db.rpc('edit_message', { target_message: messageId, new_content: editMessageDraft.trim() });
    if (error) setMessage(error.message);
    else {
      setMessages(current => current.map(item => item.id === messageId ? { ...item, content: editMessageDraft.trim(), edited_at: new Date().toISOString() } : item));
      setEditingMessageId('');
      setEditMessageDraft('');
      if (session) void loadWorkspace(session.user.id);
    }
  }

  async function deleteMessage(messageId: string) {
    if (!db) return;
    const target = messages.find(item => item.id === messageId);
    const { error } = await db.from('messages').delete().eq('id', messageId);
    if (error) setMessage(error.message);
    else {
      if (target?.attachment_path) {
        const { error: storageError } = await db.storage.from('trelqo-dm').remove([target.attachment_path]);
        if (storageError) setMessage(`Message deleted, but attachment cleanup failed: ${storageError.message}`);
      }
      setMessages(current => current.filter(item => item.id !== messageId));
      if (session) void loadWorkspace(session.user.id);
    }
  }

  async function hideMessage(messageId: string) {
    if (!db || !session) return;
    const { error } = await db.from('message_user_hides').insert({ message_id: messageId, user_id: session.user.id });
    if (error) { setMessage(`Message could not be removed from your view: ${error.message}`); return; }
    setHiddenMessageIds(current => new Set([...current, messageId]));
    setMessages(current => current.filter(item => item.id !== messageId));
    setMessageSearchResults(current => current.filter(item => item.id !== messageId));
  }

  function toggleMessageSelected(messageId: string) {
    setSelectedMessageIds(current => { const next = new Set(current); if (next.has(messageId)) next.delete(messageId); else next.add(messageId); return next; });
  }

  async function toggleMessageReaction(messageId: string, reaction: string) {
    if (!db || !session) return;
    const existing = messageReactions.find(item => item.message_id === messageId && item.user_id === session.user.id);
    const result = existing?.reaction === reaction
      ? await db.from('message_reactions').delete().eq('message_id', messageId).eq('user_id', session.user.id)
      : await db.from('message_reactions').upsert({ message_id: messageId, user_id: session.user.id, reaction }, { onConflict: 'message_id,user_id' });
    if (result.error) {
      setMessage(result.error.message);
      return;
    }
    const { data, error } = await db.from('message_reactions').select('message_id,user_id,reaction').in('message_id', messages.map(item => item.id));
    if (error) setMessage(error.message);
    else setMessageReactions((data ?? []) as MessageReaction[]);
  }

  async function hideSelectedMessages() {
    if (!db || !session || !selectedMessageIds.size) return;
    const ids = [...selectedMessageIds];
    const rows = ids.map(message_id => ({ message_id, user_id: session.user.id }));
    const { error } = await db.from('message_user_hides').insert(rows);
    if (error) { setMessage(`Messages could not be removed from your view: ${error.message}`); return; }
    setHiddenMessageIds(current => new Set([...current, ...ids]));
    setMessages(current => current.filter(item => !selectedMessageIds.has(item.id)));
    setMessageSearchResults(current => current.filter(item => !selectedMessageIds.has(item.id)));
    setSelectedMessageIds(new Set());
    setMessageSelectionMode(false);
    setMessage(`${ids.length} ${ids.length === 1 ? 'message' : 'messages'} removed from your view.`);
  }

  async function deleteSelectedMessagesForEveryone() {
    if (!db || !session || !selectedMessageIds.size) return;
    const ids = [...selectedMessageIds];
    const selected = visibleMessages.filter(item => ids.includes(item.id));
    if (!selected.length || selected.some(item => item.sender !== session.user.id)) {
      setMessage('Delete for everyone is available only for messages you sent.');
      return;
    }
    if (!window.confirm(`Delete ${ids.length} message${ids.length === 1 ? '' : 's'} for everyone? This cannot be undone.`)) return;
    const { error } = await db.from('messages').delete().in('id', ids).eq('sender', session.user.id);
    if (error) { setMessage(`Messages could not be deleted: ${error.message}`); return; }
    setMessages(current => current.filter(item => !selectedMessageIds.has(item.id)));
    setMessageSearchResults(current => current.filter(item => !selectedMessageIds.has(item.id)));
    setSelectedMessageIds(new Set());
    setMessageSelectionMode(false);
    setMessage('Messages deleted for everyone.');
  }

  async function sendForwardSelection() {
    if (!db || !session || !forwardRecipientIds.size || forwardingBusy) return;
    const sourceIds = forwardMessageId && forwardMessageId !== '__contact__'
      ? selectedMessageIds.size ? [...selectedMessageIds] : [forwardMessageId]
      : [];
    const sources = sourceIds.map(id => messages.find(item => item.id === id)).filter((item): item is Message => Boolean(item));
    if (!forwardContactUserId && !sources.length) { setMessage('Select at least one message to forward.'); return; }
    if (sources.length > 10) { setMessage('Forward up to 10 messages at a time.'); return; }
    setForwardingBusy(true);
    setMessage('');
    const uploadedPaths: string[] = [];
    try {
      const destinationIds: string[] = [];
      for (const recipient of forwardRecipientIds) {
        if (recipient.startsWith('conversation:')) {
          destinationIds.push(recipient.slice('conversation:'.length));
          continue;
        }
        const userId = recipient.slice('user:'.length);
        const existing = conversations.find(item => !item.is_group && item.other_id === userId && item.status !== 'declined');
        if (existing?.status === 'accepted') { destinationIds.push(existing.id); continue; }
        const { data, error } = await db.rpc('start_conversation', { other_user: userId, about_listing: null });
        if (error) throw error;
        if (typeof data !== 'string' || !data) throw new Error('Could not open a conversation with one selected account.');
        const { data: member, error: memberError } = await db.from('conversation_members').select('status').eq('conversation_id', data).eq('user_id', session.user.id).maybeSingle();
        if (memberError) throw memberError;
        if (member?.status !== 'accepted') throw new Error('That account must accept your message request before receiving forwarded messages.');
        destinationIds.push(data);
      }
      const uniqueDestinations = [...new Set(destinationIds)];
      if (!uniqueDestinations.length) throw new Error('Choose at least one conversation or account.');
      const allRows: Record<string, unknown>[] = [];
      const activeDestinationIds = new Set(uniqueDestinations.filter(id => id === activeConversation));
      for (const conversationId of uniqueDestinations) {
        const rows: Record<string, unknown>[] = [];
        if (forwardNote.trim()) rows.push({ conversation_id: conversationId, sender: session.user.id, content: forwardNote.trim(), message_type: 'text' });
        if (forwardContactUserId) {
          const person = profilesById[forwardContactUserId];
          rows.push({ conversation_id: conversationId, sender: session.user.id, content: `Shared @${person?.username ?? 'member'}'s profile`, message_type: 'link', shared_profile_id: forwardContactUserId });
        } else for (const source of sources) {
          let attachmentPath: string | null = null;
          if (source.attachment_path) {
            let attachmentUrl = source.attachment_url;
            if (!attachmentUrl) {
              const { data, error } = await db.storage.from('trelqo-dm').createSignedUrl(source.attachment_path, 300);
              if (error) throw error;
              attachmentUrl = data.signedUrl;
            }
            const response = await fetch(attachmentUrl);
            if (!response.ok) throw new Error('An attachment could not be prepared for forwarding.');
            const blob = await response.blob();
            const extension = source.attachment_path.split('.').pop()?.replace(/[^a-zA-Z0-9]/g, '').slice(0, 8) || 'bin';
            attachmentPath = `${conversationId}/${session.user.id}/${crypto.randomUUID()}.${extension}`;
            const { error } = await db.storage.from('trelqo-dm').upload(attachmentPath, blob, { contentType: source.attachment_mime ?? blob.type ?? 'application/octet-stream', cacheControl: '300', upsert: false });
            if (error) throw error;
            uploadedPaths.push(attachmentPath);
          }
          rows.push({
            conversation_id: conversationId,
            sender: session.user.id,
            content: source.content || (source.message_type === 'voice' ? 'Voice message' : `Shared ${source.message_type}`),
            message_type: source.message_type,
            attachment_path: attachmentPath,
            attachment_mime: source.attachment_mime,
            duration_seconds: source.duration_seconds,
            shared_post_id: source.shared_post_id,
            shared_profile_id: source.shared_profile_id ?? null,
            forwarded_from: source.id,
            forwarded_from_name: source.forwarded_from_name ?? profilesById[source.sender]?.name ?? 'a Qlipzagram member',
          });
        }
        allRows.push(...rows);
      }
      const { data: inserted, error: insertError } = await db.from('messages').insert(allRows).select('*');
      if (insertError) throw insertError;
      const sentToActive = ((inserted ?? []) as Message[]).filter(item => activeDestinationIds.has(item.conversation_id));
      if (sentToActive.length) setMessages(current => [...current, ...sentToActive].sort((a, b) => a.created_at.localeCompare(b.created_at)));
      setForwardMessageId('');
      setForwardRecipientIds(new Set());
      setForwardSearch('');
      setForwardNote('');
      setForwardContactUserId('');
      setSelectedMessageIds(new Set());
      setMessageSelectionMode(false);
      setMessage(`Forwarded to ${uniqueDestinations.length} ${uniqueDestinations.length === 1 ? 'conversation' : 'conversations'}.`);
      void loadWorkspace(session.user.id);
    } catch (error) {
      if (uploadedPaths.length) void db.storage.from('trelqo-dm').remove(uploadedPaths);
      setMessage(error instanceof Error ? error.message : 'The selected items could not be forwarded.');
    } finally {
      setForwardingBusy(false);
    }
  }

  async function sendSharedPostToFriends(post: Post) {
    if (!db || !session || shareSendingRef.current || !shareRecipientIds.size) return;
    shareSendingRef.current = true;
    setMessageBusy(true);
    setMessage('');
    try {
      const recipientIds = [...new Set([...shareRecipientIds].filter(id => following.has(id)))];
      if (!recipientIds.length) throw new Error('Select at least one account you follow.');
      const conversationsByRecipient = await Promise.all(recipientIds.map(async recipientId => {
        const existing = conversations.find(item => !item.is_group && item.other_id === recipientId && item.status !== 'declined');
        if (existing) return existing.id;
        const { data, error } = await db.rpc('start_conversation', { other_user: recipientId, about_listing: null });
        if (error) throw error;
        if (typeof data !== 'string' || !data) throw new Error('A conversation could not be opened for one of the selected accounts.');
        return data;
      }));

      const uniqueConversationIds = [...new Set(conversationsByRecipient)];
      const messageRows = uniqueConversationIds.map(conversationId => ({
        conversation_id: conversationId,
        sender: session.user.id,
        content: post.content || (post.media_type === 'video' ? 'Shared a reel' : 'Shared a post'),
        message_type: post.media_type === 'video' ? 'reel' : 'post',
        attachment_path: null,
        attachment_mime: null,
        duration_seconds: null,
        reply_to: null,
        shared_post_id: post.id,
        forwarded_from: null,
      }));
      const sentMessages: Message[] = [];
      for (let index = 0; index < messageRows.length; index += 25) {
        const { data, error } = await db.from('messages').insert(messageRows.slice(index, index + 25)).select('*');
        if (error) throw error;
        sentMessages.push(...((data ?? []) as Message[]));
      }
      setSharedPostDetails(current => ({ ...current, [post.id]: post }));
      setMessages(current => [
        ...current,
        ...sentMessages.filter(item => item.conversation_id === activeConversation && !current.some(existing => existing.id === item.id)),
      ].sort((left, right) => left.created_at.localeCompare(right.created_at)));
      setMessageToShare(null);
      setShareRecipientIds(new Set());
      setMessage(`Shared with ${uniqueConversationIds.length} ${uniqueConversationIds.length === 1 ? 'friend' : 'friends'}.`);
      void loadWorkspace(session.user.id);
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The post could not be shared.');
    } finally {
      shareSendingRef.current = false;
      setMessageBusy(false);
    }
  }

  async function saveMessagePrivacy() {
    if (!db || !session || messagePrivacySaving) return;
    setMessagePrivacySaving(true);
    const { error } = await db.from('profiles').update({ message_privacy: messagePrivacy }).eq('id', session.user.id);
    setMessagePrivacySaving(false);
    if (error) setMessage(error.message);
    else {
      setProfile(current => current ? { ...current, message_privacy: messagePrivacy } : current);
      setMessage('Message privacy preference saved.');
    }
  }

  async function saveAccountPrivacy(isPrivate: boolean) {
    if (!db || !session || privacySaving || profile?.is_private === isPrivate) return;
    setPrivacySaving(true);
    try {
      const { data, error } = await db.from('profiles').update({ is_private: isPrivate })
        .eq('id', session.user.id).select('id,is_private').single();
      if (error) throw error;
      const savedPrivacy = Boolean(data.is_private);
      setProfile(current => current ? { ...current, is_private: savedPrivacy } : current);
      setProfilesById(current => current[session.user.id]
        ? { ...current, [session.user.id]: { ...current[session.user.id], is_private: savedPrivacy } }
        : current);
      setMessage(savedPrivacy ? 'Your account is now private.' : 'Your account is now public.');
    } catch (error) {
      setMessage(`Account privacy could not be updated: ${errorText(error)}`);
    } finally {
      setPrivacySaving(false);
    }
  }

  async function saveAccessibilityPreference(patch: Pick<Profile, 'reduced_motion' | 'font_scale'>) {
    if (!db || !session || !profile || busy) return;
    setBusy(true);
    const { error } = await db.from('profiles').update(patch).eq('id', session.user.id);
    if (error) setMessage(`Accessibility preference could not be saved: ${error.message}`);
    else {
      setProfile(current => current ? { ...current, ...patch } : current);
      setMessage('Accessibility preference saved.');
    }
    setBusy(false);
  }

  useEffect(() => {
    const rtl = ['ar', 'fa', 'he', 'ur'].includes(appLanguage);
    document.documentElement.lang = appLanguage;
    document.documentElement.dir = rtl ? 'rtl' : 'ltr';
    document.documentElement.style.setProperty('--user-font-scale', '1');
  }, [appLanguage]);

  useEffect(() => {
    if (profile?.app_language) setAppLanguage(profile.app_language);
  }, [profile?.app_language]);

  async function saveAppLanguage(nextLanguage: string) {
    const previousLanguage = appLanguage;
    setAppLanguage(nextLanguage);
    if (!db || !session) return;
    const { error } = await db.from('profiles').update({ app_language: nextLanguage }).eq('id', session.user.id);
    if (error) {
      setAppLanguage(previousLanguage);
      setMessage(`Language preference could not be saved: ${error.message}`);
    }
    else setMessage('Language and text direction preference saved.');
  }

  async function manageGroupMember(userId: string, operation: 'add' | 'remove') {
    if (!db || !activeConversation) return;
    const { error } = await db.rpc('manage_group_member', {
      target_conversation: activeConversation,
      target_user: userId,
      operation,
    });
    if (error) {
      setMessage(error.message);
      return;
    }
    setNewGroupOpen(false);
    setMessagePeople([]);
    setNewMemberQuery('');
    const { data, error: membersError } = await db.from('conversation_members')
      .select('conversation_id,user_id,role,status,inbox_category,last_read_at')
      .eq('conversation_id', activeConversation);
    if (membersError) setMessage(membersError.message);
    else setConversationMembers((data ?? []) as ConversationMember[]);
    await loadWorkspace(session?.user.id ?? '');
  }

  async function updateGroupTitle() {
    if (!db || !activeConversation || !newGroupTitle.trim()) return;
    const { error } = await db.rpc('update_group_details', { target_conversation: activeConversation, new_title: newGroupTitle.trim() });
    if (error) setMessage(error.message);
    else {
      setConversations(current => current.map(item => item.id === activeConversation ? { ...item, title: newGroupTitle.trim(), other_name: newGroupTitle.trim() } : item));
      setMessage('Group name updated.');
    }
  }

  async function openSharedPost(message: Message) {
    if (!db || !message.shared_post_id) return;
    let shared = sharedPostDetails[message.shared_post_id];
    if (!shared) {
      const { data, error } = await db.from('posts').select('*').eq('id', message.shared_post_id).maybeSingle();
      if (error) { setMessage(error.message); return; }
      if (!data) { setMessage('The shared post is no longer available.'); return; }
      try {
        const [enriched] = await enrichPostRows([data as Post]);
        shared = enriched;
        setSharedPostDetails(current => ({ ...current, [enriched.id]: enriched }));
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'The shared post could not be loaded.');
        return;
      }
    }
    if (!shared) {
      setMessage('The shared post is no longer available.');
      return;
    }
    if (shared.media_type === 'video') {
      setSearchResultReelPost(shared);
      setReelPosts(current => [shared!, ...current.filter(post => post.id !== shared!.id)]);
      reelPostsRef.current = [shared, ...reelPostsRef.current.filter(post => post.id !== shared!.id)];
      openReel(shared.id);
    } else {
      setPosts(current => [shared!, ...current.filter(post => post.id !== shared!.id)]);
      openProfile(shared.owner);
    }
  }

  async function copyMessage(content: string) {
    if (!navigator.clipboard) {
      setMessage('Copying is not supported by this browser.');
      return;
    }
    try {
      await navigator.clipboard.writeText(content);
      setMessage('Message copied.');
    } catch (error) {
      setMessage(error instanceof Error ? `Could not copy message: ${error.message}` : 'Could not copy message.');
    }
  }

  async function handleMessageFile(event: ChangeEvent<HTMLInputElement>) {
    const files = [...(event.currentTarget.files ?? [])];
    event.currentTarget.value = '';
    for (const file of files) await sendAttachment(file);
  }

  function cancelAttachmentUpload() {
    attachmentAbortRef.current?.abort();
  }

  async function deleteListing(listing: Listing) {
    if (!db || listing.legacy) return;
    const { error } = await db.from('listings').delete().eq('id', listing.id);
    if (error) {
      setMessage(error.message);
      return;
    }
    setListings(current => current.filter(item => item.id !== listing.id));
    setMessage('Listing deleted.');
  }

  async function toggleCampaign(campaign: Campaign) {
    if (!db) return;
    const status = campaign.status === 'active' ? 'paused' : 'active';
    const { error } = await db.from('ad_campaigns').update({ status }).eq('id', campaign.id);
    if (error) {
      setMessage(error.message);
      return;
    }
    setCampaigns(current => current.map(item => item.id === campaign.id ? { ...item, status } : item));
  }

  async function deleteCampaign(campaign: Campaign) {
    if (!db) return;
    if (!window.confirm(`Delete campaign "${campaign.title}"?`)) return;
    const { error } = await db.from('ad_campaigns').delete().eq('id', campaign.id);
    if (error) {
      setMessage(error.message);
      return;
    }
    setCampaigns(current => current.filter(item => item.id !== campaign.id));
    setMessage('Campaign deleted.');
  }

  function openProfileField(field: string) {
    setSettingsActiveCategory('settings-profile');
    navigate('/settings');
    setSettingsDetailOpen(true);
    window.setTimeout(() => {
      const input = document.querySelector<HTMLInputElement>(`#settings-profile [name="${field}"]`);
      input?.scrollIntoView({ block: 'center' });
      input?.focus();
    }, 250);
  }

  async function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!db || !session) return;
    setProfileSaving(true);
    setMessage('');
    const form = new FormData(event.currentTarget);
    const displayName = String(form.get('name') ?? '').trim();
    if (!displayName || displayName.length > 60) {
      setMessage('Name must be between 1 and 60 characters.');
      setProfileSaving(false);
      return;
    }
    const linkUrls = form.getAll('link_url').map(value => String(value).trim());
    const linkTitles = form.getAll('link_title').map(value => String(value).trim());
    const filledLinks = linkUrls.map((url, index) => ({ url, title: linkTitles[index] ?? '' })).filter(link => link.url || link.title);
    const links: string[] = [];
    for (const link of filledLinks) {
      const url = toSafeUrl(link.url);
      if (!url) {
        setMessage('Enter a valid URL for every link, such as https://example.com.');
        setProfileSaving(false);
        return;
      }
      links.push(serializeProfileLink({ url, title: link.title }));
    }
    const linkLimit = profileLinkLimit(profile);
    if (links.length > linkLimit) {
      setMessage(linkLimit === 1 ? 'Only 1 link is allowed. Verified accounts can add up to 5.' : `You can add up to ${linkLimit} links.`);
      setProfileSaving(false);
      return;
    }
    const username = String(form.get('username') ?? '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      setMessage('Username must be 3–30 characters using lowercase letters, numbers or underscores.');
      setProfileSaving(false);
      return;
    }
    const oldAvatarBucket = storageBucketFromUrl(profile?.avatar_url ?? null);
    const oldAvatarPath = oldAvatarBucket ? storagePathFromPublicUrl(profile?.avatar_url ?? null, oldAvatarBucket) : null;
    const oldCoverBucket = storageBucketFromUrl(profile?.cover_url ?? null);
    const oldCoverPath = oldCoverBucket ? storagePathFromPublicUrl(profile?.cover_url ?? null, oldCoverBucket) : null;
    const uploadedPaths: { bucket: MediaBucket; path: string }[] = [];
    const uploadPhoto = async (fieldName: 'avatar' | 'cover', existingUrl: string | null) => {
      const file = form.get(fieldName);
      if (!(file instanceof File) || file.size === 0) return { url: existingUrl, error: '', replaced: false };
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) return { url: existingUrl, error: 'Profile photos must be JPG, PNG or WebP.', replaced: false };
      if (file.size > MAX_PROFILE_IMAGE_BYTES) return { url: existingUrl, error: 'Profile photos must be 10 MB or smaller.', replaced: false };
      try {
        const optimizedFile = await optimizePhotoForUpload(file, fieldName === 'avatar' ? 256 : 1600, fieldName === 'avatar');
        const bucket: MediaBucket = fieldName === 'avatar' ? 'avatars' : 'trelqo-media';
        const path = `${session.user.id}/profile/${fieldName}-${crypto.randomUUID()}-${sanitizeFileName(optimizedFile.name)}`;
        let deliveryPath = path;
        let deliveryBucket = bucket;
        if (fieldName === 'avatar') {
          try {
            const uploaded = await uploadResponsiveImage(db, bucket, path, optimizedFile, session.access_token, undefined, AVATAR_VARIANT_WIDTHS);
            uploadedPaths.push(...uploaded.paths.map(uploadPath => ({ bucket, path: uploadPath })));
            deliveryPath = uploaded.primaryPath;
          } catch (avatarBucketError) {
            const fallbackBucket: MediaBucket = 'trelqo-media';
            try {
              const uploaded = await uploadResponsiveImage(db, fallbackBucket, path, optimizedFile, session.access_token, undefined, AVATAR_VARIANT_WIDTHS);
              uploadedPaths.push(...uploaded.paths.map(uploadPath => ({ bucket: fallbackBucket, path: uploadPath })));
              deliveryPath = uploaded.primaryPath;
              deliveryBucket = fallbackBucket;
            } catch (fallbackError) {
              const primaryMessage = avatarBucketError instanceof Error ? avatarBucketError.message : 'Avatar storage upload failed.';
              const fallbackMessage = fallbackError instanceof Error ? fallbackError.message : 'Existing media storage upload failed.';
              throw new Error(`${primaryMessage} (profile media fallback failed: ${fallbackMessage})`);
            }
          }
        } else {
          await uploadStorageObject(db, bucket, path, optimizedFile, session.access_token);
          uploadedPaths.push({ bucket, path });
        }
        return { url: db.storage.from(deliveryBucket).getPublicUrl(deliveryPath).data.publicUrl, error: '', replaced: true };
      } catch (error) {
        return { url: existingUrl, error: error instanceof Error ? error.message : 'Profile photo upload failed.', replaced: false };
      }
    };
    const [avatarResult, coverResult] = await Promise.all([
      uploadPhoto('avatar', profile?.avatar_url ?? null),
      uploadPhoto('cover', profile?.cover_url ?? null),
    ]);
    const rollbackUploads = async () => {
      if (!uploadedPaths.length) return '';
      const results = await Promise.all(uploadedPaths.map(object => db.storage.from(object.bucket).remove([object.path])));
      const error = results.find(result => result.error)?.error;
      return error ? ` Photo cleanup failed: ${error.message}` : '';
    };
    if (avatarResult.error || coverResult.error) {
      const cleanupMessage = await rollbackUploads();
      setMessage(`${avatarResult.error || coverResult.error}${cleanupMessage}`);
      setProfileSaving(false);
      return;
    }

    const updated = {
      username,
      name: displayName,
      headline: String(form.get('headline') ?? '').trim(),
      bio: String(form.get('bio') ?? '').trim(),
      skills: String(form.get('skills') ?? '').trim(),
      location: String(form.get('location') ?? '').trim(),
      city: String(form.get('city') ?? '').trim(),
      avatar_url: avatarResult.url,
      cover_url: coverResult.url,
      website: '',
      instagram_url: '',
      linkedin_url: '',
      youtube_url: '',
      links,
      updated_at: new Date().toISOString(),
    };
    const { error } = await db.from('profiles').update(updated).eq('id', session.user.id).select('id').single();
    if (error) {
      const cleanupMessage = await rollbackUploads();
      const duplicateUsername = /profiles_username_lower_unique|duplicate key/i.test(error.message);
      setMessage(`${duplicateUsername ? 'That username is already taken.' : error.message}${cleanupMessage}`);
    } else {
      const savedProfile = { ...(profile ?? emptyProfile(session.user.id)), ...updated };
      setProfile(savedProfile);
      setProfilesById(current => ({ ...current, [session.user.id]: savedProfile }));
      setPosts(current => current.map(post => post.owner === session.user.id
        ? { ...post, owner_name: savedProfile.name, owner_avatar_url: savedProfile.avatar_url }
        : post));
      setListings(current => current.map(listing => listing.owner === session.user.id
        ? { ...listing, owner_name: savedProfile.name, owner_avatar_url: savedProfile.avatar_url }
        : listing));
      const obsoletePaths = [
        ...(avatarResult.replaced && oldAvatarBucket && oldAvatarPath ? [{ bucket: oldAvatarBucket, path: oldAvatarPath }] : []),
        ...(coverResult.replaced && oldCoverBucket && oldCoverPath ? [{ bucket: oldCoverBucket, path: oldCoverPath }] : []),
      ];
      if (obsoletePaths.length) {
        void Promise.all(obsoletePaths.map(object => db.storage.from(object.bucket).remove([object.path])));
      }
      setMessage('Profile saved.');
      try {
        saveDeviceAccount({
          id: savedProfile.id,
          name: savedProfile.name,
          username: savedProfile.username,
          avatar_url: savedProfile.avatar_url,
        });
      } catch (storageError) {
        setMessage(storageError instanceof Error ? `Profile saved, but device account details could not be updated: ${storageError.message}` : 'Profile saved, but device account details could not be updated.');
      }
    }
    setProfileSaving(false);
  }

  function navigate(path: string) {
    const nextUrl = new URL(window.location.href);
    const isAdminRoute = ['/admin/login', '/admin/dashboard'].includes(path);
    if (isAdminRoute) {
      nextUrl.pathname = `${path}/`;
      nextUrl.searchParams.delete('view');
    } else {
      nextUrl.pathname = '/';
      if (path === '/') nextUrl.searchParams.delete('view');
      else nextUrl.searchParams.set('view', path);
    }
    nextUrl.searchParams.delete('user');
    nextUrl.searchParams.delete('reel');
    nextUrl.searchParams.delete('reelTime');
    nextUrl.searchParams.delete('post');
    nextUrl.hash = '';
    window.history.pushState({}, '', nextUrl);
    setCurrentPath(path);
    setSettingsDetailOpen(false);
    setProfileFromReels(false);
    setSidebarCreateOpen(false);
    setProfileTargetId(path === '/profile' ? session?.user.id ?? '' : '');
    setReelTargetId('');
    setProfileTab('posts');
    setProfilePostId('');
    setMessage('');
    setMenuOpen(false);
    setAccountMenuOpen(false);
    setSidebarOpen(false);
    setMobileChatOpen(false);
  }

  function submitGlobalSearch(value: string) {
    const term = value.trim().slice(0, 80);
    if (!term) return;
    setSearch(term);
    setRecentSearches(current => [term, ...current.filter(item => item.toLowerCase() !== term.toLowerCase())].slice(0, 10));
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('view', '/search');
    nextUrl.searchParams.set('q', term);
    for (const key of ['user', 'reel', 'reelTime', 'post']) nextUrl.searchParams.delete(key);
    window.history.pushState({}, '', nextUrl);
    setCurrentPath('/search');
    setSearchOpen(false);
    setSidebarOpen(false);
    setMobileChatOpen(false);
    setProfileTargetId('');
    setProfilePostId('');
    setMessage('');
  }

  function openSearchReel(post: Post) {
    setSearchResultReelPost(post);
    openReel(post.id);
  }

  function openSidebarSearch() {
    setSidebarOpen(false);
    setSidebarCreateOpen(false);
    setSearchOpen(true);
    window.setTimeout(() => searchInputRef.current?.focus(), 0);
  }

  function openSidebarCreate(kind: CreateKind) {
    setSidebarOpen(false);
    setSidebarCreateOpen(false);
    if (kind === 'job') navigate('/jobs');
    else setCreateKind(kind);
  }

  function openJobFromReel(jobId: string) {
    setJobTargetId(jobId);
    navigate('/jobs');
  }

  function openMarketplaceOrderConversation(conversationId: string, status: 'accepted' | 'pending') {
    if (!session) return;
    navigate('/messages');
    setInboxTab(status === 'pending' ? 'requests' : 'messages');
    setActiveConversation(conversationId);
    setMessages([]);
    setMessagesReady(false);
    setMobileChatOpen(true);
    void loadWorkspace(session.user.id);
  }

  function openReel(postId: string) {
    const source = posts.find(post => post.id === postId);
    if (source) {
      setReelPosts(current => [source, ...current.filter(post => post.id !== postId)]);
      reelPostsRef.current = [source, ...reelPostsRef.current.filter(post => post.id !== postId)];
    }
    setReelMode('forYou');
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('view', '/reels');
    nextUrl.searchParams.set('reel', postId);
    nextUrl.searchParams.delete('user');
    nextUrl.searchParams.delete('reelTime');
    window.history.pushState({}, '', nextUrl);
    setCurrentPath('/reels');
    setReelTargetId(postId);
    setProfileTargetId('');
    setMessage('');
    setMenuOpen(false);
    setAccountMenuOpen(false);
    setSidebarOpen(false);
  }

  async function deleteStory(storyId: string) {
    if (!db || !session?.user.id || !window.confirm('Delete this story?')) return;
    const { data, error } = await db.from('stories').delete().eq('id', storyId).eq('owner', session.user.id).select('id');
    if (error || !data?.length) {
      window.alert(`Story could not be deleted${error ? `: ${error.message}` : '.'}`);
      return;
    }
    setStoryViewerIndex(-1);
    setStories(current => current.filter(story => story.id !== storyId));
  }

  function openSharedStoryReel(postId: string) {
    setStoryViewerIndex(-1);
    navigate('/reels');
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('reel', postId);
    window.history.replaceState({}, '', nextUrl);
    setReelTargetId(postId);
    setReelResumeTime(0);
  }

  function openProfile(profileId: string) {
    setProfileFromReels(false);
    if (profileId !== session?.user.id) void recordRecommendationEvent(null, 'profile_visit', 0, 0, profileId);
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('view', '/profile');
    if (profileId === session?.user.id) nextUrl.searchParams.delete('user');
    else nextUrl.searchParams.set('user', profileId);
    nextUrl.searchParams.delete('reel');
    nextUrl.searchParams.delete('reelTime');
    window.history.pushState({}, '', nextUrl);
    setCurrentPath('/profile');
    setProfileTargetId(profileId);
    setReelTargetId('');
    setProfileTab('posts');
    setProfilePostId('');
    setMessage('');
    setMenuOpen(false);
    setAccountMenuOpen(false);
    setSidebarOpen(false);
  }

  function openProfileFromReel(profileId: string, reelId: string, playbackTime: number) {
    if (profileId !== session?.user.id) void recordRecommendationEvent(null, 'profile_visit', 0, 0, profileId);
    const reelUrl = new URL(window.location.href);
    reelUrl.searchParams.set('view', '/reels');
    reelUrl.searchParams.set('reel', reelId);
    reelUrl.searchParams.set('reelTime', String(Math.max(0, playbackTime)));
    window.history.replaceState({}, '', reelUrl);
    const profileUrl = new URL(reelUrl);
    profileUrl.searchParams.set('view', '/profile');
    if (profileId === session?.user.id) profileUrl.searchParams.delete('user');
    else profileUrl.searchParams.set('user', profileId);
    profileUrl.searchParams.delete('reel');
    profileUrl.searchParams.delete('reelTime');
    window.history.pushState({}, '', profileUrl);
    setCurrentPath('/profile');
    setProfileTargetId(profileId);
    setReelTargetId(reelId);
    setReelResumeTime(Math.max(0, playbackTime));
    setProfileFromReels(true);
    setProfileTab('posts');
    setProfilePostId('');
    setMessage('');
    setMenuOpen(false);
    setAccountMenuOpen(false);
    setSidebarOpen(false);
  }

  function returnToReelFromProfile() {
    if (profileFromReels) window.history.back();
  }

  function handleProfileSwipeStart(event: ReactTouchEvent<HTMLElement>) {
    if (!profileFromReels) return;
    const target = event.target as HTMLElement;
    if (target.closest('button,input,select,textarea,a,.modal,.profile-post-dialog')) {
      profileSwipeStart.current = null;
      return;
    }
    const touch = event.changedTouches[0];
    profileSwipeStart.current = touch ? { x: touch.clientX, y: touch.clientY } : null;
  }

  function handleProfileSwipeEnd(event: ReactTouchEvent<HTMLElement>) {
    if (!profileFromReels || !profileSwipeStart.current) return;
    const touch = event.changedTouches[0];
    const start = profileSwipeStart.current;
    profileSwipeStart.current = null;
    if (!touch) return;
    const dx = touch.clientX - start.x;
    const dy = touch.clientY - start.y;
    if (dx > 80 && dx > Math.abs(dy) * 1.35) returnToReelFromProfile();
  }

  function handleProfileMouseSwipe(event: ReactMouseEvent<HTMLElement>, phase: 'start' | 'end') {
    if (!profileFromReels || event.button !== 0) return;
    if (phase === 'start') {
      const target = event.target as HTMLElement;
      profileMouseSwipeStart.current = target.closest('button,input,select,textarea,a,.modal,.profile-post-dialog')
        ? null : { x: event.clientX, y: event.clientY };
      return;
    }
    const start = profileMouseSwipeStart.current;
    profileMouseSwipeStart.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (dx > 90 && dx > Math.abs(dy) * 1.4) returnToReelFromProfile();
  }

  function listingCard(listing: Listing) {
    const currentAction = listing.kind === 'job' ? 'apply' : listing.kind === 'event' ? 'attend' : 'join';

  return (
      <ListingCard
        key={listing.id}
        listing={listing}
        saved={savedItems.has(`listing:${listing.id}`)}
        action={listingActions[`${listing.id}:${currentAction}`] ?? null}
        isOwner={listing.owner === session?.user.id}
        onSave={() => void toggleSaved('listing', listing.id, listing.legacy)}
        onAction={action => void toggleListingAction(listing, action)}
        onContact={() => void startConversation(listing.owner, listing.legacy ? null : listing.id)}
        onDelete={() => void deleteListing(listing)}
        onProfile={openProfile}
      />
    );
  }

  useEffect(() => {
    if (!db || !session || !profilePostId) return;
    let active = true;
    void db.from('posts').select('*').eq('id', profilePostId).maybeSingle().then(async ({ data, error }) => {
      if (!active) return;
      if (error) { setMessage(`Post could not be opened: ${error.message}`); return; }
      if (!data) { setMessage('This post is unavailable or you do not have permission to view it.'); return; }
      try {
        const [post] = await enrichPostRows([data as Post]);
        if (active) setPosts(current => [post, ...current.filter(item => item.id !== post.id)]);
      } catch (reason) { if (active) setMessage(`Post could not be opened: ${reason instanceof Error ? reason.message : String(reason)}`); }
    });
    return () => { active = false; };
  }, [profilePostId, session?.user.id]);

  if (!url || !key || !db) {
    return <main className="setup-page"><div className="auth-card"><Brand /><h1>Connect Supabase</h1><p>Add <code>NEXT_PUBLIC_SUPABASE_URL</code> and <code>NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY</code> to <code>.env.local</code>, then restart the dev server.</p></div></main>;
  }

  if (!authReady) return <main className="setup-page"><div className="auth-card"><Brand /><p className="muted">Loading your workspace…</p></div></main>;

  if (mfaCheckPending) return <main className="setup-page"><div className="auth-card"><Brand /><p className="muted">Checking account security…</p></div></main>;

  if (mfaRequired && session) return <main className="setup-page"><div className="auth-card"><Brand /><p className="eyebrow">ACCOUNT SECURITY</p><h1>Verify it’s you</h1><p className="muted">Enter a current authenticator code{mfaFactorType === 'recovery_code' ? ' or a one-time recovery code' : ''} to finish signing in.</p><AppForm className="stack" onSubmit={event => void verifyLoginMfa(event)}><label className="field-label">{mfaFactorType === 'recovery_code' ? 'Authenticator or recovery code' : 'Authenticator code'}<FormInput autoFocus autoComplete="one-time-code" inputMode="numeric" value={mfaCode} onChange={event => setMfaCode(event.target.value)} required /></label><button className="button button-full" disabled={mfaBusy || !mfaCode.trim()}>{mfaBusy ? 'Verifying…' : 'Verify and continue'}</button></AppForm>{mfaRecoveryFactorId && mfaFactorType === 'totp' && <button className="text-button self-start" type="button" disabled={mfaBusy} onClick={() => { setMfaFactorId(mfaRecoveryFactorId); setMfaFactorType('recovery_code'); setMfaCode(''); setMfaError(''); }}>Use a recovery code</button>}{mfaFactorType === 'recovery_code' && mfaTotpFactorId && <button className="text-button self-start" type="button" disabled={mfaBusy} onClick={() => { setMfaFactorId(mfaTotpFactorId); setMfaFactorType('totp'); setMfaCode(''); setMfaError(''); }}>Use authenticator app instead</button>}{mfaError && <p className="status-message" role="alert">{mfaError}</p>}<button className="text-button self-start" disabled={mfaBusy} onClick={() => void db.auth.signOut()}>{mfaBusy ? 'Please wait…' : 'Cancel and log out'}</button></div></main>;

  if (passwordRecovery && session) {

  return (
      <main className="setup-page">
        <div className="auth-card">
          <Brand />
          <div><p className="eyebrow">ACCOUNT SECURITY</p><h1>Set a new password</h1><p className="muted">Choose a password with at least 8 characters.</p></div>
          <AppForm className="stack" onSubmit={updateRecoveredPassword}>
            <label className="field-label">New password<FormInput type="password" value={password} onChange={event => setPassword(event.target.value)} required minLength={8} autoComplete="new-password" /></label>
            <button className="button button-full" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>
          </AppForm>
          <p role="status" className="status-message">{message}</p>
        </div>
      </main>
    );
  }

  if (!session) {

  return (
      <main className="setup-page">
        <div className="auth-card">
          <Brand />
          <div><p className="eyebrow">Connect. Discover. Grow.</p><h1>{signingUp ? 'Join the community' : 'Welcome back'}</h1><p className="muted">A home for people building businesses, finding work and sharing opportunities.</p></div>
          <AppForm className="stack" onSubmit={submitAuth}>
            {signingUp && <label className="field-label">Name<FormInput value={name} onChange={event => setName(event.target.value)} required maxLength={60} autoComplete="name" /></label>}
            <label className="field-label">Email<FormInput type="email" value={email} onChange={event => setEmail(event.target.value)} required autoComplete="email" /></label>
            <label className="field-label">Password<FormInput type="password" value={password} onChange={event => setPassword(event.target.value)} required minLength={8} autoComplete={signingUp ? 'new-password' : 'current-password'} /></label>
            <button className="button button-full" disabled={busy}>{busy ? 'Please wait…' : signingUp ? 'Create account' : 'Log in'}</button>
          </AppForm>
          {!signingUp && <button className="text-button self-start" onClick={() => void requestPasswordReset()} disabled={busy}>Forgot password?</button>}
          <button className="button button-outline button-full" onClick={() => void signInWithGoogle()} disabled={busy}>Continue with Google</button>
          {unconfirmedEmail && <button className="text-button" onClick={() => void resendConfirmation()} disabled={busy}>{busy ? 'Sending…' : 'Resend confirmation email'}</button>}
          <p role="status" className="status-message">{message}</p>
          <p className="muted small">{signingUp ? 'Already have an account?' : 'New to Qlipzagram?'} <button className="link-button" onClick={() => { setSigningUp(!signingUp); setMessage(''); setUnconfirmedEmail(''); }}>{signingUp ? 'Log in' : 'Create an account'}</button></p>
          <p className="muted tiny">Email confirmation is required. Open the link sent to your inbox before logging in.</p>
        </div>
      </main>
    );
  }

  const filteredPosts = searchedPosts;
  const homeTrendingPosts = [...filteredPosts].sort((left, right) => {
    const score = (post: Post) => post.like_count * 2 + (commentCounts[post.id] ?? 0) * 3
      + postReposts.filter(repost => repost.post_id === post.id).length * 4 + Number(post.view_count || 0);
    return score(right) - score(left) || right.created_at.localeCompare(left.created_at);
  });
  const visibleFeedPosts = currentPath === '/'
    ? homeFeedMode === 'following'
      ? homeFollowingPosts.filter(post => !search.trim() || `${post.content} ${post.owner_name}`.toLowerCase().includes(search.trim().toLowerCase()))
      : homeFeedMode === 'trending' ? homeTrendingPosts : filteredPosts
    : currentPath === '/explore'
    ? (exploreFeedMode === 'following'
      ? filteredPosts.filter(post => following.has(post.owner))
      : exploreFeedMode === 'trending'
        ? [...filteredPosts].sort((left, right) => right.like_count + right.view_count - left.like_count - left.view_count)
        : filteredPosts)
    : filteredPosts;
  const filteredListings = searchedListings;
  const products = filteredListings.filter(item => item.kind === 'product');
  const services = filteredListings.filter(item => item.kind === 'service');
  const jobs = filteredListings.filter(item => item.kind === 'job');
  const communities = filteredListings.filter(item => item.kind === 'community');
  const businesses = filteredListings.filter(item => item.kind === 'business' && item.owner === session.user.id);
  const selectedConversation = conversations.find(item => item.id === activeConversation);
  const getChatName = (userId: string, fallback: string) => conversationNicknames.find(item => item.setter_user_id === session.user.id && item.target_user_id === userId)?.nickname ?? fallback;
  const activeChatSettings = conversationUserSettings[activeConversation] ?? { muted_messages: false, muted_calls: false, theme: 'default', cleared_at: null, hidden_at: null };
  const conversationQuery = normalizeSearchText(conversationSearch);
  const conversationSearchWords = conversationQuery.split(/\s+/).filter(Boolean);
  const visibleConversations = conversations.filter(conversation => {
    const matchesTab = inboxTab === 'requests'
      ? conversation.status === 'pending'
      : inboxTab === 'groups'
        ? conversation.status === 'accepted' && conversation.is_group
        : inboxTab === 'messages'
          ? conversation.status === 'accepted'
          : false;
    const searchableConversation = normalizeSearchText(
      `${conversation.other_name} ${conversation.other_username} ${conversation.title} ${conversation.last_message}`,
    );
    const matchesSearch = conversationSearchWords.every(word => searchableConversation.includes(word))
      || conversationMessageMatchIds.has(conversation.id);
    return matchesTab && matchesSearch;
  });
  const unreadConversationCount = conversations.reduce((total, conversation) => total + conversation.unread_count, 0);

  async function toggleMessagesAccountSwitcher() {
    if (!session) return;
    if (messagesAccountSwitcherOpen) {
      setMessagesAccountSwitcherOpen(false);
      return;
    }
    setMessagesAccountSwitcherOpen(true);
    const requestId = ++messagesAccountCountRequest.current;
    setMessagesAccountCountsLoading(true);
    const counts = await Promise.all(deviceAccounts.map(async account => {
      if (account.id === session.user.id) return [account.id, unreadConversationCount] as const;
      try {
        const accountClient = getAccountAuthClient(account.id);
        const { data: sessionData, error: sessionError } = await accountClient.auth.getSession();
        if (sessionError || sessionData.session?.user.id !== account.id) return null;
        const { data: members, error: membersError } = await accountClient.from('conversation_members')
          .select('conversation_id,last_read_at')
          .eq('user_id', account.id).neq('status', 'declined');
        if (membersError) return null;
        const rows = (members ?? []) as { conversation_id: string; last_read_at: string | null }[];
        if (!rows.length) return [account.id, 0] as const;
        const conversationIds = rows.map(row => row.conversation_id);
        const { data: settings, error: settingsError } = await accountClient.from('conversation_user_settings')
          .select('conversation_id,cleared_at').eq('user_id', account.id).in('conversation_id', conversationIds);
        if (settingsError) return null;
        const clearedByConversation = new Map(((settings ?? []) as { conversation_id: string; cleared_at: string | null }[])
          .map(item => [item.conversation_id, item.cleared_at]));
        const unreadResults = await Promise.all(rows.map(row => {
          const readAt = row.last_read_at ?? '1970-01-01T00:00:00.000Z';
          const clearedAt = clearedByConversation.get(row.conversation_id) ?? '1970-01-01T00:00:00.000Z';
          const since = readAt > clearedAt ? readAt : clearedAt;
          return accountClient.from('messages').select('id', { count: 'exact', head: true })
            .eq('conversation_id', row.conversation_id).neq('sender', account.id).gt('created_at', since);
        }));
        if (unreadResults.some(result => result.error)) return null;
        return [account.id, unreadResults.reduce((total, result) => total + (result.count ?? 0), 0)] as const;
      } catch {
        return null;
      }
    }));
    if (requestId === messagesAccountCountRequest.current) {
      setMessagesAccountUnreadCounts(Object.fromEntries(counts.filter((item): item is readonly [string, number] => Boolean(item))));
      setMessagesAccountCountsLoading(false);
    }
  }

  const floatingConversationRows = conversations.filter(conversation => normalizeSearchText(`${conversation.other_name} ${conversation.other_username} ${conversation.last_message}`).includes(normalizeSearchText(floatingMessagesSearch))).slice(0, 8);
  const messageRequestCount = conversations.filter(conversation => conversation.status === 'pending').length;
  const visibleMessages = (messageSearch.trim().length >= 2 ? messageSearchResults : messages).filter(item => !hiddenMessageIds.has(item.id));
  const otherConversationMembers = conversationMembers.filter(member => member.user_id !== session.user.id && member.status === 'accepted');
  const viewedProfileId = profileTargetId || session.user.id;
  const viewedProfile = profilesById[viewedProfileId] ?? (profile?.id === viewedProfileId ? profile : null);
  const viewingOwnProfile = viewedProfileId === session.user.id;
  const viewedCosmetics = profileCosmetics.userId === viewedProfileId ? profileCosmetics.keys : [];
  const viewedListings = listings.filter(listing => listing.owner === viewedProfileId);
  const viewedStats = profileStats[viewedProfileId] ?? { followers: 0, following: 0, posts: 0, reels: 0 };
  const profileGridPosts = profileItems;
  const selectedProfilePost = [...posts, ...profileItems, ...(searchResultPost ? [searchResultPost] : [])].find(post => post.id === profilePostId);
  const viewedProfileLinks = readProfileLinks(viewedProfile).slice(0, profileLinkLimit(viewedProfile));
  const storyOwnerIds = [...new Set(stories.map(story => story.owner))];
  const activeStory = stories[storyViewerIndex];

  const unreadNotificationCount = notifications.filter(n => !n.is_read).length + followRequests.length;
  const canSeeAdminLogin = isAdminEmail(session.user.email?.trim()) && Boolean(session.user.email_confirmed_at);
  const visibleNav = navigation.filter(item => item.path !== '/admin' || canSeeAdminLogin);

  return (
    <div className={`app-shell ${currentPath === '/messages' ? 'inbox-view-mode' : ''} ${currentPath === '/profile' ? 'profile-view-mode' : ''} ${currentPath === '/' ? 'home-view-mode' : ''} ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <ScreenTimeTracker db={db} userId={session.user.id} section={screenTimeSectionForPath(currentPath)} onActiveChange={setScreenTimeLiveStart} />
      <header className={searchOpen ? 'topbar search-expanded' : 'topbar'} ref={topbarRef}>
        <button className="mobile-menu icon-button" aria-label={sidebarOpen ? 'Close menu' : 'Open menu'} aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(open => !open)}><Icon name={sidebarOpen ? 'close' : 'menu'} /></button>
        <button className="brand-button" onClick={() => navigate('/')}><Brand /></button>
        <div className="global-search-wrap" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSearchOpen(false); }}>
          <button type="button" className="mobile-search-trigger" aria-label="Open search" onClick={() => { setSearchOpen(true); window.setTimeout(() => searchInputRef.current?.focus(), 0); }}><Icon name="search"/></button>
          <div className="global-search-entry">
            <label className="search-box"><span aria-hidden="true"><Icon name="search" /></span><FormInput ref={searchInputRef} value={search} onFocus={() => setSearchOpen(true)} onKeyDown={event => { if (event.key === 'Escape') setSearchOpen(false); if (event.key === 'Enter') { event.preventDefault(); submitGlobalSearch(search); } }} onChange={event => setSearch(event.target.value)} placeholder="Search people, posts, products, services…" aria-label="Search Qlipzagram" /><button type="button" className="global-search-submit" aria-label="Search" onMouseDown={event => event.preventDefault()} onClick={() => submitGlobalSearch(search)}><Icon name="arrow-right" size={17}/></button></label>
            {searchOpen && <button type="button" className="search-close" aria-label="Close search" onMouseDown={event => event.preventDefault()} onClick={() => { setSearchOpen(false); setSearch(''); }}><Icon name="close" /></button>}
          </div>
          {searchOpen && <div className="global-search-panel card" role="listbox" aria-label="Qlipzagram search results">
            {search.trim().length < 2 ? <><p className="global-search-hint">Search people, posts, reels, hashtags, communities, jobs and listings.</p>{recentSearches.length > 0 && <><p className="global-search-hint">Recent searches</p>{recentSearches.slice(0, 5).map(item => <button type="button" className="global-search-person" key={item} onMouseDown={event => event.preventDefault()} onClick={() => submitGlobalSearch(item)}><Icon name="search"/><span>{item}</span></button>)}<button type="button" className="text-button" onMouseDown={event => event.preventDefault()} onClick={() => setRecentSearches([])}>Clear recent searches</button></>}</> : <>
              <button type="button" className="global-search-person search-submit-suggestion" onMouseDown={event => event.preventDefault()} onClick={() => submitGlobalSearch(search)}><Icon name="search"/><span>Search all for “{search.trim()}”</span><small>Press Enter</small></button>
              <p className="global-search-hint">People</p>
              {searchPeopleLoading && <p className="muted small">Searching names and usernames…</p>}
              {searchPeopleError && <p className="status-message" role="status">People search failed: {searchPeopleError}</p>}
              {searchPeople.map(person => <button type="button" role="option" aria-selected="false" className="global-search-person" key={person.id} onMouseDown={event => event.preventDefault()} onClick={() => { setSearch(''); setSearchOpen(false); openProfile(person.id); }}>
                <Avatar name={person.name} src={person.avatar_url} />
                <span><strong>{person.name}</strong><small>@{person.username}</small></span>
              </button>)}
              <p className="global-search-hint search-catalog-heading">Products &amp; services{userCity ? ` · ${userCity}, ${userCountry}` : ''}</p>
              {!userCity && <div className="search-location-prompt"><span className="muted small">Allow location to search products for your area.</span><button type="button" className="button button-small" disabled={cityDetecting} onMouseDown={event => event.preventDefault()} onClick={() => void handleDetectCity()}>{cityDetecting ? 'Detecting…' : 'Use my location'}</button><button type="button" className="text-button" onMouseDown={event => event.preventDefault()} onClick={() => { setCatalogSearch(search); setSearchOpen(false); navigate('/marketplace'); }}>Set city manually</button></div>}
              {searchCatalogLoading && <p className="muted small">Searching products and services…</p>}
              {searchCatalogError && <p className="status-message" role="status">Catalog search failed: {searchCatalogError}</p>}
              {searchCatalogResults.map(item => <button type="button" role="option" aria-selected="false" className="global-search-catalog-result" key={`${item.kind}:${item.id}`} onMouseDown={event => event.preventDefault()} onClick={() => { setCatalogSearch(search); setSearch(''); setSearchOpen(false); navigate(item.kind === 'product' ? '/marketplace' : '/services'); }}>
                <span className="global-search-result-icon">{item.kind === 'product' ? '▧' : '✳'}</span><span><strong>{item.title}</strong><small>{item.subtitle}</small></span><span className="search-result-kind">{item.kind}</span>
              </button>)}
              {!searchPeopleLoading && !searchCatalogLoading && !searchPeopleError && !searchCatalogError && !searchPeople.length && !searchCatalogResults.length && <p className="muted small">No matching people, products or services found.</p>}
            </>}
          </div>}
        </div>
        <div className="top-actions">
          <button className="button button-outline button-small invite-button" onClick={() => void inviteFriends()}>↗ <span>Invite</span></button>
        <button type="button" className="icon-button top-message-button" aria-label="Open inbox" title="Inbox" onClick={() => navigate('/messages')}><Icon name="message" />{unreadConversationCount > 0 && <span className="top-action-badge">{unreadConversationCount}</span>}</button>
        <button type="button" className="icon-button top-notification-button" aria-label="Open notifications" title="Notifications" onClick={() => navigate('/notifications')}><Icon name="bell" />{unreadNotificationCount > 0 && <span className="top-action-badge">{unreadNotificationCount}</span>}</button>
          <button className="icon-button theme-button" aria-label="Toggle color theme" onClick={() => setDarkMode(!darkMode)}><Icon name={darkMode ? 'sun' : 'moon'} /></button>
          <button className="profile-trigger" aria-label="Open account menu" aria-expanded={accountMenuOpen} onClick={() => { setMenuOpen(false); setAccountMenuOpen(open => !open); }}><Avatar name={profile?.name ?? 'Member'} src={profile?.avatar_url} /></button>
        </div>
        {accountMenuOpen && <div className="account-menu card">
          <button type="button" className="account-menu-current" aria-label="Visit your profile" onClick={() => { setAccountMenuOpen(false); navigate('/profile'); }}><Avatar name={profile?.name ?? 'Member'} src={profile?.avatar_url} /><span><strong>{profile?.name ?? 'Your account'}</strong><small>@{profile?.username || 'member'} · Active</small></span></button>
          <button onClick={() => openAccountManager('login')}>Switch accounts{deviceAccounts.length ? ` (${deviceAccounts.length})` : ''}</button>
          <button onClick={() => openAccountManager('login')}>Add existing account</button>
          <button onClick={() => openAccountManager('create')}>Create new account</button>
          <button onClick={() => { setAccountMenuOpen(false); navigate('/settings'); }}>Settings</button>
          {canSeeAdminLogin && <button type="button" className="account-menu-admin" onClick={() => { setAccountMenuOpen(false); navigate(isAdmin ? '/admin/dashboard' : '/admin/login'); }}>{isAdmin ? 'Super Admin dashboard' : 'Admin login'}</button>}
          <button className="account-menu-danger" onClick={() => void signOut()}>Log out of this account</button>
          <button className="account-menu-danger" onClick={() => void removeDeviceAccount(session.user.id, true)}>Log out of all accounts</button>
        </div>}
      </header>

      <div className="workspace">
        <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
          <div className="sidebar-head">
            <button type="button" className="sidebar-brand" onClick={() => navigate('/')} aria-label="Qlipzagram home"><Brand /></button>
            <button type="button" className="sidebar-collapse-toggle" aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setSidebarCollapsed(value => !value)}><Icon name={sidebarCollapsed ? 'arrow-right' : 'arrow-left'} /></button>
          </div>
          <nav className="sidebar-nav" aria-label="Main navigation">
            {sidebarGroups.map(group => {
              const groupItems = group.items.filter(item => item.path !== '/admin' || canSeeAdminLogin);
              return groupItems.length ? <div className="sidebar-nav-group" key={group.title}>
                <p className="sidebar-group-label">{group.title}</p>
                {groupItems.map(item => {
                  const active = item.path ? currentPath === item.path && item.label !== 'Content preferences' : (item.action === 'search' && searchOpen) || (item.action === 'more' && sidebarMoreOpen);
                  const click = () => {
                    if (item.path) { setSidebarOpen(false); navigate(item.path); }
                    else if (item.action === 'search') openSidebarSearch();
                    else if (item.action === 'create') { if (sidebarCollapsed) setSidebarCollapsed(false); setSidebarCreateOpen(open => !open); setMenuOpen(false); }
                    else if (item.action === 'more') { setSidebarMoreOpen(open => !open); setSidebarCreateOpen(false); }
                    else if (item.action === 'upload-post') openSidebarCreate('post');
                    else if (item.action === 'upload-reel') openSidebarCreate('post');
                    else if (item.action === 'story') openSidebarCreate('story');
                  };
                  const navKey = `${item.label}:${item.path ?? item.action}`;
                  const navButton = <button key={navKey} type="button" title={sidebarCollapsed ? item.label : undefined} aria-label={item.label} className={`nav-link ${active ? 'nav-active' : ''} ${item.action === 'create' ? 'nav-link-create' : ''} ${['/reels', '/communities'].includes(item.path ?? '') ? 'mobile-sidebar-hidden' : ''}`} onClick={click}>
                    <span className="nav-icon"><Icon name={item.icon} /></span><span className="nav-label">{item.label}</span>
                    {item.path === '/messages' && unreadConversationCount > 0 && <span className="unread-badge">{unreadConversationCount}</span>}
                    {item.path === '/notifications' && unreadNotificationCount > 0 && <span className="unread-badge">{unreadNotificationCount}</span>}
                  </button>;
                  return sidebarCollapsed ? <Tooltip key={navKey} label={item.label}>{navButton}</Tooltip> : navButton;
                })}
                {group.title === 'MAIN' && sidebarCreateOpen && <div className="sidebar-create-menu" aria-label="Create menu">
                  <button type="button" onClick={() => openSidebarCreate('post')}><Icon name="plus" /><span>Create post</span></button>
                  <button type="button" onClick={() => openSidebarCreate('post')}><Icon name="clapperboard" /><span>Upload reel / video</span></button>
                  <button type="button" onClick={() => openSidebarCreate('story')}><Icon name="camera" /><span>Create story</span></button>
                  <button type="button" onClick={() => { setSidebarCreateOpen(false); setSidebarOpen(false); setTextOpen(true); }}><Icon name="message" /><span>Text post</span></button>
                  {createOptions.filter(option => !['post', 'story'].includes(option.kind)).map(option => <button type="button" key={option.kind} onClick={() => openSidebarCreate(option.kind)}><Icon name={option.kind === 'job' ? 'briefcase' : option.kind === 'service' ? 'life-buoy' : option.kind === 'product' ? 'shopping-bag' : 'plus'} /><span>{option.label}</span></button>)}
                </div>}
              </div> : null;
            })}
          </nav>
          {sidebarMoreOpen && <div className="sidebar-more-menu card" role="menu" aria-label="More navigation options">
            <button type="button" role="menuitem" onClick={() => { setSidebarMoreOpen(false); navigate('/settings'); }}><Icon name="settings"/><span>Settings</span></button>
            <button type="button" role="menuitem" onClick={() => { setSidebarMoreOpen(false); navigate('/saved'); }}><Icon name="bookmark"/><span>Saved</span></button>
            <button type="button" role="menuitem" onClick={() => { setSidebarMoreOpen(false); setSettingsActiveCategory('settings-screen-time'); navigate('/settings'); setSettingsDetailOpen(true); }}><Icon name="trophy"/><span>Your activity · Screen time</span></button>
            <button type="button" role="menuitem" onClick={() => { setSidebarMoreOpen(false); openAccountManager('login'); }}><Icon name="users"/><span>Switch accounts</span></button>
            <button type="button" role="menuitem" onClick={() => { setSidebarMoreOpen(false); setDarkMode(value => !value); }}><Icon name={darkMode ? 'sun' : 'moon'}/><span>Theme: {darkMode ? 'Dark' : 'Light'}</span></button>
            <button type="button" role="menuitem" onClick={() => { setSidebarMoreOpen(false); navigate('/support'); }}><Icon name="life-buoy"/><span>Report a problem / Help</span></button>
            <button type="button" role="menuitem" onClick={() => { setSidebarMoreOpen(false); void signOut(); }}><Icon name="close"/><span>Log out</span></button>
          </div>}
          <div className="sidebar-footer">
            <button className="sidebar-profile" title={sidebarCollapsed ? profile?.name ?? 'My profile' : undefined} aria-label="Open your profile" onClick={() => { setSidebarOpen(false); navigate('/profile'); }}>
              <Avatar name={profile?.name ?? 'Member'} src={profile?.avatar_url} />
              <span className="grow"><strong>{profile?.name ?? 'Your profile'}</strong><span className="muted small">{profile?.headline || 'Edit your profile'}</span></span>
            </button>
          </div>
        </aside>
        {sidebarOpen && <MobileDrawer
          name={profile?.name ?? 'Account'} username={profile?.username ?? ''}
          avatar={<Avatar name={profile?.name ?? 'Account'} src={profile?.avatar_url} />}
          badge={profile ? <VerifiedMark badge={profile.verification_badge} rewardBadge={profile.reward_badge} /> : null}
          unreadNotifications={unreadNotificationCount} unreadMessages={unreadConversationCount}
          onNavigate={navigate} onLogout={() => void signOut()} onClose={() => setSidebarOpen(false)}
          adminTile={canSeeAdminLogin ? { path: isAdmin ? '/admin/dashboard' : '/admin/login', label: isAdmin ? 'Super Admin dashboard' : 'Admin login' } : null} />}
        {sidebarOpen && <button type="button" className="sidebar-scrim" aria-label="Close navigation menu" onClick={() => setSidebarOpen(false)} />}

        <main className="main-content" key={currentPath}>
          <div className="page-heading">
            <div><p className="eyebrow">Qlipzagram</p><h1>{currentSection}</h1></div>
          </div>
          {message && !createKind && <p role="status" className="status-message">{message}</p>}
          {loading && <p className="muted loading-message">Syncing your workspace…</p>}
          {loading && currentPath === '/' && posts.length === 0 && <div className="feed-initial-skeleton" role="status" aria-label="Loading home feed">
            {[0, 1, 2].map(item => <article className="feed-skeleton-card" key={item} aria-hidden="true"><div className="feed-skeleton-author"><span/><i/><i/></div><div className="feed-skeleton-copy"/><div className="feed-skeleton-media"/><div className="feed-skeleton-actions"/></article>)}
          </div>}

          {currentPath === '/leaderboard' ? (
            <GlobalLeaderboard db={db} currentUserId={session.user.id} following={following} onProfile={openProfile} onFollow={id => void toggleFollow(id)} />
          ) : currentPath === '/rewards' ? (
            <RewardsHub db={db} userId={session.user.id} onOpenProfile={openProfile} />
          ) : currentPath === '/verified' ? (
            <VerificationHub db={db} userId={session.user.id} name={profile?.name ?? ''} username={profile?.username ?? ''} />
          ) : currentPath === '/analytics' ? (
            <CreatorAnalytics db={db} userId={session.user.id}
              onEditContent={post => {
                setEditingPost({ ...post, owner_name: profile?.name ?? 'Member', owner_username: profile?.username, owner_avatar_url: profile?.avatar_url ?? null });
                setPostDraftToEdit(null);
                setPostEditorStep(1);
                setCreateKind('post');
              }}
              onOpenContent={post => {
                if (post.media_type === 'video') {
                  openReel(post.id);
                  return;
                }
                setSearchResultPost({ ...post, owner_name: profile?.name ?? 'Member', owner_username: profile?.username, owner_avatar_url: profile?.avatar_url ?? null });
                setProfilePostId(post.id);
              }}
              onDeleteContent={post => deletePost({ ...post, owner_name: profile?.name ?? 'Member', owner_username: profile?.username, owner_avatar_url: profile?.avatar_url ?? null })} />
          ) : currentPath === '/support' ? (
            <SupportCenter db={db} userId={session.user.id} isAdmin={isAdmin} />
          ) : currentPath === '/search' ? (
            <SearchResultsSection
              db={db} query={search} currentUserId={session.user.id} blockedUserIds={searchBlockedUserIds}
              recentSearches={recentSearches} onClearHistory={() => setRecentSearches([])} onSearch={submitGlobalSearch}
              likedPosts={likedPosts} savedItems={savedItems} following={following} pendingFollowTargets={pendingFollowTargets}
              comments={comments} commentCounts={commentCounts} commentsLoaded={commentsLoaded} commentsLoading={commentsLoading} commentsHaveMore={commentsHaveMore}
              onLoadComments={(id, reset) => void loadPostComments(id, reset)} onLike={post => void toggleLike(post)} onSave={id => void toggleSaved('post', id)} onFollow={id => void toggleFollow(id)}
              onComment={(id, content, parentId) => addComment(id, content, parentId)} onDeleteComment={(id, commentId) => void deleteComment(id, commentId)} onEditComment={editComment} onDeletePost={post => void deletePost(post)}
              onOpenProfile={openProfile} onOpenPost={post => { setSearchResultPost(post); setProfilePostId(post.id); }} onOpenReel={openSearchReel}
              onShare={post => void shareReel(post)} onReport={post => void reportEntity('post', post.id, post.owner)}
              onOpenProduct={product => { setCatalogSearch(product.name); setSearchResultProductId(product.id); navigate('/marketplace'); }} onOpenService={service => { setCatalogSearch(service.title); setSearchResultServiceId(service.id); navigate('/notifications'); }}
              onOpenJob={job => { setJobTargetId(job.id); navigate('/jobs'); }} onOpenCommunity={community => { setCatalogSearch(community.title); navigate('/communities'); }} onHashtag={tag => submitGlobalSearch(`#${tag}`)} enrichPosts={enrichPostRows}
            />
          ) : currentPath === '/reels' ? (
            <ReelsViewer onHashtag={tag => searchForHashtag(tag, true)}
              onDownloadVideo={(post, source) => { void downloadVideoPost(post, source); }}
              posts={searchResultReelPost && !reelPosts.some(post => post.id === searchResultReelPost.id) ? [...reelPosts, searchResultReelPost] : reelPosts}
              promotedJobs={reelJobs}
              sponsoredAds={sponsoredAds}
              onOpenJob={openJobFromReel}
              onFeedback={(post, feedback, hashtag) => void applyReelFeedback(post, feedback, hashtag)}
              onTrack={(postId, event, watchMs, completionPct, eventContext) => void recordRecommendationEvent(postId, event, watchMs, completionPct, eventContext)}
              onResetPreferences={() => void resetReelPreferences()}
              comments={comments}
              likedPosts={likedPosts}
              savedItems={savedItems}
              following={following}
              pendingFollowTargets={pendingFollowTargets}
              reposts={postReposts}
              currentUserId={session.user.id}
              startPostId={reelTargetId}
              message={message}
              commentCounts={commentCounts}
              commentsLoaded={commentsLoaded}
              commentsLoading={commentsLoading}
              commentsHaveMore={commentsHaveMore}
              onLoadComments={(postId, reset) => void loadPostComments(postId, reset)}
              reelMode={reelMode}
              recommendationError={recommendationError}
              hasMoreReels={hasMoreReels}
              loadingMoreReels={loadingMoreReels}
              onReelModeChange={changeReelMode}
              onLoadMoreReels={loadMoreReels}
              onClose={() => { setSearchResultReelPost(null); navigate('/'); }}
              onLike={toggleLike}
              onSave={postId => void toggleSaved('post', postId)}
              onFollow={userId => void toggleFollow(userId)}
              onRepost={postId => void toggleRepost(postId)}
              onShare={post => void shareReel(post)}
              onComment={addComment}
              onDeleteComment={(postId, commentId) => void deleteComment(postId, commentId)}
              onProfile={openProfileFromReel}
              onView={recordReelView}
              onError={reportReelError}
              onReport={post => void reportEntity(post.media_type === 'video' ? 'reel' : 'post', post.id, post.owner)}
              onReportAdvertiser={userId => void reportEntity('user', userId, userId)}
              onCopyLink={copyReelLink}
              onMessage={setMessage}
              onOpenContentPreferences={() => { setSettingsActiveCategory('settings-content'); navigate('/settings'); setSettingsDetailOpen(true); }}
              onOpenPost={post => { setSearchResultPost(post); setProfilePostId(post.id); }}
              onShareToStory={post => { setStoryReelPost(post); setCreateKind('story'); setMessage(''); }}
              onBlock={userId => void blockUser(userId)}
              isAdmin={isAdmin}
              startTime={reelResumeTime}
            />
          ) : currentPath === '/profile' ? (
            <section className={`profile-page stack ${profileFromReels ? 'profile-from-reels' : ''}`} onTouchStart={handleProfileSwipeStart} onTouchEnd={handleProfileSwipeEnd} onMouseDown={event => handleProfileMouseSwipe(event, 'start')} onMouseUp={event => handleProfileMouseSwipe(event, 'end')}>
              {viewedProfile && <ProfileCompletion db={db} userId={viewedProfile.id} own={viewingOwnProfile} profile={viewedProfile} onEdit={openProfileField} />}
              {profileFromReels && <button type="button" className="return-to-reel-button" onClick={returnToReelFromProfile} aria-label="Back to the reel">← Back to reel</button>}
              {viewedProfile ? (
                <>
                  <article className={`card public-profile tt-profile ${viewedCosmetics.includes('profile_background_options') ? 'reward-background' : ''} ${viewedCosmetics.includes('profile_banner') ? 'reward-banner' : ''} ${viewedCosmetics.includes('profile_personalization') ? 'reward-personalized' : ''}`}>
                    {viewedProfile.cover_url && <div className="tt-cover profile-cover has-cover"><SignedImage src={viewedProfile.cover_url} alt="" /></div>}
                    <div className="tt-avatar"><Avatar name={viewedProfile.name} src={viewedProfile.avatar_url} size="large" className={viewedCosmetics.includes('animated_border') ? 'reward-animated-border' : viewedCosmetics.includes('profile_frame') ? 'reward-profile-frame-active' : ''} /></div>
                    <h2 className={`tt-name profile-verified-name ${viewedCosmetics.includes('neon_username') ? 'reward-neon-name' : ''}`}>{viewedProfile.name} <VerifiedMark badge={viewedProfile.verification_badge} rewardBadge={viewedProfile.reward_badge} />{viewedCosmetics.includes('profile_decoration') && <span className="reward-decoration" aria-label="Profile decoration reward">✦</span>}</h2>
                    <p className="tt-handle">@{viewedProfile.username}</p>
                    {viewingOwnProfile && viewedProfile.is_private && <span className="account-privacy-pill">Private account</span>}
                    <div className="tt-stats">
                      <span><strong>{viewedStats.posts}</strong><small>posts</small></span>
                      <button type="button" onClick={() => void showConnections('followers', viewedProfile.id)}><strong>{viewedStats.followers}</strong><small>followers</small></button>
                      <button type="button" onClick={() => void showConnections('following', viewedProfile.id)}><strong>{viewedStats.following}</strong><small>following</small></button>
                      <TotalLikes db={db} userId={viewedProfile.id} />
                    </div>
                    <div className="tt-card">
                      <div>
                        <div><h3>{viewedProfileLinks.length > 1 ? 'Links' : 'Website'}</h3>{viewedProfileLinks.length ? <ProfileLinksView key={viewedProfile.id} links={viewedProfileLinks} /> : <p className="muted">No link yet</p>}</div>
                        <ProfileCategory db={db} userId={viewedProfile.id} />
                      </div>
                      <div>
                        <div><h3>Description</h3><p>{viewedProfile.headline || viewedProfile.bio || <span className="muted">No description yet</span>}</p></div>
                        {viewedProfile.location && <p className="tt-meta"><svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden="true"><path d="M12 21s7-6 7-11a7 7 0 0 0-14 0c0 5 7 11 7 11z" /><circle cx="12" cy="10" r="2.5" /></svg>{viewedProfile.location}</p>}
                      </div>
                    </div>
                    {viewingOwnProfile
                      ? <div className="tt-actions">
                        <button type="button" className="button profile-primary-action" onClick={() => openProfileField('name')}>✎ Edit profile</button>
                        <button type="button" className="button button-outline" onClick={() => void shareProfile(viewedProfile.id, viewedProfile.name)}>↪ Share profile</button>
                        <button type="button" aria-label="Switch account" title="Switch account" className="icon-button tt-corner tt-corner-left" onClick={() => openAccountManager('login')}><Icon name="users" /></button>
                        <button type="button" aria-label="Account settings" title="Settings" className="icon-button tt-corner tt-corner-right" onClick={() => navigate('/settings')}><Icon name="settings" /></button>
                      </div>
                      : <div className="tt-actions">
                        <button type="button" className="button profile-primary-action" disabled={followBusyIds.has(viewedProfile.id)} onClick={() => void toggleFollow(viewedProfile.id)}>
                          {followBusyIds.has(viewedProfile.id) ? 'Saving…' : following.has(viewedProfile.id) ? 'Following' : pendingFollowTargets.has(viewedProfile.id) ? 'Requested' : 'Follow'}
                        </button>
                        <button type="button" className="button button-outline" disabled={messageBusy} onClick={() => void startConversation(viewedProfile.id)}>{messageBusy ? 'Opening…' : 'Message'}</button>
                        <button type="button" className="button button-outline" onClick={() => void shareProfile(viewedProfile.id, viewedProfile.name)}>Share</button>
                        <details className="profile-more"><summary aria-label="More options">⋯</summary><div><button className="text-button danger" onClick={() => void reportEntity('user', viewedProfile.id, viewedProfile.id)}>Report</button>
                        <button className="text-button danger" onClick={() => void blockUser(viewedProfile.id)}>Block</button></div></details>
                      </div>}
                    <div className="tt-about">
                      {viewedProfile.headline && viewedProfile.bio && <p>{viewedProfile.bio}</p>}
                      {typeof viewedProfile.skills === 'string' && viewedProfile.skills.trim() && <div className="tt-tags">{viewedProfile.skills.split(',').map((skill, index) => <span className="tag" key={`${index}-${skill}`}>{skill.trim()}</span>)}</div>}
                      <p className="muted tiny">◉ {profileViewCounts[viewedProfileId] ?? 0} profile visits</p>
                    </div>
                    {viewingOwnProfile && <div className="profile-quick-links"><button type="button" className="button button-outline" onClick={() => navigate('/leaderboard')}><Icon name="trophy"/>Leaderboard</button><button type="button" className="button button-outline profile-notification-link" onClick={() => navigate('/notifications')}><Icon name="bell"/>Notifications{unreadNotificationCount > 0 && <span className="profile-notification-count">{unreadNotificationCount}</span>}</button></div>}
                  </article>
                  <div className="profile-section-heading profile-tabs-heading">
                    <div className="profile-tabs" role="tablist" aria-label="Profile content">
                      {([
                        ['posts', 'Posts'],
                        ['reels', 'Reels'],
                        ['reposted', 'Reposted'],
                        ['tagged', 'Tagged'],
                        ...(viewingOwnProfile ? [['saved', 'Saved']] : []),
                      ] as [ProfileTab, string][]).map(([tab, label]) => (
                        <button key={tab} role="tab" aria-selected={profileTab === tab} className={profileTab === tab ? 'profile-tab-active' : ''} onClick={() => setProfileTab(tab)}><span aria-hidden="true">{({ posts: '▦', reels: '▶', reposted: '↻', tagged: '◎', saved: '★' } as Record<ProfileTab, string>)[tab]}</span>{label}</button>
                      ))}
                    </div>
                    {viewingOwnProfile && <button className="text-button" onClick={() => setCreateKind('post')}>＋ Create post</button>}
                  </div>
                  {!viewingOwnProfile && viewedProfile.is_private && !following.has(viewedProfile.id) && !isAdmin ? (
                    <div className="private-lock">
                      <span style={{ fontSize: '2rem' }}>🔒</span>
                      <h3>This account is private</h3>
                      <p className="muted small">Follow this account to see their posts and reels.</p>
                    </div>
                  ) : profileGridPosts.length ? (
                    <div className={`profile-media-grid ${profileTab === 'reels' ? 'profile-reels-grid' : ''}`}>
                      {profileGridPosts.map(post => (
                        <button key={`${profileTab}-${post.id}`} className="profile-media-tile" onClick={() => post.media_type === 'video' ? openReel(post.id) : setProfilePostId(post.id)} aria-label={`Open ${post.media_type === 'video' ? 'reel' : 'post'} by ${post.owner_name}`}>
                          {post.media_url ? post.media_type === 'video'
                            ? <SignedVideo src={post.media_url} muted playsInline preload="none" poster={post.thumbnail_url ?? undefined} />
                            : <SignedImage src={post.media_urls?.[0] ?? post.media_url} alt={post.content || 'Post image'} />
                            : <span className="profile-text-tile">{post.content}</span>}
                          {post.media_type === 'video' && <span className="profile-reel-play" aria-hidden="true">▶</span>}
                          {post.media_type === 'video' && <span className="profile-reel-view-count" aria-label={`${post.view_count} views`}>◉ {post.view_count}</span>}
                          {profileTab === 'reposted' && <span className="profile-repost-label">↻ {post.owner_name}</span>}
                          <span className="profile-media-overlay"><span>♥ {post.like_count}</span><span>▢ {comments[post.id]?.length ?? 0}</span></span>
                        </button>
                      ))}
                    </div>
                  ) : profilePageLoading ? <div className="profile-media-grid" aria-label="Loading profile items">{Array.from({ length: 8 }, (_, index) => <div className="skeleton profile-media-tile" key={index} />)}</div>
                    : profilePageError ? <div className="empty-state"><p>{profilePageError}</p><button className="button button-outline button-small" onClick={() => void loadProfileItems(true)}>Retry</button></div>
                    : <EmptyState
                    title={profileTab === 'reels' ? 'No reels yet' : profileTab === 'reposted' ? 'No reposts yet' : profileTab === 'saved' ? 'No saved posts yet' : 'No posts yet'}
                    text={profileTab === 'saved' ? 'Posts you save are private and only visible to you.' : viewingOwnProfile ? 'Share a photo, video or update with your community.' : 'This member has not shared content here yet.'}
                  />}
                  {profileGridPosts.length > 0 && <div className="pagination-footer">
                    {profilePageLoading && <p className="muted small center-copy">Loading more…</p>}
                    {profilePageError && <button className="text-button" onClick={() => void loadProfileItems(false)}>Retry loading</button>}
                    {profileHasMore && <div ref={profileSentinelRef} className="feed-sentinel" aria-hidden="true" />}
                    {!profileHasMore && !profilePageLoading && !profilePageError && <p className="muted small center-copy">You’ve reached the end.</p>}
                  </div>}
                  {(!viewedProfile.is_private || viewingOwnProfile || following.has(viewedProfile.id) || isAdmin) && !!viewedListings.length && <div className="profile-section-heading"><h2>Listings</h2><span className="muted">{viewedListings.length}</span></div>}
                  {(!viewedProfile.is_private || viewingOwnProfile || following.has(viewedProfile.id) || isAdmin) && !!viewedListings.length && <>
                    <div className="listing-grid">{viewedListings.map(listing => listingCard(listing))}</div>
                  </>}
                </>
              ) : loading ? <EmptyState title="Loading profile…" text="Syncing profile details from Qlipzagram." />
                : <EmptyState title="Profile unavailable" text="This profile could not be found. If this is your account, run the latest platform.sql migration and sign in again." />}
            </section>
          ) : currentPath === '/settings' ? (
            <section className="settings-card">
              <header className="settings-hub-header"><button type="button" className="settings-mobile-back" onClick={() => { if (settingsDetailOpen) { setSettingsDetailOpen(false); const url = new URL(window.location.href); url.hash = ''; window.history.replaceState({}, '', url); window.scrollTo(0, 0); } else if (window.history.length > 1) window.history.back(); else navigate('/'); }}>‹ Back</button><p className="eyebrow">Qlipzagram ACCOUNT CENTER</p><h1>Settings and privacy</h1><p className="muted small">Manage your profile, privacy, account access and app preferences.</p></header>
              <div className={`settings-layout ${settingsDetailOpen ? 'st-open' : ''}`}>
                <aside className="settings-sidebar" aria-label="Settings navigation">
                  <label className="settings-search"><Icon name="search"/><FormInput type="search" value={settingsSearch} onChange={event => setSettingsSearch(event.target.value)} placeholder="Search settings" aria-label="Search settings categories"/><button type="button" aria-label="Clear settings search" hidden={!settingsSearch} onClick={() => setSettingsSearch('')}>×</button></label>
                  <nav className="settings-hub-nav" aria-label="Settings sections">
                    {settingsCategories.filter(category => !settingsSearch.trim() || `${category.label} ${category.detail} ${category.searchTerms ?? ''}`.toLowerCase().includes(settingsSearch.trim().toLowerCase())).map(category => {
                      const sectionId = category.target.startsWith('#') ? category.target.slice(1) : '';
                      return <a key={category.label} href={category.target} className={sectionId && settingsActiveCategory === sectionId ? 'settings-nav-active' : ''} onClick={event => {
                        if (sectionId) {
                          event.preventDefault();
                          setSettingsActiveCategory(sectionId);
                          setSettingsDetailOpen(true);
                          if (window.matchMedia('(max-width: 767px)').matches) window.scrollTo(0, 0);
                          const nextUrl = new URL(window.location.href);
                          nextUrl.hash = sectionId;
                          window.history.pushState({}, '', nextUrl);
                        }
                        else { event.preventDefault(); navigate(category.target); }
                      }}><Icon name={category.icon}/><span><strong>{category.label}</strong><small>{category.detail}</small></span><Icon name="arrow-right"/></a>;
                    })}
                    {!settingsCategories.some(category => `${category.label} ${category.detail} ${category.searchTerms ?? ''}`.toLowerCase().includes(settingsSearch.trim().toLowerCase())) && settingsSearch.trim() && <p className="muted small settings-search-empty">No settings categories found.</p>}
                  </nav>
                </aside>
                <div className="settings-main">
              <div id="settings-security" className="settings-anchor" hidden={settingsActiveCategory !== 'settings-security'}><AccountSecurityCenter db={db} userId={session.user.id} email={session.user.email ?? ''} accountStatus={profile?.account_status ?? 'active'} /></div>
              <div id="settings-rewards" className="settings-anchor" hidden={settingsActiveCategory !== 'settings-rewards'}><RewardsPanel db={db} userId={session.user.id} /></div>
              <div id="settings-screen-time" className="settings-anchor" hidden={settingsActiveCategory !== 'settings-screen-time'}><ScreenTimeDashboard db={db} userId={session.user.id} liveStartedAt={screenTimeLiveStart} /></div>
              <div id="settings-push" className="settings-anchor" hidden={settingsActiveCategory !== 'settings-push'}><WebPushSettings db={db} userId={session.user.id} /></div>
              <section id="settings-privacy" className="account-privacy-card settings-anchor" hidden={settingsActiveCategory !== 'settings-privacy'} aria-labelledby="account-privacy-title">
                <div className="account-privacy-icon" aria-hidden="true"><Icon name="shield" /></div>
                <div className="account-privacy-copy">
                  <p className="eyebrow">PRIVACY</p>
                  <h2 id="account-privacy-title">Private account</h2>
                  <p className="muted small">{profile?.is_private
                    ? 'Only you and approved followers can see your posts, reels and stories. New followers must send a request for your approval.'
                    : 'Your profile content is visible to everyone, and people can follow you without approval.'}</p>
                  <span className={`account-privacy-status ${profile?.is_private ? 'is-private' : ''}`}>{profile?.is_private ? 'Your account is private' : 'Your account is public'}</span>
                </div>
                <button type="button" role="switch" aria-checked={Boolean(profile?.is_private)} aria-label="Private account" className={`privacy-switch ${profile?.is_private ? 'active' : ''}`} disabled={privacySaving || !profile} onClick={() => void saveAccountPrivacy(!profile?.is_private)}>
                  <span className="privacy-switch-track"><span className="privacy-switch-thumb" /></span>
                  <span>{privacySaving ? 'Saving...' : profile?.is_private ? 'On' : 'Off'}</span>
                </button>
              </section>
              <div id="settings-content" className="settings-anchor" hidden={settingsActiveCategory !== 'settings-content'}><ContentPreferencesPanel db={db} userId={session.user.id} /></div>
              <div id="settings-accounts" className="account-settings-block settings-anchor" hidden={settingsActiveCategory !== 'settings-accounts'}>
                <div className="profile-section-heading">
                  <div><h2>Accounts on this device</h2><p className="muted small">Sessions are managed by Supabase Auth. Passwords are never saved by Qlipzagram.</p></div>
                  <button type="button" className="button button-outline button-small" onClick={() => openAccountManager('login')}>Switch / add</button>
                </div>
                <p className="muted small">Signed in as <strong>{session.user.email ?? 'Email not provided'}</strong></p>
                {session.user.email && <button type="button" className="text-button self-start" disabled={busy} onClick={async () => { setBusy(true); const { error } = await db.auth.resetPasswordForEmail(session.user.email!, { redirectTo: getAppRedirectUrl('/') }); setMessage(error ? `Password reset could not be sent: ${error.message}` : 'Password reset link sent. Check your email inbox and spam folder.'); setBusy(false); }}>{busy ? 'Sending password reset…' : 'Change password'}</button>}
                <div className="device-account-list">
                  {deviceAccounts.map(account => <div className={`device-account-row ${account.id === session.user.id ? 'device-account-active' : ''}`} key={account.id}>
                    <Avatar name={account.name} src={account.avatar_url} />
                    <span className="grow"><strong>{account.name}</strong><small className="muted">@{account.username || 'member'}{account.id === session.user.id ? ' · Active' : ''}</small></span>
                    {account.id !== session.user.id && <button type="button" className="button button-outline button-small" disabled={accountBusy} onClick={() => void switchAccount(account.id)}>Switch</button>}
                    <button type="button" className="text-button danger" disabled={accountBusy} onClick={() => void removeDeviceAccount(account.id)}>{account.id === session.user.id ? 'Log out' : 'Remove'}</button>
                  </div>)}
                  {!deviceAccounts.length && <p className="muted small">No other saved accounts yet. Add an existing account or create a new one.</p>}
                </div>
                <div className="row account-settings-actions">
                  <button type="button" className="button button-outline button-small" onClick={() => openAccountManager('create')}>＋ Create account</button>
                  <button type="button" className="text-button danger" disabled={accountBusy} onClick={() => void removeDeviceAccount(session.user.id, true)}>Log out all accounts</button>
                </div>
              </div>
              <div className="profile-section-heading" hidden={settingsActiveCategory !== 'settings-profile'}><div><h2>Edit your profile</h2><p className="muted">Add a photo, bio and links so people can get to know you.</p></div><button type="button" className="button button-outline button-small" onClick={() => navigate('/profile')}>View profile</button></div>
              <AppForm id="settings-profile" className="stack settings-anchor" hidden={settingsActiveCategory !== 'settings-profile'} key={profile?.id ?? 'profile-loading'} onSubmit={saveProfile}>
                <div className="profile-image-grid">
                  <label className="field-label">Profile photo<FormInput name="avatar" type="file" accept="image/jpeg,image/png,image/webp" />{profile?.avatar_url && <SignedImage className="profile-photo-preview" src={profile.avatar_url} alt="Current profile photo" />}</label>
                  <label className="field-label">Cover photo<FormInput name="cover" type="file" accept="image/jpeg,image/png,image/webp,image/gif" />{profile?.cover_url && <SignedImage className="cover-photo-preview" src={profile.cover_url} alt="Current cover photo" />}</label>
                </div>
                <label className="field-label">Username<FormInput name="username" defaultValue={profile?.username ?? ''} required minLength={3} maxLength={30} pattern="[a-zA-Z0-9_]+" autoCapitalize="none" /></label>
                <label className="field-label">Name<FormInput name="name" defaultValue={profile?.name ?? ''} required maxLength={60} /></label>
                <label className="field-label">Headline<FormInput name="headline" defaultValue={profile?.headline ?? ''} maxLength={120} placeholder="Founder, designer, developer…" /></label>
                <label className="field-label">Location<FormInput name="location" defaultValue={profile?.location ?? ''} maxLength={100} placeholder="City, country or remote" /></label>
                <label className="field-label">City (for local discovery)<FormInput name="city" defaultValue={profile?.city ?? userCity} maxLength={80} placeholder="Lahore, Karachi, Islamabad…" /></label>
                <label className="field-label">Bio<FormTextarea name="bio" defaultValue={profile?.bio ?? ''} rows={4} maxLength={1000} /></label>
                <label className="field-label">Skills<FormInput name="skills" defaultValue={profile?.skills ?? ''} maxLength={300} placeholder="Design, sales, strategy…" /></label>
                <ProfileLinksEditor initial={readProfileLinks(profile)} limit={profileLinkLimit(profile)} />
                <ProfileDetailsEditor db={db} userId={session.user.id} />
                <button className="button self-start" disabled={profileSaving}>{profileSaving ? 'Saving profile…' : 'Save changes'}</button>
              </AppForm>
              <div id="settings-language" className="message-privacy-setting settings-anchor" hidden={settingsActiveCategory !== 'settings-language'}>
                <div><h3>Language & region</h3><p className="muted small">Save your preferred interface language and apply right-to-left layout for Arabic, Persian, Hebrew and Urdu.</p></div>
                <label className="field-label">Interface language
                  <FormSelect value={appLanguage} onChange={event => void saveAppLanguage(event.target.value)}>
                    <option value="en">English</option><option value="ur">اردو (Urdu)</option><option value="ar">العربية (Arabic)</option><option value="fa">فارسی (Persian)</option><option value="he">עברית (Hebrew)</option><option value="fr">Français</option><option value="es">Español</option><option value="ja">日本語</option><option value="zh">简体中文</option>
                  </FormSelect>
                </label>
                <button type="button" className="text-button" onClick={() => void navigate('/support')}>Help & Support · Report a problem</button>
              </div>
              <div id="settings-appearance" className="message-privacy-setting settings-anchor" hidden={settingsActiveCategory !== 'settings-appearance'}>
                <div><h3>Appearance & accessibility</h3><p className="muted small">Theme stays on this device. Text size and reduced motion are saved to your account.</p></div>
                <button type="button" className="button button-outline button-small self-start" onClick={() => setDarkMode(current => !current)}>
                  {darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                </button>
                <label className="field-label">Text size
                  <FormSelect value={String(profile?.font_scale ?? 1)} disabled={busy} onChange={event => void saveAccessibilityPreference({ font_scale: Number(event.target.value) })}>
                    <option value="0.9">Compact</option><option value="1">Default</option><option value="1.1">Large</option><option value="1.2">Extra large</option>
                  </FormSelect>
                </label>
                <button type="button" role="switch" aria-checked={Boolean(profile?.reduced_motion)} className={`privacy-switch ${profile?.reduced_motion ? 'active' : ''}`} disabled={busy} onClick={() => void saveAccessibilityPreference({ reduced_motion: !profile?.reduced_motion })}>
                  <span>Reduce motion</span><span className="privacy-switch-track"><span className="privacy-switch-thumb" /></span><span>{busy ? 'Saving…' : profile?.reduced_motion ? 'On' : 'Off'}</span>
                </button>
              </div>
              <div id="settings-messages" className="message-privacy-setting settings-anchor" hidden={settingsActiveCategory !== 'settings-messages'}>
                <div><h3>Message privacy</h3><p className="muted small">Choose who may start a chat. New unestablished conversations go to Message Requests.</p></div>
                <label className="field-label">Who can message you?
                  <FormSelect value={messagePrivacy} onChange={event => setMessagePrivacy(event.target.value as typeof messagePrivacy)}>
                    <option value="everyone">Everyone (requests allowed)</option>
                      <option value="followers">People who follow you</option>
                      <option value="following">People you follow</option>
                    <option value="nobody">Nobody new</option>
                  </FormSelect>
                </label>
                <button className="button button-outline button-small self-start" disabled={messagePrivacySaving} onClick={() => void saveMessagePrivacy()}>{messagePrivacySaving ? 'Saving…' : 'Save message privacy'}</button>
              </div>
              <div id="settings-blocked" className="message-privacy-setting settings-anchor" hidden={settingsActiveCategory !== 'settings-blocked' && settingsActiveCategory !== 'settings-privacy'}>
                <div><h3>Blocked accounts</h3><p className="muted small">Blocked accounts cannot start or access conversations with you.</p></div>
                {!blockedUsers.length && <p className="muted small">No blocked accounts.</p>}
                {blockedUsers.map(person => <div className="blocked-account-row" key={person.id}>
                  <Avatar name={person.name} src={person.avatar_url} /><span className="grow"><strong>{person.name}</strong><small className="muted">@{person.username}</small></span>
                  <button className="button button-outline button-small" onClick={() => void unblockMessageUser(person.id)}>Unblock</button>
                </div>)}
              </div>
                </div>
              </div>
            </section>
          ) : currentPath === '/messages' ? (
            <section className={`messages-layout inbox-layout ${mobileChatOpen && activeConversation && inboxTab !== 'activity' ? 'mobile-chat-open' : ''}`}>
              <div className="card conversation-list">
                <div className="messages-inbox-heading">
                  <button type="button" className="messages-account-trigger" aria-label={`Switch account, ${profile?.username ? `@${profile.username}` : profile?.name ?? 'current account'}`} aria-expanded={messagesAccountSwitcherOpen} onClick={() => void toggleMessagesAccountSwitcher()}>
                    <span>{profile?.username ? `@${profile.username}` : profile?.name ?? 'Messages'}</span><Icon name="arrow-down" size={15} />
                  </button>
                  <div className="row">
                    <button className="icon-button" aria-label="New message" title="New message" onClick={() => { setNewMessageOpen(true); setNewGroupOpen(false); }}>＋</button>
                    <button className="icon-button" aria-label="Create group chat" title="Create group chat" onClick={() => { setNewGroupOpen(true); setGroupInviteMode(false); setNewMessageOpen(false); }}>♧</button>
                  </div>
                </div>
                {messagesAccountSwitcherOpen && <>
                  <button type="button" className="messages-switcher-scrim" aria-label="Close account switcher" onClick={() => setMessagesAccountSwitcherOpen(false)} />
                  <section className="messages-account-switcher" role="dialog" aria-label="Switch account">
                    <header><strong>Accounts</strong><button type="button" className="icon-button" aria-label="Close account switcher" onClick={() => setMessagesAccountSwitcherOpen(false)}><Icon name="close" size={17} /></button></header>
                    <div className="messages-account-list">
                      {deviceAccounts.map(account => {
                        const active = account.id === session.user.id;
                        return <div className={`messages-account-row ${active ? 'active' : ''}`} key={account.id}>
                          <button type="button" className="messages-account-select" disabled={accountBusy} onClick={() => {
                            setMessagesAccountSwitcherOpen(false);
                            if (!active) void switchAccount(account.id, false, '/messages');
                          }}>
                            <Avatar name={account.name} src={account.avatar_url} />
                            <span className="messages-account-copy"><strong>{account.name}</strong>{account.username && <small>@{account.username}</small>}</span>
                            {messagesAccountUnreadCounts[account.id] !== undefined && <span className="messages-account-unread" aria-label={`${messagesAccountUnreadCounts[account.id]} unread messages`}>{messagesAccountUnreadCounts[account.id]}</span>}
                            {active && <Icon name="check" size={19} className="messages-account-check" />}
                          </button>
                          <button type="button" className="messages-account-remove" disabled={accountBusy} aria-label={`Remove ${account.username ? `@${account.username}` : account.name} from this device`} title="Remove account from this device" onClick={() => {
                            setMessagesAccountSwitcherOpen(false);
                            void removeDeviceAccount(account.id);
                          }}><Icon name="close" size={16} /></button>
                        </div>;
                      })}
                      {!deviceAccounts.length && <p className="muted small">No saved accounts found on this device.</p>}
                      {messagesAccountCountsLoading && <p className="muted tiny">Updating unread counts…</p>}
                    </div>
                    <button type="button" className="button button-outline messages-add-account" disabled={accountBusy} onClick={() => {
                      setMessagesAccountSwitcherOpen(false);
                      openAccountManager('login');
                    }}><Icon name="plus" size={16} /> Add account</button>
                  </section>
                </>}
                <div className="inbox-story-rail" aria-label="Stories">
                  <button type="button" className="inbox-story" onClick={event => {
                    const own = stories.findIndex(story => story.owner === session.user.id);
                    if (own < 0 || (event.target as HTMLElement).closest('i, .story-add-plus')) setCreateKind('story');
                    else setStoryViewerIndex(own);
                  }} aria-label="Add a story">
                    <span className="inbox-story-avatar"><Avatar name={profile?.name ?? 'You'} src={profile?.avatar_url}/><i aria-hidden="true">+</i></span>
                    <span>Your story</span>
                  </button>
                  {storyOwnerIds.filter(ownerId => ownerId !== session.user.id).map(ownerId => {
                    const index = stories.findIndex(story => story.owner === ownerId);
                    const item = stories[index];
                    return <button type="button" className="inbox-story" key={ownerId} onClick={() => setStoryViewerIndex(index)} aria-label={`View ${item.owner_name}'s story`}>
                      <span className="inbox-story-avatar unseen"><Avatar name={item.owner_name} src={item.owner_avatar_url}/></span>
                      <span>{item.owner_name}</span>
                    </button>;
                  })}
                </div>
                <label className="conversation-search"><span aria-hidden="true">⌕</span><FormInput value={conversationSearch} onChange={event => setConversationSearch(event.target.value)} placeholder="Search conversations" aria-label="Search conversations" /></label>
                {conversationSearch.trim() && <p className={conversationSearchError ? 'status-message' : 'muted small'} role={conversationSearchError ? 'alert' : 'status'}>
                  {conversationSearchError
                    ? `Conversation search failed: ${conversationSearchError}`
                    : conversationSearchLoading
                      ? 'Searching conversations and message history…'
                      : 'Search includes names, usernames, recent previews, and accepted message history.'}
                </p>}
                <div className="inbox-tabs messages-inbox-tabs" role="tablist" aria-label="Messages">
                  <button role="tab" aria-selected={inboxTab === 'messages'} className={inboxTab === 'messages' ? 'inbox-tab-active' : ''} onClick={() => setInboxTab('messages')}>Messages</button>
                  <button role="tab" aria-selected={inboxTab === 'requests'} className={inboxTab === 'requests' ? 'inbox-tab-active' : ''} onClick={() => setInboxTab('requests')}>Requests {messageRequestCount > 0 && <span className="unread-badge">{messageRequestCount}</span>}</button>
                </div>
                {!visibleConversations.length && inboxTab !== 'activity' && <p className="muted small inbox-empty">{inboxTab === 'requests' ? 'No message requests.' : inboxTab === 'groups' ? 'Your group conversations will appear here.' : conversations.length ? 'No conversations here yet.' : 'Start a conversation with a registered Qlipzagram member.'}</p>}
                {visibleConversations.map(conversation => (
                  <button key={conversation.id} className={`conversation-link ${activeConversation === conversation.id ? 'conversation-active' : ''}`} onClick={() => {
                    if (activeConversation !== conversation.id) {
                      setMessages([]);
                      setMessagesReady(false);
                      setConversationMembers([]);
                      setMessageReactions([]);
                      setMessageReceipts([]);
                    }
                    setActiveConversation(conversation.id);
                    setMessageSearch(conversationMessageMatchIds.has(conversation.id) ? conversationSearch : '');
                    setMobileChatOpen(true);
                  }}>
                    <span className={`conversation-avatar-wrap ${!conversation.is_group && storyOwnerIds.includes(conversation.other_id) ? 'conversation-has-story' : ''}`}><Avatar name={conversation.other_name} src={conversation.other_avatar_url} />{onlineUserIds.has(conversation.other_id) && <span className="online-dot" aria-label="Online" />}</span>
                    <span className="conversation-copy"><strong>{conversation.is_group ? conversation.title || conversation.other_name : conversation.other_name}</strong><small className="muted">{conversation.last_message || (!conversation.is_group && onlineUserIds.has(conversation.other_id) ? 'Active now' : conversation.status === 'pending' ? 'New message request' : conversation.is_group ? 'Group conversation' : 'No messages yet')}</small></span>
                    <span className="conversation-meta">{conversation.last_message_at && <small className="muted">{formatDate(conversation.last_message_at)}</small>}{conversation.unread_count > 0 && <span className="conversation-unread-dot" aria-label={`${conversation.unread_count} unread messages`} title={`${conversation.unread_count} unread messages`} />}</span>
                  </button>
                ))}
              </div>
              <div className={`card chat-panel chat-theme-${activeChatSettings.theme} ${inboxTab === 'activity' ? 'inbox-activity-panel' : ''}`}>
                {inboxTab === 'activity' ? (
                  <NotificationsSection
                    db={db}
                    userId={session.user.id}
                    notifications={notifications}
                    profilesById={profilesById}
                    followRequests={followRequests}
                    followingIds={[...following]}
                    onFollowBack={id => void toggleFollow(id)}
                    onMarkRead={id => void markNotificationRead(id)}
                    onMarkAllRead={() => void markAllNotificationsRead()}
                    onRespondFollowRequest={(reqId, accept) => void respondFollowRequest(reqId, accept)}
                    onOpenTarget={openNotificationTarget}
                  />
                ) : activeConversation ? (
                  <>
                    <div className="chat-heading">
                      <button className="mobile-chat-back" onClick={() => setMobileChatOpen(false)} aria-label="Back to inbox">‹ Inbox</button>
                      {selectedConversation && !selectedConversation.is_group ? <button type="button" className="chat-profile-link" aria-label={`Visit ${selectedConversation.other_name}'s profile`} onClick={() => openProfile(selectedConversation.other_id)}><Avatar name={selectedConversation.other_name} src={selectedConversation.other_avatar_url} /></button> : <Avatar name={selectedConversation?.other_name ?? 'Member'} src={selectedConversation?.other_avatar_url} />}
                      <button type="button" className="chat-title chat-profile-link" disabled={!selectedConversation || selectedConversation.is_group} onClick={() => selectedConversation && !selectedConversation.is_group && openProfile(selectedConversation.other_id)}><strong>{selectedConversation ? selectedConversation.is_group ? selectedConversation.title || selectedConversation.other_name : getChatName(selectedConversation.other_id, selectedConversation.other_name) : 'Conversation'}</strong><small className="muted">
                        {selectedConversation?.is_group ? `${conversationMembers.filter(member => member.status === 'accepted').length} members`
                          : onlineUserIds.has(selectedConversation?.other_id ?? '') ? 'Online' : 'Offline'}
                      </small></button>
                      {selectedConversation?.is_group && <button className="button button-outline button-small" onClick={() => { setNewGroupTitle(selectedConversation.title); setGroupMembersOpen(!groupMembersOpen); }}>Members</button>}
                      <div className="chat-heading-actions">
                        <button type="button" className="chat-info-button" aria-label="Chat details" title="Chat details" aria-expanded={chatDetailsOpen} onClick={() => { setChatDetailsOpen(value => !value); setChatMenuOpen(false); }}>i</button>
                        <div className="chat-menu-wrap"><button type="button" className="icon-button chat-menu-trigger" aria-label="More chat actions" title="More chat actions" aria-expanded={chatMenuOpen} onClick={() => { setChatMenuOpen(value => !value); setChatDetailsOpen(false); }}><Icon name="more"/></button>
                          {chatMenuOpen && <div className="chat-action-menu" role="menu">
                            <button role="menuitem" onClick={() => { if (selectedConversation && !selectedConversation.is_group) openProfile(selectedConversation.other_id); else setChatDetailsOpen(true); setChatMenuOpen(false); }}><Icon name="user"/>View Profile</button>
                            <button role="menuitem" onClick={() => { setChatDetailsOpen(true); setChatMenuOpen(false); }}>Chat Details</button>
                            <button role="menuitem" onClick={() => { void saveConversationSetting({ muted_messages: !activeChatSettings.muted_messages }); setChatMenuOpen(false); }}>{activeChatSettings.muted_messages ? 'Unmute' : 'Mute'} Notifications</button>
                            <button role="menuitem" onClick={() => { document.querySelector<HTMLInputElement>('.chat-search-row input')?.focus(); setChatMenuOpen(false); }}>Search in Conversation</button>
                            <button role="menuitem" onClick={() => { setMessageSelectionMode(true); setSelectedMessageIds(new Set()); setForwardContactUserId(''); setForwardNote(''); setChatMenuOpen(false); }}>Select Messages</button>
                            <button role="menuitem" onClick={() => { setForwardMessageId('__contact__'); setForwardContactUserId(selectedConversation?.other_id ?? ''); setForwardNote(''); setForwardRecipientIds(new Set()); setForwardSearch(''); setChatMenuOpen(false); }}>Share Contact</button>
                            <button role="menuitem" onClick={() => { setSelectedMessageIds(new Set(visibleMessages.slice(-10).map(item => item.id))); setMessageSelectionMode(false); setForwardContactUserId(''); setForwardNote(''); setForwardMessageId('__selection__'); setForwardRecipientIds(new Set()); setForwardSearch(''); setChatMenuOpen(false); }}>Forward Chat (recent messages)</button>
                            <button role="menuitem" onClick={() => void clearConversationForMe()}>Clear Chat</button>
                            {!selectedConversation?.is_group && selectedConversation?.status === 'accepted' && <button role="menuitem" className="danger" onClick={() => { void blockConversationUser(selectedConversation); setChatMenuOpen(false); }}>Block User</button>}
                            {!selectedConversation?.is_group && <button role="menuitem" onClick={() => { setReportTarget({ userId: selectedConversation?.other_id ?? '' }); setChatMenuOpen(false); }}>Report User</button>}
                            <button role="menuitem" className="danger" onClick={() => void deleteConversationForMe()}>Delete Chat</button>
                          </div>}
                        </div>
                      </div>
                    </div>
                    {chatDetailsOpen && selectedConversation && <aside className="chat-details-panel" aria-label="Chat details">
                      <header><div><p className="eyebrow">CONVERSATION</p><h2>Chat details</h2></div><button type="button" className="icon-button" aria-label="Close chat details" onClick={() => setChatDetailsOpen(false)}><Icon name="close"/></button></header>
                      <div className="chat-details-content">
                      <div className="chat-details-profile">
                        <Avatar name={selectedConversation.is_group ? selectedConversation.title || selectedConversation.other_name : selectedConversation.other_name} src={selectedConversation.other_avatar_url} size="large"/>
                        <strong>{selectedConversation.is_group ? selectedConversation.title || selectedConversation.other_name : getChatName(selectedConversation.other_id, selectedConversation.other_name)}</strong>
                        {!selectedConversation.is_group && <small>@{selectedConversation.other_username} Â· {onlineUserIds.has(selectedConversation.other_id) ? 'Online' : 'Offline'}</small>}
                        {!selectedConversation.is_group && <button type="button" className="button button-outline button-small" onClick={() => openProfile(selectedConversation.other_id)}>View profile</button>}
                      </div>
                      <section className="chat-detail-section"><h3>Notifications</h3><label className="chat-setting-row"><span>Mute messages</span><FormInput type="checkbox" checked={activeChatSettings.muted_messages} onChange={event => void saveConversationSetting({ muted_messages: event.target.checked })}/></label><label className="chat-setting-row"><span>Mute calls</span><FormInput type="checkbox" checked={activeChatSettings.muted_calls} onChange={event => void saveConversationSetting({ muted_calls: event.target.checked })}/></label></section>
                      <section className="chat-detail-section"><h3>Members · {conversationMembers.filter(member => member.status === 'accepted').length}</h3>{conversationMembers.filter(member => member.status === 'accepted').map(member => { const person = profilesById[member.user_id]; const personName = getChatName(member.user_id, person?.name ?? 'Member'); const ownNickname = conversationNicknames.find(item => item.setter_user_id === session.user.id && item.target_user_id === member.user_id)?.nickname ?? ''; return <div className="chat-details-member" key={member.user_id}><button type="button" className="identity-button" onClick={() => member.user_id !== session.user.id && openProfile(member.user_id)}><Avatar name={personName} src={person?.avatar_url}/><span><strong>{member.user_id === session.user.id ? `${personName} (you)` : personName}</strong><small>@{person?.username ?? 'member'}{member.role === 'admin' ? ' · Admin' : ''}</small></span></button><button type="button" className="text-button" onClick={() => { setNicknameTargetId(member.user_id); setNicknameDraft(ownNickname); setNicknameEditorOpen(true); }}>Nickname</button></div>; })}</section>
                      <section className="chat-detail-section"><h3>Chat theme</h3><div className="chat-theme-options">{(['default', 'dark', 'light', 'ocean', 'forest', 'rose', 'violet'] as const).map(theme => <button type="button" key={theme} className={activeChatSettings.theme === theme ? 'active' : ''} aria-pressed={activeChatSettings.theme === theme} onClick={() => void saveConversationSetting({ theme })}>{theme[0].toUpperCase() + theme.slice(1)}</button>)}</div></section>
                      <section className="chat-detail-section"><h3>Privacy &amp; management</h3>{!selectedConversation.is_group && <><button type="button" className="chat-detail-action danger" onClick={() => void blockConversationUser(selectedConversation)}>Block user</button><button type="button" className="chat-detail-action" onClick={() => setReportTarget({ userId: selectedConversation.other_id })}>Report user</button></>}<button type="button" className="chat-detail-action" onClick={() => void clearConversationForMe()}>Clear chat for me</button><button type="button" className="chat-detail-action danger" onClick={() => void deleteConversationForMe()}>Delete chat from inbox</button></section>
                      </div>
                    </aside>}
                    {groupMembersOpen && selectedConversation?.is_group && createPortal(
  <div className="modal-backdrop" role="presentation" onClick={() => setGroupMembersOpen(false)}>
    <section className="modal card" role="dialog" aria-modal="true" aria-label="Group members" onClick={event => event.stopPropagation()}
      style={{ display: 'flex', flexDirection: 'column', gap: 12, width: 'min(440px, 92vw)', maxHeight: '80dvh', overflowY: 'auto' }}>
      <div className="profile-section-heading" style={{ flexShrink: 0 }}>
        <h2>Members ({conversationMembers.filter(member => member.status !== 'declined').length})</h2>
        <button type="button" className="text-button" onClick={() => setGroupMembersOpen(false)}>Close</button>
      </div>
      {conversationMembers.some(member => member.user_id === session.user.id && member.role === 'admin') && (
        <div className="group-title-edit" style={{ flexShrink: 0 }}>
          <FormInput aria-label="Group name" value={newGroupTitle} onChange={event => setNewGroupTitle(event.target.value)} maxLength={80} placeholder="Group name" />
          <button className="button button-small" disabled={!newGroupTitle.trim()} onClick={() => void updateGroupTitle()}>Save name</button>
        </div>
      )}
      {conversationMembers.filter(member => member.status !== 'declined').map(member => {
        const person = profilesById[member.user_id];
        const ownRole = conversationMembers.find(item => item.user_id === session.user.id)?.role;
        return <div className="group-member-row" key={member.user_id} style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0, minHeight: 48 }}>
          <Avatar name={person?.name ?? 'Member'} src={person?.avatar_url} />
          <span style={{ display: 'flex', flexDirection: 'column', flex: 1, minWidth: 0, overflowWrap: 'anywhere' }}>
            <strong>{person?.name ?? 'Member'}</strong>
            <small className="muted">{member.role}{member.status === 'pending' ? ' · invited' : ''}</small>
          </span>
          {(ownRole === 'admin' && member.user_id !== session.user.id || member.user_id === session.user.id && member.role !== 'admin') &&
            <button className="text-button danger" onClick={() => void manageGroupMember(member.user_id, 'remove')}>{member.user_id === session.user.id ? 'Leave' : 'Remove'}</button>}
        </div>;
      })}
      {conversationMembers.some(member => member.user_id === session.user.id && member.role === 'admin') &&
        <button className="button button-outline button-small" style={{ flexShrink: 0 }} onClick={() => { setGroupMembersOpen(false); setGroupInviteMode(true); setNewGroupOpen(true); }}>＋ Add member</button>}
    </section>
  </div>,
  document.body
)}
                    <div className="chat-search-row"><label className="conversation-search"><span aria-hidden="true">⌕</span><FormInput aria-label="Search messages" value={messageSearch} onChange={event => setMessageSearch(event.target.value)} placeholder="Search in conversation" /></label></div>
                    {messageSearch.trim() && <p className={messageSearchError ? 'status-message' : 'muted small'} role={messageSearchError ? 'alert' : 'status'}>
                      {messageSearchError
                        ? `Message search failed: ${messageSearchError}`
                        : messageSearch.trim().length < 2
                          ? 'Enter at least 2 characters to search message history.'
                          : messageSearchLoading
                            ? 'Searching message history…'
                            : `Showing up to ${visibleMessages.length} matching messages.`}
                    </p>}
                    {messageSelectionMode && <div className="message-selection-toolbar" role="toolbar" aria-label="Selected message actions"><strong>{selectedMessageIds.size} selected</strong><button type="button" className="button button-small" disabled={!selectedMessageIds.size} onClick={() => { setForwardMessageId('__selection__'); setForwardRecipientIds(new Set()); setForwardSearch(''); }}>Forward</button><button type="button" className="button button-outline button-small" disabled={!selectedMessageIds.size} onClick={() => void copyMessage(visibleMessages.filter(item => selectedMessageIds.has(item.id)).map(item => item.content).join('\n'))}>Copy</button><button type="button" className="button button-outline button-small" disabled={!selectedMessageIds.size} onClick={() => void hideSelectedMessages()}>Delete for me</button>{selectedMessageIds.size > 0 && visibleMessages.filter(item => selectedMessageIds.has(item.id)).every(item => item.sender === session.user.id) && <button type="button" className="button button-outline button-small danger" onClick={() => void deleteSelectedMessagesForEveryone()}>Delete for everyone</button>}<button type="button" className="text-button" onClick={() => { setMessageSelectionMode(false); setSelectedMessageIds(new Set()); }}>Cancel</button></div>}
                    {selectedConversation?.status === 'pending' && <div className="request-review" role="status">
                      <strong>{selectedConversation.is_group ? 'Group invitation' : 'Message request'}</strong>
                      <span>Accept to reply and move this conversation into your inbox.</span>
                      <div className="row">
                        <button className="button button-small" onClick={() => void respondToRequest(activeConversation, true)}>Accept</button>
                        <button className="button button-outline button-small" onClick={() => void respondToRequest(activeConversation, false)}>Delete request</button>
                        {!selectedConversation.is_group && <button className="text-button danger" onClick={() => void blockConversationUser(selectedConversation)}>Block sender</button>}
                      </div>
                    </div>}
                    <div className="chat-messages" ref={chatScrollRef} onScroll={event => {
                      if (event.currentTarget.scrollTop < 48 && hasOlderMessages) void loadOlderMessages();
                    }}>
                      {loadingOlderMessages && <p className="muted small center-copy">Loading older messages…</p>}
                      {!hasOlderMessages && messagesReady && messages.length >= 30 && <p className="muted tiny center-copy">Beginning of conversation</p>}
                      {messagesReady ? visibleMessages.map((item, messageIndex) => {
                        const mine = item.sender === session.user.id;
                        const previousMessage = visibleMessages[messageIndex - 1];
                        const parentMessage = item.reply_to ? messages.find(parent => parent.id === item.reply_to) : null;
                        const myReaction = messageReactions.find(reaction => reaction.message_id === item.id && reaction.user_id === session.user.id)?.reaction;
                        const itemReactions = messageReactions.filter(reaction => reaction.message_id === item.id);
                        const receiptRows = messageReceipts.filter(receipt => receipt.message_id === item.id && receipt.user_id !== session.user.id);
                        return <Fragment key={item.id}>
                          {(!previousMessage || new Date(previousMessage.created_at).toDateString() !== new Date(item.created_at).toDateString()) && <div className="chat-day-separator"><span>{formatMessageDay(item.created_at)}</span></div>}
                          <article className={`chat-message-row ${mine ? 'chat-message-mine' : ''} ${selectedMessageIds.has(item.id) ? 'chat-message-selected' : ''}`} onClick={event => {
                            if ((event.target as HTMLElement).closest('button,a,video,audio,input,select,form')) return;
                            if (messageSelectionMode) toggleMessageSelected(item.id);
                          }}>
                          {messageSelectionMode && <button type="button" className="message-select-indicator" aria-label={`${selectedMessageIds.has(item.id) ? 'Deselect' : 'Select'} message`} aria-pressed={selectedMessageIds.has(item.id)} onClick={() => setSelectedMessageIds(current => { const next = new Set(current); if (next.has(item.id)) next.delete(item.id); else next.add(item.id); return next; })}>{selectedMessageIds.has(item.id) ? '✓' : ''}</button>}
                          {!mine && selectedConversation?.is_group && <Avatar name={profilesById[item.sender]?.name ?? 'Member'} src={profilesById[item.sender]?.avatar_url} />}
                          <div className={`chat-message-content ${mine ? 'chat-bubble chat-mine' : 'chat-bubble'}`} onPointerDown={event => {
                            if (!event.currentTarget.contains(event.target as Node)) return;
                            messagePressFired.current = false;
                            cancelMessagePress();
                            if (event.pointerType === 'mouse' || !event.isPrimary || messageSelectionMode || editingMessageId === item.id || (event.target as HTMLElement).closest('audio,video,input,select,textarea,form')) return;
                            const x = event.clientX, y = event.clientY;
                            messagePressOrigin.current = { x, y };
                            messagePressTimer.current = window.setTimeout(() => {
                              messagePressTimer.current = null;
                              messagePressFired.current = true;
                              window.getSelection()?.removeAllRanges();
                              openMessageMenu(item.id, x, y, true);
                            }, 450);
                          }} onPointerMove={event => {
                            const origin = messagePressOrigin.current;
                            if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) cancelMessagePress();
                          }} onPointerUp={cancelMessagePress} onPointerCancel={cancelMessagePress} onPointerLeave={cancelMessagePress} onClickCapture={event => {
                            // Lifting the finger after a long press must not also open a link or image.
                            if (!messagePressFired.current || !event.currentTarget.contains(event.target as Node)) return;
                            messagePressFired.current = false;
                            event.preventDefault();
                            event.stopPropagation();
                          }} onContextMenu={event => {
                            if (messageSelectionMode || !event.currentTarget.contains(event.target as Node)) return;
                            event.preventDefault();
                            const touch = messagePressOrigin.current !== null || messagePressFired.current;
                            if (messagePressFired.current) return;
                            if (touch) messagePressFired.current = true;
                            cancelMessagePress();
                            openMessageMenu(item.id, event.clientX, event.clientY, touch);
                          }}>
                            {item.forwarded_from && <small className="message-forwarded-label">Forwarded from {item.forwarded_from_name || profilesById[item.sender]?.name || 'a Qlipzagram member'}</small>}
                            {!mine && selectedConversation?.is_group && <strong className="message-sender-name">{getChatName(item.sender, profilesById[item.sender]?.name ?? 'Member')}<VerifiedMark badge={profilesById[item.sender]?.verification_badge} /></strong>}
                            {item.reply_to && <div className="reply-preview">{parentMessage?.content ?? 'Replied to a message'}</div>}
                            {editingMessageId === item.id ? <AppForm className="message-edit-form" onSubmit={event => { event.preventDefault(); void editMessage(item.id); }}>
                              <FormInput autoFocus value={editMessageDraft} onChange={event => setEditMessageDraft(event.target.value)} maxLength={4000} />
                              <button className="button button-small">Save</button><button type="button" className="text-button" onClick={() => setEditingMessageId('')}>Cancel</button>
                            </AppForm> : <>
                              {item.message_type === 'image' && (item.attachment_url ? <img className="chat-attachment-image" src={item.attachment_url} alt="Shared image" loading="lazy" decoding="async" onClick={event => { event.stopPropagation(); if (messageSelectionMode) toggleMessageSelected(item.id); else setChatImage(item.attachment_url!); }} /> : <span>Image unavailable</span>)}
                              {item.message_type === 'video' && (item.attachment_url ? <video preload="none" className="chat-attachment-video" src={item.attachment_url} controls playsInline /> : <span>Video unavailable</span>)}
                              {item.message_type === 'file' && (item.attachment_url ? <a className="chat-file-attachment" href={item.attachment_url} target="_blank" rel="noopener noreferrer" download={item.content}><Icon name="link" size={18}/><span><strong>{item.content || 'Download file'}</strong><small>{item.attachment_mime ?? 'Document attachment'}</small></span></a> : <span>File unavailable</span>)}
                              {item.message_type === 'voice' && (item.attachment_url ? <div className="voice-message-player"><audio controls preload="metadata" src={item.attachment_url} onPlay={event => { setActiveVoiceId(item.id); event.currentTarget.playbackRate = voicePlaybackRate; }} onRateChange={event => { if (activeVoiceId === item.id) setVoicePlaybackRate(event.currentTarget.playbackRate); }} /><FormSelect aria-label="Voice note playback speed" value={activeVoiceId === item.id ? voicePlaybackRate : 1} onChange={event => { const rate = Number(event.target.value); setVoicePlaybackRate(rate); const audio = event.currentTarget.parentElement?.querySelector('audio'); if (audio) audio.playbackRate = rate; }}><option value="1">1×</option><option value="1.5">1.5×</option><option value="2">2×</option></FormSelect><small>{item.duration_seconds ?? 0}s</small></div> : <span>Voice note unavailable</span>)}
                              {(item.message_type === 'text' || item.message_type === 'link' || item.message_type === 'post' || item.message_type === 'reel') && <p className="chat-message-text">{item.content}</p>}
                              {item.shared_post_id && <button type="button" className="shared-post-link shared-post-preview" onClick={() => void openSharedPost(item)}>
                                {sharedPostDetails[item.shared_post_id]?.thumbnail_url && <SignedImage src={sharedPostDetails[item.shared_post_id].thumbnail_url!} alt=""/>}
                                <span><strong>{item.message_type === 'reel' ? 'Shared a Reel' : 'Shared a post'}</strong><small>{sharedPostDetails[item.shared_post_id]?.owner_name ?? 'Tap to open'}{sharedPostDetails[item.shared_post_id]?.content ? ` · ${sharedPostDetails[item.shared_post_id].content}` : ''}</small></span><Icon name="arrow-up-right" size={16}/>
                              </button>}
                              {item.shared_profile_id && <button type="button" className="shared-contact-card" onClick={() => openProfile(item.shared_profile_id!)}><Avatar name={profilesById[item.shared_profile_id]?.name ?? item.content} src={profilesById[item.shared_profile_id]?.avatar_url}/><span><strong>{profilesById[item.shared_profile_id]?.name ?? 'Qlipzagram member'}</strong><small>@{profilesById[item.shared_profile_id]?.username ?? 'member'}</small></span><span className="shared-contact-open">View profile</span></button>}
                              {item.edited_at && <small className="message-edited">Edited</small>}
                            </>}
                            {itemReactions.length > 0 && <div className="message-reactions">
                              {itemReactions.map(reaction => <button type="button" className={reaction.user_id === session.user.id ? 'message-reaction mine' : 'message-reaction'} key={`${reaction.user_id}-${reaction.reaction}`} onClick={() => void toggleMessageReaction(item.id, reaction.reaction)}>{reaction.reaction}</button>)}
                            </div>}
                            <div className="message-footer"><time>{formatMessageTime(item.created_at)}</time>{mine && <span className={receiptRows.some(receipt => receipt.read_at) ? 'message-ticks read' : 'message-ticks'} role="img" aria-label={receiptRows.some(receipt => receipt.read_at) ? 'Seen' : 'Sent'} title={receiptRows.some(receipt => receipt.read_at) ? 'Seen' : 'Sent'}><svg viewBox="0 0 18 12" width="16" height="11"><path d="M1 6.5 4.5 10 11.5 2" />{receiptRows.length > 0 && <path d="M8 9.2 8.8 10 16.5 2" />}</svg></span>}</div>
                            {messageMenu?.id === item.id && createPortal(<>
                              <div className="msg-menu-scrim" onPointerDown={() => { messageMenuArmed.current = true; }} onClick={() => { if (messageMenuArmed.current) setMessageMenu(null); }} onContextMenu={event => { event.preventDefault(); setMessageMenu(null); }} />
                              <div className="msg-menu" role="menu" ref={node => {
                                // Measure the real menu so it always stays on screen.
                                if (!node) return;
                                const { offsetWidth: width, offsetHeight: height } = node;
                                const above = messageMenu.y - height - 14;
                                const top = messageMenu.touch && above >= 8 ? above : messageMenu.touch ? messageMenu.y + 14 : messageMenu.y;
                                node.style.left = `${Math.max(8, Math.min(messageMenu.touch ? messageMenu.x - width / 2 : messageMenu.x, window.innerWidth - width - 8))}px`;
                                node.style.top = `${Math.max(8, Math.min(top, window.innerHeight - height - 8))}px`;
                              }} onPointerDown={() => { messageMenuArmed.current = true; }} onClickCapture={event => { if (!messageMenuArmed.current && event.detail !== 0) { event.preventDefault(); event.stopPropagation(); } }} onContextMenu={event => event.preventDefault()} onClick={event => { if ((event.target as HTMLElement).closest('button')) setMessageMenu(null); }}>
                                <div className="msg-menu-reactions">{reactionOptions.map(reaction => <button type="button" key={reaction} className={myReaction === reaction ? 'active' : ''} onClick={() => void toggleMessageReaction(item.id, reaction)} aria-label={`React ${reaction}`}>{reaction}</button>)}</div>
                                <button type="button" role="menuitem" onClick={() => setReplyToMessage(item)}>Reply</button>
                                <button type="button" role="menuitem" onClick={() => void copyMessage(item.content)}>Copy</button>
                                <button type="button" role="menuitem" onClick={() => { setSelectedMessageIds(new Set()); setForwardContactUserId(''); setForwardNote(''); setForwardMessageId(item.id); setForwardRecipientIds(new Set()); setForwardSearch(''); }}>Forward</button>
                                <button type="button" role="menuitem" onClick={() => { setMessageSelectionMode(true); setSelectedMessageIds(new Set([item.id])); }}>Select</button>
                                {mine && item.message_type === 'text' && <button type="button" role="menuitem" onClick={() => { setEditingMessageId(item.id); setEditMessageDraft(item.content); }}>Edit</button>}
                                <button type="button" role="menuitem" className="danger" onClick={() => void hideMessage(item.id)}>Delete for me</button>
                                {mine && <button type="button" role="menuitem" className="danger" onClick={() => { if (window.confirm('Delete this message for everyone?')) void deleteMessage(item.id); }}>Delete for everyone</button>}
                                {!mine && <button type="button" role="menuitem" className="danger" onClick={() => setReportTarget({ userId: item.sender, messageId: item.id })}>Report</button>}
                              </div>
                            </>, document.body)}
                          </div>
                          {!messageSelectionMode && <button type="button" className="message-more-button" aria-label="Message options" aria-haspopup="menu" aria-expanded={messageMenu?.id === item.id} onClick={event => { const box = event.currentTarget.getBoundingClientRect(); openMessageMenu(item.id, mine ? box.right - 240 : box.left, box.bottom + 4); }}>⋮</button>}
                          </article>
                        </Fragment>;
                      }) : <p className="muted">Loading conversation…</p>}
                      {messagesReady && !visibleMessages.length && !messageSearchLoading && <p className="muted">{messageSearch ? messageSearch.trim().length < 2 ? 'Enter at least 2 characters to search.' : messageSearchError ? 'Message search could not be completed.' : 'No messages match your search.' : 'Start the conversation.'}</p>}
                      {typingMember && <p className="typing-indicator">{typingMember} is typing…</p>}
                    </div>
                    {chatImage && createPortal(<div className="chat-lightbox" role="dialog" aria-modal="true" aria-label="Image" onClick={() => setChatImage('')}>
                      <img src={chatImage} alt="Shared image, full size" onClick={event => event.stopPropagation()} />
                      <div className="chat-lightbox-bar"><a href={chatImage} target="_blank" rel="noopener noreferrer" onClick={event => event.stopPropagation()}>Open original</a><button type="button" aria-label="Close image">✕</button></div>
                    </div>, document.body)}
                    {replyToMessage && <div className="replying-to"><span>Replying to: {replyToMessage.content}</span><button className="text-button" onClick={() => setReplyToMessage(null)}>Cancel</button></div>}
                    {selectedConversation?.status === 'accepted' ? <>
                      <FormInput ref={fileInputRef} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" onChange={handleMessageFile} />
                      <FormInput ref={cameraFileInputRef} className="visually-hidden" type="file" accept="image/*" capture="environment" onChange={handleMessageFile} aria-label="Take and send a photo" />
                      <AppForm className="message-composer" onSubmit={sendMessage}>
                        <button type="button" className="icon-button" aria-label="Take a photo" title="Take a photo" disabled={attachmentUploading} onClick={() => cameraFileInputRef.current?.click()}><Icon name="camera"/></button>
                        {!voiceRecording && !voiceBlob && <button type="button" className="icon-button" aria-label="Record voice note" title="Record voice note" onClick={() => void startVoiceRecording()}><span aria-hidden="true">🎙</span></button>}
                        <button type="button" className="icon-button" aria-label="Add emoji" title="Add emoji" onClick={() => setMessageDraft(value => `${value}🙂`)}>☺</button>
                        <button type="button" className="icon-button" aria-label="Attach image or video" title="Attach image or video" disabled={attachmentUploading} onClick={() => fileInputRef.current?.click()}>＋</button>
                        <FormInput value={messageDraft} onChange={event => { setMessageDraft(event.target.value); sendTyping(Boolean(event.target.value)); }} placeholder="Write a message" maxLength={4000} aria-label="Write a message" />
                        <button className="button button-small" disabled={attachmentUploading || !messageDraft.trim()}>Send</button>
                      </AppForm>
                      <div className="voice-composer">
                        {!voiceRecording && !voiceBlob && <button className="button button-outline button-small" onClick={() => void startVoiceRecording()}>🎙 Record voice</button>}
                        {voiceRecording && <><strong className="recording-indicator">● Recording {formatMediaTime(voiceSeconds)}</strong><button className="button button-outline button-small" onClick={pauseVoiceRecording}>{voicePaused ? 'Resume' : 'Pause'}</button><button className="button button-small" onClick={stopVoiceRecording}>Stop</button><button className="text-button danger" onClick={discardVoiceRecording}>Discard</button></>}
                        {voiceBlob && <><audio controls src={voicePreviewUrl} /><span className="muted small">{formatMediaTime(voiceSeconds)}</span><button className="button button-small" disabled={attachmentUploading} onClick={() => void sendVoiceMessage()}>{attachmentUploading ? 'Sending…' : 'Send voice'}</button><button className="text-button danger" onClick={discardVoiceRecording}>Delete</button></>}
                        {attachmentUploading && <span className="muted small">Uploading private media…</span>}
                      </div>
                    </> : <p className="muted request-composer-note">Accept this request before replying.</p>}
                  </>
                ) : <div className="empty-state"><span className="empty-icon">◌</span><h2>Your messages</h2><p className="muted">Choose a conversation or contact someone from a listing.</p><button className="button" onClick={() => setNewMessageOpen(true)}>New message</button></div>}
              </div>
            </section>
          ) : currentPath === '/ads' ? (
            <section className="stack">
              <div className="card info-card"><strong>Campaign manager</strong><p className="muted small">Submit image or video ads for review. Approved campaigns are paced against their budget and schedule, with a three-impression-per-viewer daily limit. Charges are recorded in Qlipzagram campaign analytics; external payment processing is not configured.</p></div>
              <button className="button self-start" onClick={() => setCreateKind('ad')}>＋ Create campaign</button>
              {!campaigns.length && <EmptyState title="No campaigns yet" text="Create an ad campaign and submit it for moderation review." />}
              {campaigns.map(campaign => (
                <article className="card campaign-card" key={campaign.id}>
                  <div className="row"><div className="grow"><span className="eyebrow">CAMPAIGN · {campaign.audience}</span><h3>{campaign.title}</h3></div><span className={`status-pill status-${campaign.review_status}`}>{campaign.review_status}</span></div>
                  {campaign.media_url && (campaign.media_type === 'video' ? <video preload="none" className="campaign-preview" src={campaign.media_url} controls muted playsInline /> : <img className="campaign-preview" src={campaign.media_url} alt={campaign.title} />)}
                  <p>{campaign.content}</p><p className="muted">Budget Rs {Number(campaign.budget).toLocaleString()} · Spent Rs {Number(campaign.spent ?? 0).toLocaleString()} · Ends {campaign.ends_at ? new Date(campaign.ends_at).toLocaleDateString() : 'not scheduled'}</p>
                  {campaign.rejection_reason && <p className="status-message">Review note: {campaign.rejection_reason}</p>}
                  {campaign.destination_url && <a href={safeHttpUrl(campaign.destination_url) ?? undefined} target="_blank" rel="noopener noreferrer">{campaign.destination_url}</a>}
                  {(() => {
                    const stats = campaignAnalytics.find(item => item.campaign_id === campaign.id);
                    return stats ? <div className="campaign-analytics"><span>Impressions <strong>{Number(stats.impressions).toLocaleString()}</strong></span><span>Clicks <strong>{Number(stats.clicks).toLocaleString()}</strong></span><span>CTR <strong>{Number(stats.ctr).toFixed(2)}%</strong></span><span>Remaining <strong>Rs {Number(stats.remaining_budget).toLocaleString()}</strong></span></div> : null;
                  })()}
                  {(() => {
                    const daily = campaignDailyAnalytics.filter(item => item.campaign_id === campaign.id).slice(0, 14).reverse();
                    const max = Math.max(1, ...daily.map(item => Number(item.impressions)));
                    return daily.length ? <div className="campaign-trend" aria-label="Daily campaign impressions and clicks for the last 14 days">
                      {daily.map(day => <div className="campaign-trend-row" key={day.activity_date}>
                        <time>{new Date(`${day.activity_date}T00:00:00Z`).toLocaleDateString(undefined, { month: 'short', day: 'numeric', timeZone: 'UTC' })}</time>
                        <span className="campaign-trend-track"><i style={{ width: `${Math.max(2, Number(day.impressions) / max * 100)}%` }} /><b style={{ width: `${Math.max(Number(day.clicks) ? 2 : 0, Number(day.clicks) / max * 100)}%` }} /></span>
                        <span className="muted tiny">{day.impressions} impressions · {day.clicks} clicks</span>
                      </div>)}
                    </div> : null;
                  })()}
                  <div className="row">
                    {campaign.review_status === 'approved' && <button className="button button-outline button-small" onClick={() => void toggleCampaign(campaign)}>{campaign.status === 'active' ? 'Pause campaign' : 'Resume campaign'}</button>}
                    <button className="text-button danger" onClick={() => void deleteCampaign(campaign)}>Delete</button>
                  </div>
                </article>
              ))}
            </section>
          ) : currentPath === '/marketplace' ? (
            <MarketplaceSection
              db={db}
              userId={session.user.id}
              isAdmin={isAdmin}
              userCity={userCity}
              userCountry={userCountry}
              cityDetecting={cityDetecting}
              onDetectCity={() => void handleDetectCity()}
              onCityChange={handleCityChange}
              onCountryChange={handleCountryChange}
              onOpenConversation={openMarketplaceOrderConversation}
              savedProductIds={savedProductIds}
              onToggleSaveProduct={id => toggleCatalogSaved('product', id)}
              onNotify={setMessage}
              initialSearch={catalogSearch}
              initialProductId={searchResultProductId}
            />
          ) : currentPath === '/jobs' ? (
            <JobsSection
              db={db}
              userId={session.user.id}
              userEmail={session.user.email ?? ''}
              isAdmin={isAdmin}
              initialJobId={jobTargetId}
              onInitialJobOpened={() => setJobTargetId('')}
              savedJobIds={savedJobIds}
              onToggleSaveJob={id => toggleCatalogSaved('job', id)}
              onNotify={setMessage}
            />
          ) : currentPath === '/notifications' ? (
            <NotificationsSection
              db={db}
              userId={session.user.id}
              notifications={notifications}
              profilesById={profilesById}
              followRequests={followRequests}
              followingIds={[...following]}
              onFollowBack={id => void toggleFollow(id)}
              onMarkRead={id => void markNotificationRead(id)}
              onMarkAllRead={() => void markAllNotificationsRead()}
              onRespondFollowRequest={(reqId, accept) => void respondFollowRequest(reqId, accept)}
              onOpenTarget={openNotificationTarget}
            />
          ) : currentPath === '/admin/login' ? (
            <SuperAdminAccess db={db} userId={session.user.id} email={session.user.email ?? ''} isAdmin={isAdmin} onGranted={() => { setIsAdmin(true); navigate('/admin/dashboard'); }} onReturn={() => navigate('/')} onLogout={() => { setIsAdmin(false); navigate('/admin/login'); }} />
          ) : currentPath === '/admin' || currentPath === '/admin/dashboard' ? (
            isAdmin ? <section className="admin-protected-view"><div className="admin-session-strip"><span><strong>Super Admin</strong><small>Session expires automatically after 30 minutes</small></span><button type="button" className="button button-outline button-small" onClick={async () => { const { error } = await db.rpc('logout_super_admin'); if (error) setMessage(`Secure admin logout failed: ${error.message}`); else { setIsAdmin(false); navigate('/admin/login'); } }}>Admin logout</button></div><AdminDashboard db={db} onNotify={setMessage} onOpenProfile={openProfile} /></section>
              : <SuperAdminAccess db={db} userId={session.user.id} email={session.user.email ?? ''} onGranted={() => { setIsAdmin(true); navigate('/admin/dashboard'); }} onReturn={() => navigate('/')} />
          ) : currentPath === '/saved' ? (
            <SavedSection
              db={db}
              savedProductIds={savedProductIds}
              savedServiceIds={savedServiceIds}
              savedJobIds={savedJobIds}
              onToggleSaveProduct={id => toggleCatalogSaved('product', id)}
              onToggleSaveService={id => toggleCatalogSaved('service', id)}
              onToggleSaveJob={id => toggleCatalogSaved('job', id)}
              onNavigate={navigate}
              postsContent={
                <div className="stack">
                  {posts.filter(post => savedItems.has(`post:${post.id}`) && post.media_type !== 'video').map(post => (
                    <PostCard key={post.id} post={post} comments={comments[post.id] ?? []} commentCount={commentCounts[post.id] ?? null} commentsLoaded={commentsLoaded.has(post.id)} commentsLoading={commentsLoading.has(post.id)} hasMoreComments={commentsHaveMore[post.id] ?? false} onLoadComments={() => void loadPostComments(post.id)} liked={likedPosts.has(post.id)} saved following={following.has(post.owner)} canFollow={post.owner !== session.user.id} isOwner={post.owner === session.user.id} currentUserId={session.user.id}
                      onLike={() => void toggleLike(post)} onSave={() => void toggleSaved('post', post.id)}
                      onFollow={() => void toggleFollow(post.owner)} onComment={(content, parentId) => addComment(post.id, content, parentId)} onDeletePost={() => void deletePost(post)} onDeleteComment={commentId => void deleteComment(post.id, commentId)} onEditComment={(commentId, content) => editComment(post.id, commentId, content)} onProfile={openProfile} onOpenReel={openReel} onShare={() => shareReel(post)} onShowLikes={() => void showPostLikes(post.id)} onReport={() => void reportEntity('post', post.id, post.owner)} onHashtag={tag => searchForHashtag(tag, true)} {...postCardMenuProps(post)} />
                  ))}
                  {!posts.some(post => savedItems.has(`post:${post.id}`) && post.media_type !== 'video') && <EmptyState title="No saved posts" text="Save posts from the feed to view them here." />}
                </div>
              }
              reelsContent={(() => {
                const savedReels = posts.filter(post => savedItems.has(`post:${post.id}`) && post.media_type === 'video');
                if (!savedReels.length) return <EmptyState title="No saved reels" text="Save reels to view them here." />;
                return <div className="profile-media-grid profile-reels-grid">
                  {savedReels.map(post => (
                    <button type="button" key={post.id} className="profile-media-tile" onClick={() => openReel(post.id)} aria-label={`Open reel by ${post.owner_name}`}>
                      <SignedVideo src={post.media_url} muted playsInline preload={post.thumbnail_url ? 'none' : 'metadata'} poster={post.thumbnail_url ?? undefined} />
                      <span className="profile-reel-play" aria-hidden="true">▶</span>
                      <span className="profile-media-overlay"><span>♥ {post.like_count}</span><span>▢ {comments[post.id]?.length ?? 0}</span></span>
                    </button>
                  ))}
                </div>;
              })()}
            />
          ) : currentPath === '/drafts' ? (
            <section className="post-drafts-page">
              <div className="post-drafts-heading"><div><p className="eyebrow">YOUR CONTENT</p><h2>Post drafts</h2><p className="muted small">Continue editing a saved post whenever you’re ready.</p></div><button type="button" className="button" onClick={() => { setEditingPost(null); setPostDraftToEdit(null); setCreateKind('post'); }}>Create post</button></div>
              {postDraftsLoading ? <div className="post-drafts-grid" aria-label="Loading drafts">{[0,1,2].map(item => <div className="post-draft-skeleton" key={item}/>)}</div> : postDrafts.length ? <div className="post-drafts-grid">{postDrafts.map(draft => <article className="card post-draft-card" key={draft.id}>
                {draft.media[0] && (draft.media[0].media_type === 'video' ? <video preload="none" className="post-draft-thumb" src={draft.media[0].url} poster={draft.media[0].thumbnail_url ?? undefined} muted playsInline/> : <SignedImage className="post-draft-thumb" src={draft.media[0].url} alt="Draft preview"/>)}
                <div className="post-draft-copy"><span className="muted tiny">Updated {formatDate(draft.updated_at)}</span><p>{draft.content || 'Untitled post'}</p><small className="muted">{draft.media.length} media · {draft.visibility === 'private' ? 'Followers' : draft.visibility === 'only_me' ? 'Only me' : 'Public'}</small></div>
                <div className="post-draft-actions"><button type="button" className="button button-small" onClick={() => { setPostDraftToEdit(draft); setEditingPost(null); setCreateKind('post'); }}>Continue editing</button><button type="button" className="text-button danger" onClick={() => void deletePostDraft(draft)}>Delete</button></div>
              </article>)}</div> : <div className="card post-drafts-empty"><EmptyState title="No drafts yet" text="Your saved post drafts will appear here."/><button type="button" className="button button-small" onClick={() => { setPostDraftToEdit(null); setCreateKind('post'); }}>Create a post</button></div>}
            </section>
          ) : currentPath === '/communities' ? (
            <section className="stack">
              <div className="listing-grid">
                {communities.map(listing => listingCard(listing))}
              </div>
              {!communities.length &&
                <EmptyState title="Nothing here yet" text="Be the first to publish something in this section." />}
            </section>
          ) : (
            <section className="feed-layout">
              <div className="feed-column">
                {currentPath === '/' && <nav className="home-feed-tabs" aria-label="Home feed" role="tablist">
                  {(['newest', 'trending', 'following'] as const).map(mode => <button key={mode} type="button" role="tab" aria-selected={homeFeedMode === mode} className={homeFeedMode === mode ? 'active' : ''} onClick={() => {
                    setHomeFeedMode(mode);
                    if (mode === 'following' && !homeFollowingPosts.length) void loadMoreHomeFollowing(true);
                  }}>{mode[0].toUpperCase() + mode.slice(1)}</button>)}
                  <span className="home-feed-tab-indicator" style={{ transform: `translateX(${(['newest', 'trending', 'following'] as const).indexOf(homeFeedMode) * 100}%)` }} aria-hidden="true" />
                </nav>}
                {currentPath === '/' && <div className="card story-rail" aria-label="Stories and statuses">
                  <button type="button" className="story-add" onClick={event => {
                    const own = stories.findIndex(story => story.owner === session.user.id);
                    if (own < 0 || (event.target as HTMLElement).closest('i, .story-add-plus')) setCreateKind('story');
                    else setStoryViewerIndex(own);
                  }} aria-label="Add a story or status">
                    <span className="story-avatar"><Avatar name={profile?.name ?? 'You'} src={profile?.avatar_url} /><span className="story-add-plus">＋</span></span>
                    <strong>Your story</strong>
                  </button>
                  {storyOwnerIds.filter(ownerId => ownerId !== session.user.id).map(ownerId => {
                    const index = stories.findIndex(story => story.owner === ownerId);
                    const item = stories[index];
                    return <button type="button" className="story-add" key={ownerId} onClick={() => setStoryViewerIndex(index)}>
                      <span className="story-avatar story-avatar-active"><Avatar name={item.owner_name} src={item.owner_avatar_url} /></span>
                      <strong>{item.owner_name}</strong>
                    </button>;
                  })}
                  {!stories.length && <span className="muted tiny story-empty">Stories and statuses disappear after 24 hours.</span>}
                </div>}
                {currentPath === '/' && db && <NewYearCountdownBanner db={db} />}
                {currentPath === '/' && <AppForm className="card home-post-composer" onSubmit={event => { event.preventDefault(); setPostUploadIntent(null); setCreateKind('post'); }}>
                  <Avatar name={profile?.name ?? 'Member'} src={profile?.avatar_url} size="large" />
                  <div className="home-composer-main"><FormTextarea value={homeComposerText} onChange={event => setHomeComposerText(event.target.value)} maxLength={3000} rows={2} placeholder="What are you working on today?" aria-label="Post caption" />
                    <div className="home-composer-actions"><div className="home-composer-tools"><button type="button" className="home-composer-tool" onClick={() => { setPostUploadIntent('image'); setCreateKind('post'); }}><Icon name="camera" size={18} />Image</button><button type="button" className="home-composer-tool" onClick={() => { setPostUploadIntent('video'); setCreateKind('post'); }}><Icon name="clapperboard" size={18} />Video</button><button type="button" className="home-composer-tool" onClick={() => setTextOpen(true)}>📝 Text</button>{db && <PollCreate db={db} text={homeComposerText} />}<div className="home-emoji-wrap"><button type="button" className="home-composer-tool" aria-expanded={homeEmojiOpen} onClick={() => setHomeEmojiOpen(open => !open)}>☺ Emoji</button>{homeEmojiOpen && <div className="home-emoji-menu" role="group" aria-label="Choose an emoji">{['🙂', '❤️', '🎉', '🔥', '💡', '🙌'].map(emoji => <button type="button" key={emoji} onClick={() => { setHomeComposerText(current => `${current}${current && !current.endsWith(' ') ? ' ' : ''}${emoji}`); setHomeEmojiOpen(false); }}>{emoji}</button>)}</div>}</div></div><button type="submit" className="button home-post-button">Post</button></div>
                  </div>
                </AppForm>}
                {currentPath === '/' && db && <RecentJoineesRail db={db} userId={session.user.id} following={following} pending={pendingFollowTargets} busyIds={followBusyIds} onProfile={openProfile} onFollow={person => {
                  setProfilesById(current => ({ ...current, [person.id]: { ...(current[person.id] ?? emptyProfile(person.id)), id: person.id, username: person.username, name: person.name, avatar_url: person.avatar_url, is_private: person.is_private } }));
                  setProfileStats(current => ({ ...current, [person.id]: current[person.id] ?? { followers: person.follower_count, following: 0, posts: 0, reels: 0 } }));
                  void toggleFollow(person.id, person.is_private);
                }} />}
                {currentPath === '/explore' && <section className="explore-reels" aria-label="Explore reels">
                  <button type="button" className="explore-search-trigger" onClick={() => { setExploreSearchOpen(true); window.setTimeout(() => exploreSearchInputRef.current?.focus(), 0); }}><Icon name="search"/><span>{search || 'Search reels, people or topics'}</span></button>
                  <div className="explore-reel-grid">
                    {visibleFeedPosts.filter(post => post.media_type === 'video' && post.media_url).map(post => <button type="button" className="explore-reel-tile" key={post.id} onClick={() => openReel(post.id)} aria-label={`Watch reel by ${post.owner_name}: ${post.content || 'Video'}`}>
                      <SignedVideo src={post.media_url} poster={post.thumbnail_url ?? undefined} muted playsInline preload={post.thumbnail_url ? 'none' : 'metadata'}/>
                      <span className="explore-reel-meta"><strong>{post.owner_name}</strong><small>◉ {Number(post.view_count || 0).toLocaleString()}</small></span>
                    </button>)}
                    {!visibleFeedPosts.some(post => post.media_type === 'video' && post.media_url) && <p className="muted small explore-no-reels">{search.trim() ? 'No reels match your search.' : 'No reels to show yet.'}</p>}
                  </div>
                  {loadingMoreFeed && <p className="muted small center-copy">Loading more reels…</p>}
                  {feedPageError && <p className="status-message center-copy" role="status">{feedPageError} <button className="text-button" onClick={() => void loadMorePosts()}>Retry</button></p>}
                  {hasMoreFeed && !feedPageError && <div ref={feedSentinelRef} className="feed-sentinel" aria-hidden="true"/>}
                </section>}
                {currentPath === '/explore' && exploreSearchOpen && <section className="explore-search-screen" role="dialog" aria-modal="true" aria-label="Search Explore">
                  <AppForm className="explore-search-top" onSubmit={event => { event.preventDefault(); setExploreSearchOpen(false); }}>
                    <label className="explore-search"><Icon name="search"/><FormInput ref={exploreSearchInputRef} value={search} onChange={event => { setSearch(event.target.value); setExploreFeedMode('forYou'); }} onKeyDown={event => { if (event.key === 'Escape') setExploreSearchOpen(false); }} placeholder="Search" aria-label="Search accounts, reels and hashtags"/><button type="button" aria-label="Clear search" onClick={() => { setSearch(''); exploreSearchInputRef.current?.focus(); }} hidden={!search}>×</button></label>
                    <button type="button" className="explore-search-cancel" onClick={() => setExploreSearchOpen(false)}>Cancel</button>
                  </AppForm>
                  <div className="explore-search-results" role="listbox" aria-label="Search results">
                    {search.trim().length < 2 ? <>
                      <h2>Discover</h2><p className="muted small">Search people, reel captions and hashtags.</p>
                      {posts.filter(post => post.media_type === 'video' && post.media_url).slice(0, 8).map(post => <button type="button" role="option" aria-selected="false" className="explore-search-reel-result" key={post.id} onClick={() => { setExploreSearchOpen(false); setSearch(''); openReel(post.id); }}><SignedVideo src={post.media_url} poster={post.thumbnail_url ?? undefined} muted playsInline preload={post.thumbnail_url ? 'none' : 'metadata'}/><span><strong>{post.owner_name}</strong><small>{post.content || 'Reel'}</small></span></button>)}
                    </> : <>
                      <p className="explore-search-section-label">Accounts</p>
                      {searchPeopleLoading && <p className="muted small">Searching accounts…</p>}
                      {searchPeopleError && <p className="status-message" role="status">Account search failed: {searchPeopleError}</p>}
                      {searchPeople.map(person => <button type="button" role="option" aria-selected="false" className="explore-search-person-result" key={person.id} onClick={() => { setExploreSearchOpen(false); setSearch(''); openProfile(person.id); }}><Avatar name={person.name} src={person.avatar_url}/><span><strong>{person.name}</strong><small>@{person.username}</small></span></button>)}
                      <p className="explore-search-section-label">Reels</p>
                      {posts.filter(post => post.media_type === 'video' && post.media_url && normalizeSearchText(`${post.content} ${post.owner_name}`).includes(normalizeSearchText(search))).slice(0, 20).map(post => <button type="button" role="option" aria-selected="false" className="explore-search-reel-result" key={post.id} onClick={() => { setExploreSearchOpen(false); setSearch(''); openReel(post.id); }}><SignedVideo src={post.media_url} poster={post.thumbnail_url ?? undefined} muted playsInline preload={post.thumbnail_url ? 'none' : 'metadata'}/><span><strong>{post.owner_name}</strong><small>{post.content || 'Reel'}</small></span></button>)}
                      {!searchPeopleLoading && !searchPeople.length && !posts.some(post => post.media_type === 'video' && post.media_url && normalizeSearchText(`${post.content} ${post.owner_name}`).includes(normalizeSearchText(search))) && <p className="muted small">No accounts or reels found for “{search}”.</p>}
                    </>}
                  </div>
                </section>}
                {currentPath === '/' ? (
                  <>
                    {visibleFeedPosts.map((post, index) => {
                      const showAd = (index + 1) % 5 === 0 || index === visibleFeedPosts.length - 1;
                      const ad = showAd ? sponsoredAds[Math.floor(index / 5)] : undefined;
                      return (
                        <Fragment key={post.id}>
                          <PostCard post={post} comments={comments[post.id] ?? []} commentCount={commentCounts[post.id] ?? null} commentsLoaded={commentsLoaded.has(post.id)} commentsLoading={commentsLoading.has(post.id)} hasMoreComments={commentsHaveMore[post.id] ?? false} onLoadComments={() => void loadPostComments(post.id)} liked={likedPosts.has(post.id)}
                            saved={savedItems.has(`post:${post.id}`)} following={following.has(post.owner)} canFollow={post.owner !== session.user.id} isOwner={post.owner === session.user.id} currentUserId={session.user.id}
                            onLike={() => void toggleLike(post)} onSave={() => void toggleSaved('post', post.id)}
                            onFollow={() => void toggleFollow(post.owner)} onComment={(content, parentId) => addComment(post.id, content, parentId)} onDeletePost={() => void deletePost(post)} onDeleteComment={commentId => void deleteComment(post.id, commentId)} onEditComment={(commentId, content) => editComment(post.id, commentId, content)} onProfile={openProfile} onOpenReel={openReel} onShare={() => shareReel(post)} onShowLikes={() => void showPostLikes(post.id)} onReport={() => void reportEntity(post.media_type === 'video' ? 'reel' : 'post', post.id, post.owner)} onHashtag={tag => searchForHashtag(tag)} homeFeedPost {...postCardMenuProps(post)} />
                          {ad && <SponsoredAdCard key={`post-ad-${index}-${ad.id}`} ad={ad} placement="feed" />}
                          {index === 1 && reelPosts.length > 0 && <section className="suggested-reels" aria-label="Suggested reels">
                            <div className="suggested-reels-heading"><strong>Suggested reels</strong><button type="button" onClick={() => navigate('/reels')}>See all</button></div>
                            <div className="suggested-reels-track">
                              {reelPosts.slice(0, 8).map(reel => <button type="button" className="suggested-reel-tile" key={reel.id} onClick={() => openReel(reel.id)} aria-label={`Watch reel by ${reel.owner_name}`}>
                                <SignedVideo src={reel.media_url} poster={reel.thumbnail_url ?? undefined} muted playsInline preload={reel.thumbnail_url ? 'none' : 'metadata'} />
                                <span className="suggested-reel-play"><Icon name="play" /></span>
                              </button>)}
                            </div>
                            {reelPosts[0] && <div className="suggested-reels-creator"><button type="button" className="identity-button" onClick={() => openProfile(reelPosts[0].owner)}><Avatar name={reelPosts[0].owner_name} src={reelPosts[0].owner_avatar_url}/><span><strong>{reelPosts[0].owner_name}</strong><small>Suggested for you</small></span></button>{reelPosts[0].owner !== session.user.id && <button type="button" className="text-button" onClick={() => void toggleFollow(reelPosts[0].owner)}>{following.has(reelPosts[0].owner) ? 'Following' : 'Follow'}</button>}</div>}
                          </section>}
                        </Fragment>
                      );
                    })}
                    {!visibleFeedPosts.length && sponsoredAds.slice(0, 1).map(ad => <SponsoredAdCard key={`ad-${ad.id}`} ad={ad} placement="feed" />)}
                    {homeFeedMode === 'following' ? <>
                      {loadingHomeFollowing && <p className="muted small center-copy">Loading posts from people you follow…</p>}
                      {homeFollowingError && <p className="status-message center-copy" role="status">{homeFollowingError} <button className="text-button" onClick={() => void loadMoreHomeFollowing()}>Retry</button></p>}
                      {!loadingHomeFollowing && !homeFollowingError && !visibleFeedPosts.length && <EmptyState title={following.size ? 'No posts from followed accounts yet' : 'Your Following feed is empty'} text={following.size ? 'New posts from people you follow will show up here.' : 'Follow people to see their posts in this feed.'} />}
                      {hasMoreHomeFollowing && !homeFollowingError && <div ref={feedSentinelRef} className="feed-sentinel" aria-hidden="true" />}
                      {!hasMoreHomeFollowing && visibleFeedPosts.length > 0 && <p className="muted small center-copy">You're all caught up.</p>}
                    </> : <>
                      {loadingMoreFeed && <p className="muted small center-copy">Loading more posts…</p>}
                      {feedPageError && <p className="muted small center-copy" role="status">{feedPageError} <button className="text-button" onClick={() => void loadMorePosts()}>Retry</button></p>}
                      {!hasMoreFeed ? <p className="muted small center-copy">You're all caught up.</p> : !feedPageError && <div ref={feedSentinelRef} className="feed-sentinel" aria-hidden="true" />}
                      {!visibleFeedPosts.length && !sponsoredAds.length && <EmptyState title={normalizedSearch ? 'No results found' : 'Your feed is ready'} text={normalizedSearch ? 'Try a different search.' : 'Create the first post or explore listings shared by the community.'} />}
                    </>}
                  </>
                ) : null}
              </div>
              {currentPath === '/' ? <HomeDiscoveryRail db={db} userId={session.user.id} city={userCity} country={userCountry} profiles={profilesById} following={following} posts={visibleFeedPosts} onProfile={openProfile} onFollow={id => void toggleFollow(id)} onHashtag={tag => searchForHashtag(tag, true)} onMarketplace={value => { setCatalogSearch(value ?? ''); navigate('/marketplace'); }} onLeaderboard={() => navigate('/leaderboard')} onDiscover={() => navigate('/explore')} /> : <aside className="right-rail">
                <div className="card profile-card">
                  <button className="identity-button" onClick={() => navigate('/profile')}><Avatar name={profile?.name ?? 'Member'} src={profile?.avatar_url} size="large" /><span><strong>{profile?.name ?? 'Your profile'}</strong><span className="muted small">{profile?.headline || 'Add a headline'}</span></span></button>
                  {profile?.bio && <p className="muted small">{profile.bio}</p>}
                  <button className="button button-outline button-small" onClick={() => navigate('/profile')}>View profile</button>
                  <button className="button button-outline button-small" onClick={() => navigate('/settings')}>Edit profile</button>
                </div>
                <div className="card quick-links"><h3>Grow on Qlipzagram</h3><button onClick={() => navigate('/jobs')}>Find opportunities <span>→</span></button><button onClick={() => navigate('/business')}>Build your business page <span>→</span></button></div>
                <p className="muted tiny">Qlipzagram · Connect. Discover. Grow.</p>
              </aside>}
            </section>
          )}
        </main>
      </div>

      {currentPath !== '/messages' && !createKind && <div className="floating-messages-widget">
        {floatingMessagesOpen && <section className={`floating-messages-panel card ${floatingChatConversationId ? 'chat-open' : ''}`} aria-label="Recent messages">
          {floatingChatConversationId && selectedConversation ? <>
            <header className="floating-chat-header"><button type="button" aria-label="Back to conversations" onClick={() => setFloatingChatConversationId('')}><Icon name="arrow-left" size={17}/></button><button type="button" className="floating-chat-person" onClick={() => { setFloatingMessagesOpen(false); openProfile(selectedConversation.other_id); }}><Avatar name={selectedConversation.other_name} src={selectedConversation.other_avatar_url}/><span><strong>{selectedConversation.is_group ? selectedConversation.title || selectedConversation.other_name : selectedConversation.other_name}</strong><small>{onlineUserIds.has(selectedConversation.other_id) ? 'Online' : 'Conversation'}</small></span></button><div className="floating-message-tools"><button type="button" aria-label="Expand to full Inbox" title="Expand to full Inbox" onClick={() => { setInboxTab(selectedConversation.status === 'pending' ? 'requests' : selectedConversation.is_group ? 'groups' : 'messages'); setMobileChatOpen(true); setFloatingMessagesOpen(false); navigate('/messages'); }}><Icon name="arrow-up-right" size={16}/></button><button type="button" aria-label="Close messages" onClick={() => setFloatingMessagesOpen(false)}><Icon name="close" size={16}/></button></div></header>
            {selectedConversation.status === 'pending' && <div className="floating-message-request"><strong>Message request</strong><div><button type="button" className="button button-small" onClick={() => void respondToRequest(selectedConversation.id, true)}>Accept</button><button type="button" className="button button-outline button-small" onClick={() => void respondToRequest(selectedConversation.id, false)}>Decline</button></div></div>}
            <div className="floating-chat-messages" aria-live="polite">
              {!messagesReady && <p className="muted small center-copy">Loading conversation…</p>}
              {messagesReady && !messages.length && <p className="muted small center-copy">Start the conversation.</p>}
              {messages.slice(-30).map(item => <article className={`floating-chat-bubble ${item.sender === session.user.id ? 'own' : ''}`} key={item.id}>
                {item.shared_post_id && <button type="button" className="floating-shared-reel" onClick={() => void openSharedPost(item)}>{sharedPostDetails[item.shared_post_id]?.thumbnail_url && <SignedImage src={sharedPostDetails[item.shared_post_id].thumbnail_url!} alt=""/>}<span><strong>{item.message_type === 'reel' ? 'Shared Reel' : 'Shared post'}</strong><small>{sharedPostDetails[item.shared_post_id]?.owner_name ?? 'Tap to open'}</small></span><Icon name="arrow-up-right" size={15}/></button>}
                {!item.shared_post_id && item.message_type === 'image' && item.attachment_url && <img src={item.attachment_url} alt="Shared image" loading="lazy" decoding="async"/>}
                {!item.shared_post_id && item.message_type === 'video' && item.attachment_url && <video preload="none" src={item.attachment_url} controls playsInline/>}
                {!item.shared_post_id && item.message_type !== 'image' && item.message_type !== 'video' && <p>{item.content}</p>}
                <time>{formatMessageTime(item.created_at)}</time>
              </article>)}
            </div>
            {selectedConversation.status === 'accepted' && <AppForm className="floating-chat-composer" onSubmit={sendMessage}><button type="button" aria-label="Add emoji" onClick={() => setMessageDraft(value => `${value}🙂`)}>☺</button><FormInput aria-label="Write a message" value={messageDraft} onChange={event => setMessageDraft(event.target.value)} placeholder="Write a message…" maxLength={4000}/><button type="submit" aria-label="Send message" disabled={!messageDraft.trim()}><Icon name="send" size={17}/></button></AppForm>}
          </> : <>
            <header><div><strong>Messages</strong><small>{unreadConversationCount ? `${unreadConversationCount} unread` : 'Your recent conversations'}</small></div><div className="floating-message-tools"><button type="button" aria-label="Open full Inbox" title="Open full Inbox" onClick={() => { setFloatingMessagesOpen(false); setNewMessageOpen(false); navigate('/messages'); }}><Icon name="arrow-up-right" size={16}/></button><button type="button" aria-label="Close messages" onClick={() => setFloatingMessagesOpen(false)}><Icon name="close" size={16}/></button></div></header>
            <label className="floating-message-search"><Icon name="search" size={16}/><FormInput value={floatingMessagesSearch} onChange={event => setFloatingMessagesSearch(event.target.value)} placeholder="Search conversations" aria-label="Search conversations"/></label>
            <div className="floating-message-list">
              {floatingConversationRows.map(conversation => <button type="button" className="floating-message-row" key={conversation.id} onClick={() => { setFloatingChatConversationId(conversation.id); setActiveConversation(conversation.id); setMessages([]); setMessagesReady(false); setFloatingMessagesOpen(true); }}>
                <Avatar name={conversation.other_name} src={conversation.other_avatar_url}/><span className="floating-message-copy"><strong>{conversation.other_name}</strong><small>{conversation.last_message || (conversation.is_group ? 'Group conversation' : `@${conversation.other_username}`)}</small></span><time>{conversation.last_message_at ? formatMessageTime(conversation.last_message_at) : ''}</time>{conversation.unread_count > 0 && <i aria-label={`${conversation.unread_count} unread messages`}>{conversation.unread_count > 9 ? '9+' : conversation.unread_count}</i>}
              </button>)}
              {!conversations.length && <div className="floating-message-empty"><Icon name="message"/><strong>No conversations yet</strong><small>Messages from your Qlipzagram community will appear here.</small></div>}
              {!!conversations.length && !floatingConversationRows.length && <p className="muted small center-copy">No conversations match that search.</p>}
            </div>
            <button type="button" className="floating-message-compose" onClick={() => { setNewMessageOpen(true); setFloatingMessagesOpen(false); navigate('/messages'); }}>New message</button>
          </>}
        </section>}
        <button type="button" className={`floating-messages-trigger ${floatingMessagesOpen ? 'open' : ''}`} aria-expanded={floatingMessagesOpen} onClick={() => setFloatingMessagesOpen(open => !open)}>
          <span className="floating-message-icon"><Icon name="message"/></span><strong>Messages</strong>
          {conversations.slice(0, 3).map(conversation => <span className="floating-message-avatar" key={conversation.id}><Avatar name={conversation.other_name} src={conversation.other_avatar_url}/></span>)}
          {unreadConversationCount > 0 && <b>{unreadConversationCount > 99 ? '99+' : unreadConversationCount}</b>}
        </button>
      </div>}

      {activeStory && <div className="modal-backdrop story-backdrop" role="presentation" onClick={() => setStoryViewerIndex(-1)}>
        <section className="modal card story-viewer" role="dialog" aria-modal="true" aria-label={`${activeStory.owner_name}'s story`} onClick={event => event.stopPropagation()}>
          <div className="row story-viewer-heading">
            <button type="button" className="identity-button story-owner-button" onClick={() => { setStoryViewerIndex(-1); openProfile(activeStory.owner); }}><Avatar name={activeStory.owner_name} src={activeStory.owner_avatar_url} /><strong>{activeStory.owner_name}</strong></button>
            <div className="row">
              {activeStory.owner === session.user.id && <details className="profile-more" key={activeStory.id}><summary aria-label="Story options">⋮</summary><div><button type="button" className="text-button danger" onClick={() => void deleteStory(activeStory.id)}>Delete</button></div></details>}
              <button type="button" className="icon-button" aria-label="Close story" onClick={() => setStoryViewerIndex(-1)}>×</button>
            </div>
          </div>
          <div className="story-media">
            {activeStory.media_url && (activeStory.media_type === 'video'
              ? <SignedVideo src={activeStory.media_url} controls playsInline className="story-video" />
              : <SignedImage src={activeStory.media_url} alt={activeStory.caption || 'Story photo'} className="story-image" />)}
            {!activeStory.media_url && <p className="story-text-status">{activeStory.caption}</p>}
          </div>
          {activeStory.caption && activeStory.media_url && <p className="story-caption">{activeStory.caption}</p>}
          {activeStory.audio_url && <div className="story-audio"><span>♪ Music / audio</span><SignedAudio src={activeStory.audio_url} /></div>}
          {activeStory.shared_reel && <article className="story-shared-reel">
            {activeStory.shared_reel.thumbnail_url
              ? <SignedImage src={activeStory.shared_reel.thumbnail_url} alt="Shared Reel preview" />
              : activeStory.shared_reel.media_url && <SignedVideo src={activeStory.shared_reel.media_url} muted playsInline preload="metadata" />}
            <div><strong>Original Reel by {activeStory.shared_reel.owner_name}</strong>{activeStory.shared_reel.content && <p>{activeStory.shared_reel.content}</p>}<button type="button" className="button button-small" onClick={() => openSharedStoryReel(activeStory.shared_reel!.id)}>Watch original Reel</button></div>
          </article>}
          <div className="row story-navigation">
            <button type="button" className="button button-outline button-small" disabled={storyViewerIndex <= 0} onClick={() => setStoryViewerIndex(index => Math.max(0, index - 1))}>Previous</button>
            <span className="muted tiny">{storyViewerIndex + 1} / {stories.length}</span>
            <button type="button" className="button button-outline button-small" disabled={storyViewerIndex >= stories.length - 1} onClick={() => setStoryViewerIndex(index => Math.min(stories.length - 1, index + 1))}>Next</button>
          </div>
        </section>
      </div>}
      {newMessageOpen && <div className="modal-backdrop new-message-backdrop" role="presentation" onClick={() => setNewMessageOpen(false)}>
        <section className="modal card dm-picker" role="dialog" aria-modal="true" aria-label="New message" onClick={event => event.stopPropagation()}>
          <div className="profile-section-heading"><h2>New message</h2><button className="text-button" onClick={() => setNewMessageOpen(false)}>Close</button></div>
          <label className="field-label">Search by name or username<FormInput autoFocus value={newMemberQuery} onChange={event => setNewMemberQuery(event.target.value)} placeholder="Type at least 2 characters" /></label>
          <div className="dm-picker-results">
            {messagePeople.map(person => <button className="dm-person-option" key={person.id} disabled={messageBusy} onClick={() => void startConversation(person.id)}>
              <Avatar name={person.name} src={person.avatar_url} /><span><strong>{person.name}</strong><small>@{person.username}</small></span><span className="muted">Message</span>
            </button>)}
            {newMemberQuery.trim().length >= 2 && !messagePeople.length && <p className="muted small">No matching members.</p>}
          </div>
        </section>
      </div>}
      {newGroupOpen && <div className="modal-backdrop" role="presentation" onClick={() => { setNewGroupOpen(false); setGroupInviteMode(false); setSelectedGroupMembers([]); setNewGroupTitle(''); setNewMemberQuery(''); }}>
        <section className="modal card dm-picker" role="dialog" aria-modal="true" aria-label={groupInviteMode ? 'Add group member' : 'Create group chat'} onClick={event => event.stopPropagation()}>
          <div className="profile-section-heading"><h2>{groupInviteMode ? 'Add group member' : 'Create group chat'}</h2><button className="text-button" onClick={() => { setNewGroupOpen(false); setGroupInviteMode(false); setSelectedGroupMembers([]); setNewGroupTitle(''); setNewMemberQuery(''); }}>Close</button></div>
          {!groupInviteMode && <label className="field-label">Group name<FormInput value={newGroupTitle} onChange={event => setNewGroupTitle(event.target.value)} maxLength={80} placeholder="Name your group" /></label>}
          <label className="field-label">Find members<FormInput autoFocus value={newMemberQuery} onChange={event => setNewMemberQuery(event.target.value)} placeholder="Name or username" /></label>
          <div className="dm-picker-results">
            {messagePeople.map(person => groupInviteMode
              ? <button className="dm-person-option" key={person.id} onClick={() => void manageGroupMember(person.id, 'add')}><Avatar name={person.name} src={person.avatar_url} /><span><strong>{person.name}</strong><small>@{person.username}</small></span><span className="muted">Add</span></button>
              : <label className="dm-person-option" key={person.id}><Avatar name={person.name} src={person.avatar_url} /><span><strong>{person.name}</strong><small>@{person.username}</small></span><FormInput type="checkbox" checked={selectedGroupMembers.includes(person.id)} onChange={event => setSelectedGroupMembers(current => event.target.checked ? [...new Set([...current, person.id])] : current.filter(id => id !== person.id))} /></label>)}
            {newMemberQuery.trim().length >= 2 && !messagePeople.length && <p className="muted small">No matching members.</p>}
          </div>
          {!groupInviteMode && <button className="button self-start" disabled={messageBusy || !newGroupTitle.trim() || !selectedGroupMembers.length} onClick={() => void createGroupConversation()}>{messageBusy ? 'Creating…' : `Create group (${selectedGroupMembers.length})`}</button>}
        </section>
      </div>}
      {!!forwardMessageId && <div className="modal-backdrop" role="presentation" onClick={() => { setForwardMessageId(''); setForwardRecipientIds(new Set()); }}>
        <section className="modal card dm-picker forward-dialog" role="dialog" aria-modal="true" aria-label={forwardContactUserId ? 'Share contact' : 'Forward messages'} onClick={event => event.stopPropagation()}>
          <div className="profile-section-heading"><div><h2>{forwardContactUserId ? 'Share contact' : 'Forward messages'}</h2><p className="muted small">{forwardContactUserId ? 'Only public profile details are shared.' : `${selectedMessageIds.size || (forwardMessageId !== '__contact__' ? 1 : 0)} selected · attachments stay in the private chat storage`}</p></div><button type="button" className="text-button" onClick={() => { setForwardMessageId(''); setForwardRecipientIds(new Set()); }}>Close</button></div>
          {!forwardContactUserId && <div className="forward-message-preview">{(selectedMessageIds.size ? visibleMessages.filter(item => selectedMessageIds.has(item.id)) : messages.filter(item => item.id === forwardMessageId)).slice(0, 10).map(item => <div key={item.id}><strong>{profilesById[item.sender]?.name ?? 'Member'}</strong><small>{item.content || (item.message_type === 'voice' ? 'Voice message' : `Shared ${item.message_type}`)}</small></div>)}</div>}
          <label className="field-label">Add a note (optional)<FormInput value={forwardNote} maxLength={500} onChange={event => setForwardNote(event.target.value)} placeholder="Add a message" /></label>
          <label className="field-label">Search people by name or username<FormInput value={forwardSearch} onChange={event => setForwardSearch(event.target.value)} placeholder="Search members" /></label>
          {forwardSearch.trim().length >= 2 && <div className="forward-recipient-list">{forwardPeople.map(person => <label className="dm-person-option" key={`user:${person.id}`}><Avatar name={person.name} src={person.avatar_url}/><span><strong>{person.name}</strong><small>@{person.username}</small></span><FormInput type="checkbox" checked={forwardRecipientIds.has(`user:${person.id}`)} onChange={event => setForwardRecipientIds(current => { const next = new Set(current); const key = `user:${person.id}`; if (event.target.checked) next.add(key); else next.delete(key); return next; })}/></label>)}{!forwardPeople.length && <p className="muted small">No matching members.</p>}</div>}
          <h3 className="forward-section-label">Recent conversations</h3>
          <div className="forward-recipient-list">{conversations.filter(item => item.status === 'accepted').slice(0, 20).map(conversation => { const key = `conversation:${conversation.id}`; return <label className="dm-person-option" key={key}><Avatar name={conversation.other_name} src={conversation.other_avatar_url}/><span><strong>{conversation.is_group ? conversation.title || conversation.other_name : conversation.other_name}</strong><small>{conversation.is_group ? 'Group chat' : `@${conversation.other_username}`}</small></span><FormInput type="checkbox" checked={forwardRecipientIds.has(key)} onChange={event => setForwardRecipientIds(current => { const next = new Set(current); if (event.target.checked) next.add(key); else next.delete(key); return next; })}/></label>; })}{!conversations.some(item => item.status === 'accepted') && <p className="muted small">No accepted conversations yet.</p>}</div>
          <div className="row end"><button type="button" className="button button-outline" onClick={() => { setForwardMessageId(''); setForwardRecipientIds(new Set()); }}>Cancel</button><button type="button" className="button" disabled={!forwardRecipientIds.size || forwardingBusy} onClick={() => void sendForwardSelection()}>{forwardingBusy ? 'Forwarding…' : `Forward${forwardRecipientIds.size ? ` (${forwardRecipientIds.size})` : ''}`}</button></div>
        </section>
      </div>}
      {nicknameEditorOpen && <div className="modal-backdrop" role="presentation" onClick={() => setNicknameEditorOpen(false)}><section className="modal card nickname-dialog" role="dialog" aria-modal="true" aria-labelledby="nickname-title" onClick={event => event.stopPropagation()}><div className="profile-section-heading"><h2 id="nickname-title">Set chat nickname</h2><button type="button" className="text-button" onClick={() => setNicknameEditorOpen(false)}>Close</button></div><p className="muted small">Only you see this nickname. Their profile name and username remain unchanged.</p><label className="field-label">Nickname<FormInput autoFocus value={nicknameDraft} maxLength={40} onChange={event => setNicknameDraft(event.target.value)} placeholder="Enter a nickname"/></label><div className="row end"><button type="button" className="button button-outline" onClick={() => void saveConversationNickname(nicknameTargetId, '')}>Remove</button><button type="button" className="button" disabled={!nicknameDraft.trim()} onClick={() => void saveConversationNickname(nicknameTargetId, nicknameDraft)}>Save nickname</button></div></section></div>}
      {reportTarget && <ReportDialog targetType={reportTarget.messageId ? 'message' : 'account'} onClose={() => setReportTarget(null)} onSubmit={async (category, subcategory, explanation) => { if (!db || !session) throw new Error('Sign in to submit this report.'); const reason = `${category}: ${subcategory}${explanation ? ` — ${explanation}` : ''}`.slice(0, 500); const { error } = await db.from('message_reports').insert({ reporter_id: session.user.id, reported_user_id: reportTarget.userId, message_id: reportTarget.messageId ?? null, reason }); if (error) throw error; setReportTarget(null); setMessage('Report submitted to Qlipzagram moderation.'); }}/ >}
      {profileShareTarget && <div className="modal-backdrop dm-modal-backdrop" role="presentation" onClick={() => setProfileShareTarget(null)}>
        <section className="modal card profile-share-dialog" role="dialog" aria-modal="true" aria-label={`Share ${profileShareTarget.name}'s profile`} onClick={event => event.stopPropagation()}>
          <div className="profile-section-heading"><div><h2>Share profile</h2><p className="muted small">{profileShareTarget.name}</p></div><button type="button" className="text-button" onClick={() => setProfileShareTarget(null)}>Close</button></div>
          <div className="profile-share-options">
            <button type="button" className="button button-outline" onClick={() => void copyProfileShareLink()}><Icon name="link"/> Copy link</button>
            <button type="button" className="button button-outline" onClick={shareProfileOnWhatsApp}><Icon name="send"/> WhatsApp</button>
            <button type="button" className="button" onClick={() => void shareProfileOutsideApps()}><Icon name="share"/> Other apps</button>
          </div>
        </section>
      </div>}
      {messageToShare && <div className="modal-backdrop dm-modal-backdrop" role="presentation" onClick={() => setMessageToShare(null)}>
        <section className="modal card dm-picker" role="dialog" aria-modal="true" aria-label="Share post in a message" onClick={event => event.stopPropagation()}>
          <div className="profile-section-heading"><h2>Share with friends</h2><button className="text-button" onClick={() => setMessageToShare(null)}>Close</button></div>
          <p className="muted small">{messageToShare.media_type === 'video' ? 'Reel' : 'Post'} · {messageToShare.owner_name}</p>
          <div className="row reel-share-actions">
            {messageToShare.media_type === 'video' && <button type="button" className="button button-outline button-small" disabled={downloadingVideoIds.has(messageToShare.id)} onClick={() => { setMessageToShare(null); void downloadVideoPost(messageToShare); }}>{downloadingVideoIds.has(messageToShare.id) ? 'Downloading…' : 'Download video'}</button>}
            {messageToShare.media_type === 'image' && (messageToShare.media_url || messageToShare.media_urls?.length) && <button type="button" className="button button-outline button-small" disabled={downloadingVideoIds.has(messageToShare.id)} onClick={() => { setMessageToShare(null); void downloadVideoPost(messageToShare); }}>Download image</button>}
            <button type="button" className="button button-outline button-small" onClick={() => void shareOutsideDM(messageToShare)}>Other apps</button>
            <button type="button" className="button button-outline button-small" onClick={() => shareReelOnWhatsApp(messageToShare)}>WhatsApp</button>
            <button type="button" className="button button-outline button-small" onClick={() => copyReelLink(messageToShare)}>Copy link</button>
          </div>
          <label className="field-label">Search people you follow<FormInput value={shareRecipientQuery} onChange={event => setShareRecipientQuery(event.target.value)} placeholder="Name or username" /></label>
          <div className="dm-picker-results">
            {shareRecipientsLoading && <p className="muted small">Loading followed accounts…</p>}
            {shareRecipients.map(person => <label className="dm-person-option" key={person.id}>
              <Avatar name={person.name} src={person.avatar_url} />
              <span><strong>{person.name}</strong><small>@{person.username}</small></span>
              <FormInput type="checkbox" checked={shareRecipientIds.has(person.id)} onChange={event => setShareRecipientIds(current => {
                const next = new Set(current);
                if (event.target.checked) next.add(person.id);
                else next.delete(person.id);
                return next;
              })} />
            </label>)}
            {!shareRecipientsLoading && !shareRecipients.length && <p className="muted small">{following.size ? 'No followed accounts match your search.' : 'Follow someone to share posts and reels with them here.'}</p>}
          </div>
          <button type="button" className="button self-start" disabled={messageBusy || !shareRecipientIds.size} onClick={() => void sendSharedPostToFriends(messageToShare)}>
            {messageBusy ? 'Sending…' : `Send${shareRecipientIds.size ? ` to ${shareRecipientIds.size}` : ''}`}
          </button>
        </section>
      </div>}
      {studioOpen && db && session && <CreatorStudio
        db={db}
        userId={session.user.id}
        upload={async (bucket, path, file, onProgress) => {
          const { data } = await db.auth.getSession();
          if (!data.session) throw new Error('Please sign in again.');
          await uploadStorageObject(db, bucket, path, file, data.session.access_token, onProgress);
        }}
        onClose={() => setStudioOpen(false)}
        onPublished={() => { window.location.reload(); }}
      />}
      {textOpen && db && session && <TextPost db={db} userId={session.user.id} onClose={() => setTextOpen(false)} />}
      {createKind && <CreateDialog kind={createKind} busy={busy} message={message} sharedReel={storyReelPost} editingPost={editingPost} initialDraft={postDraftToEdit} initialStep={postEditorStep} initialContent={homeComposerText} uploadIntent={postUploadIntent} onSavePostDraft={savePostDraft} onClearMessage={clearMessage} onClose={() => { setCreateKind(null); setPostUploadIntent(null); setStoryReelPost(null); setEditingPost(null); setPostDraftToEdit(null); setPostEditorStep(0); }} onSubmit={event => void submitCreate(event)} />}
      {reportRequest && <ReportDialog targetType={reportRequest.targetType} onClose={() => setReportRequest(null)} onSubmit={async (category, subcategory, explanation) => {
        if (!db || !session) return;
        const duplicate = await db.from('reports').select('id').eq('reporter_id', session.user.id).eq('target_type', reportRequest.targetType).eq('target_id', reportRequest.targetId).eq('status', 'open').limit(1).maybeSingle();
        if (duplicate.error) throw new Error(duplicate.error.message); 
        if (duplicate.data) {
          setReportRequest(null);
          setMessage('You already have an open report for this item. The moderation team can review it.');
          return;
        }
        const reason = `${category}: ${subcategory}. ${explanation}`.trim().slice(0, 500);
        const { error } = await db.from('reports').insert({ reporter_id: session.user.id, target_type: reportRequest.targetType, target_id: reportRequest.targetId, reported_user_id: reportRequest.reportedUserId, category, subcategory, explanation: explanation.trim(), reason });
        if (error) throw new Error(error.message);
        setReportRequest(null);
        setMessage('Report submitted for admin review. Your identity is not shown to the reported account.');
      }} />}
      {accountManagerOpen && <div className="modal-backdrop" role="presentation" onClick={closeAccountManager}>
        <section className="modal card account-manager-modal" role="dialog" aria-modal="true" aria-label="Manage accounts" onClick={event => event.stopPropagation()}>
          <div className="profile-section-heading">
            <div><h2>Switch accounts</h2><p className="muted small">Accounts and sign-in sessions saved on this device.</p></div>
            <button type="button" className="text-button" disabled={accountBusy} onClick={closeAccountManager}>Close</button>
          </div>
          <div className="device-account-list account-manager-list">
            {deviceAccounts.map(account => <div className={`device-account-row ${account.id === session.user.id ? 'device-account-active' : ''}`} key={account.id}>
              <Avatar name={account.name} src={account.avatar_url} />
              <span className="grow"><strong>{account.name}</strong><small className="muted">@{account.username || 'member'}{account.id === session.user.id ? ' · Active' : ''}</small></span>
              {account.id !== session.user.id && <button type="button" className="button button-outline button-small" disabled={accountBusy} onClick={() => void switchAccount(account.id)}>Switch</button>}
              <button type="button" className="text-button danger" disabled={accountBusy} onClick={() => void removeDeviceAccount(account.id)}>{account.id === session.user.id ? 'Log out' : 'Remove'}</button>
            </div>)}
          </div>
          <div className="account-auth-tabs" role="tablist" aria-label="Add account options">
            <button type="button" role="tab" aria-selected={accountMode === 'login'} className={accountMode === 'login' ? 'account-auth-tab-active' : ''} onClick={() => { setAccountMode('login'); setAccountPassword(''); setMessage(''); }}>Log in to existing</button>
            <button type="button" role="tab" aria-selected={accountMode === 'create'} className={accountMode === 'create' ? 'account-auth-tab-active' : ''} onClick={() => { setAccountMode('create'); setAccountPassword(''); setMessage(''); }}>Create new account</button>
          </div>
          <AppForm className="stack" onSubmit={event => void submitDeviceAccount(event)}>
            {accountMode === 'create' && <>
              <label className="field-label">Name<FormInput value={accountName} onChange={event => setAccountName(event.target.value)} required maxLength={60} autoComplete="name" /></label>
              <label className="field-label">Username<FormInput value={accountUsername} onChange={event => setAccountUsername(event.target.value.toLowerCase())} required minLength={3} maxLength={30} pattern="[a-zA-Z0-9_]+" autoCapitalize="none" autoComplete="username" /></label>
              <label className="field-label">Bio<FormTextarea value={accountBio} onChange={event => setAccountBio(event.target.value)} maxLength={1000} rows={3} /></label>
              <label className="field-label">Profile picture<FormInput type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={event => setAccountAvatarFile(event.target.files?.[0] ?? null)} /><span className="muted tiny">JPG, PNG, WebP or GIF, up to 10 MB.</span></label>
            </>}
            <label className="field-label">Email<FormInput type="email" value={accountEmail} onChange={event => setAccountEmail(event.target.value)} required autoComplete="email" /></label>
            <label className="field-label">Password<FormInput type="password" value={accountPassword} onChange={event => setAccountPassword(event.target.value)} required minLength={8} autoComplete={accountMode === 'create' ? 'new-password' : 'current-password'} /></label>
            {message && <p role="status" className="status-message">{message}</p>}
            <button className="button" disabled={accountBusy}>{accountBusy ? 'Please wait…' : accountMode === 'create' ? 'Create and add account' : 'Log in and add account'}</button>
          </AppForm>
          {accountMode === 'login' && <button type="button" className="button button-outline" disabled={accountBusy} onClick={() => void addGoogleAccount()}>Continue with Google</button>}
          <button type="button" className="text-button danger self-start" disabled={accountBusy} onClick={() => void removeDeviceAccount(session.user.id, true)}>Log out of all accounts</button>
        </section>
      </div>}
      {selectedProfilePost && <div className="modal-backdrop" role="presentation" onClick={() => { setProfilePostId(''); setSearchResultPost(null); }}>
        <section className="profile-post-dialog" role="dialog" aria-modal="true" aria-label="Post details" onClick={event => event.stopPropagation()}>
          <button className="profile-dialog-close" aria-label="Close post details" onClick={() => { setProfilePostId(''); setSearchResultPost(null); }}>×</button>
          <PostCard post={selectedProfilePost} comments={comments[selectedProfilePost.id] ?? []} commentCount={commentCounts[selectedProfilePost.id] ?? null} commentsLoaded={commentsLoaded.has(selectedProfilePost.id)} commentsLoading={commentsLoading.has(selectedProfilePost.id)} hasMoreComments={commentsHaveMore[selectedProfilePost.id] ?? false} onLoadComments={() => void loadPostComments(selectedProfilePost.id)} liked={likedPosts.has(selectedProfilePost.id)}
            saved={savedItems.has(`post:${selectedProfilePost.id}`)} following={following.has(selectedProfilePost.owner)} canFollow={selectedProfilePost.owner !== session.user.id} isOwner={selectedProfilePost.owner === session.user.id} currentUserId={session.user.id}
            onLike={() => void toggleLike(selectedProfilePost)} onSave={() => void toggleSaved('post', selectedProfilePost.id)}
            onFollow={() => void toggleFollow(selectedProfilePost.owner)} onComment={content => addComment(selectedProfilePost.id, content)} onDeletePost={() => void deletePost(selectedProfilePost)} onDeleteComment={commentId => void deleteComment(selectedProfilePost.id, commentId)} onEditComment={(commentId, content) => editComment(selectedProfilePost.id, commentId, content)} onProfile={openProfile} onOpenReel={openReel} onShare={() => shareReel(selectedProfilePost)} {...postCardMenuProps(selectedProfilePost)} />
          <div className="profile-detail-actions">
            <button className="button button-outline button-small" onClick={() => void toggleRepost(selectedProfilePost.id)}>
              {postReposts.some(item => item.post_id === selectedProfilePost.id && item.user_id === session.user.id) ? 'Remove repost' : 'Repost'}
            </button>
            <button className="button button-outline button-small" onClick={() => setMessageToShare(selectedProfilePost)}>Send in DM</button>
            {selectedProfilePost.media_type === 'video' && <button className="button button-outline button-small" onClick={() => { setProfilePostId(''); setSearchResultPost(selectedProfilePost); openSearchReel(selectedProfilePost); }}>Watch in Reels</button>}
          </div>
        </section>
      </div>}
      {likesModalUsers && (
        <div className="modal-backdrop" role="presentation" onClick={closePostLikes}>
          <section className="connections-dialog" role="dialog" aria-modal="true" aria-label="Liked by" onClick={e => e.stopPropagation()}>
            <div className="profile-section-heading"><h2>Liked by</h2><button className="text-button" onClick={closePostLikes}>Close</button></div>
            {likesModalError && <div className="connections-error"><p role="alert">Could not load likers: {likesModalError}</p><button type="button" className="button button-outline button-small" disabled={likesModalLoading} onClick={() => void showPostLikes(likesModalPostId, likesModalOffset)}>Retry</button></div>}
            {likesModalLoading && !likesModalUsers.length && <p className="muted">Loading people who liked this post…</p>}
            {likesModalUsers.length > 0 && (
              <div className="connections-list">
                {likesModalUsers.map(person => (
                  <button type="button" className="connection-person" key={person.id} onClick={() => { closePostLikes(); openProfile(person.id); }}>
                    <Avatar name={person.name} src={person.avatar_url} />
                    <span><strong>{person.name}</strong><small>@{person.username}</small></span>
                  </button>
                ))}
              </div>
            )}
            {!likesModalLoading && !likesModalError && !likesModalUsers.length && <p className="muted">No likes yet.</p>}
            {likesModalHasMore && <button type="button" className="button button-outline self-start" disabled={likesModalLoading} onClick={() => void showPostLikes(likesModalPostId, likesModalOffset)}>{likesModalLoading ? 'Loading…' : 'Load more'}</button>}
          </section>
        </div>
      )}
      {connectionsKind && <div className="modal-backdrop" role="presentation" onClick={() => setConnectionsKind(null)}>
        <section className="connections-dialog" role="dialog" aria-modal="true" aria-label={connectionsKind} onClick={event => event.stopPropagation()}>
          <div className="profile-section-heading"><h2>{connectionsKind === 'followers' ? 'Followers' : 'Following'}</h2><button className="text-button" onClick={() => setConnectionsKind(null)}>Close</button></div>
          <label className="connection-search"><Icon name="search"/><FormInput type="search" value={connectionsSearch} placeholder="Search by name or username" aria-label={`Search ${connectionsKind}`} onChange={event => { const value = event.target.value; setConnectionsSearch(value); if (connectionsSearchTimer.current) clearTimeout(connectionsSearchTimer.current); connectionsSearchTimer.current = setTimeout(() => void showConnections(connectionsKind, viewedProfileId, value), 220); }} /></label>
          {connectionsLoading ? <p className="muted">Loading accounts…</p> : connectionsError ? <div className="connections-error"><p role="alert">{connectionsError}</p><button className="button button-outline button-small" onClick={() => void showConnections(connectionsKind, viewedProfileId, connectionsSearch)}>Retry</button></div> : connectionProfiles.length ? <div className="connections-list">
            {connectionProfiles.map(person => <div className="connection-row" key={person.id}>
              <button className="connection-person" onClick={() => { setConnectionsKind(null); openProfile(person.id); }}>
                <Avatar name={person.name} src={person.avatar_url} /><span><strong>{person.name} <VerifiedMark badge={person.verification_badge} rewardBadge={person.reward_badge} /></strong><small>@{person.username}</small></span>
              </button>
              {viewingOwnProfile && connectionsKind === 'followers' && <button className="button button-outline button-small" onClick={() => void removeFollower(person.id)}>Remove</button>}
              {person.id !== session.user.id && <button className="button button-small" onClick={() => void toggleFollow(person.id)}>{following.has(person.id) ? 'Following' : 'Follow'}</button>}
            </div>)}
            {connectionsHasMore && <button type="button" className="button button-outline button-small self-start" disabled={connectionsLoading} onClick={() => void loadMoreConnections()}>{connectionsLoading ? 'Loading…' : 'Load more'}</button>}
          </div> : <p className="muted">{connectionsSearch.trim() ? `No ${connectionsKind} match “${connectionsSearch.trim()}”.` : `No ${connectionsKind} to show.`}</p>}
        </section>
      </div>}
      <nav className="mobile-nav" aria-label="Mobile navigation">
        <button type="button" className={currentPath === '/' ? 'mobile-nav-active' : ''} onClick={() => navigate('/')}><span className="mobile-nav-icon-wrap"><Icon name="home" /></span>Home</button>
        <button type="button" className={currentPath === '/explore' ? 'mobile-nav-active' : ''} onClick={() => navigate('/explore')}><span className="mobile-nav-icon-wrap"><Icon name="search" /></span>Explore</button>
        <button type="button" className="mobile-nav-create" onClick={() => setCreateKind('post')}><span className="mobile-nav-icon-wrap"><Icon name="plus" /></span>Create</button>
        <button type="button" className={currentPath === '/reels' ? 'mobile-nav-active' : ''} onClick={() => navigate('/reels')}><span className="mobile-nav-icon-wrap"><Icon name="clapperboard" /></span>Reels</button>
        <button type="button" className={currentPath === '/profile' ? 'mobile-nav-active' : ''} onClick={() => navigate('/profile')}><span className="mobile-nav-icon-wrap"><Icon name="user" /></span>Profile</button>
      </nav>
    </div>
  );
}

function Brand() {
  return <span className="brand-mark"><svg className="brand-symbol" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><circle cx="20" cy="20" r="15.5" fill="none" stroke="#68c7ff" strokeWidth="4"/><path d="m24 24 9 9" stroke="#ac8aff" strokeWidth="4" strokeLinecap="round"/><circle cx="20" cy="20" r="4" fill="#68c7ff"/></svg><span className="brand-name">lipzagram</span></span>;
}

function SearchResultsSection({
  db, query, currentUserId, blockedUserIds, recentSearches, onClearHistory, onSearch,
  likedPosts, savedItems, following, pendingFollowTargets, comments, commentCounts, commentsLoaded, commentsLoading, commentsHaveMore,
  onLoadComments, onLike, onSave, onFollow, onComment, onDeleteComment, onEditComment, onDeletePost, onOpenProfile, onOpenPost, onOpenReel,
  onShare, onReport, onOpenProduct, onOpenService, onOpenJob, onOpenCommunity, onHashtag, enrichPosts,
}: {
  db: SupabaseClient | null;
  query: string;
  currentUserId: string;
  blockedUserIds: Set<string>;
  recentSearches: string[];
  onClearHistory: () => void;
  onSearch: (value: string) => void;
  likedPosts: Set<string>;
  savedItems: Set<string>;
  following: Set<string>;
  pendingFollowTargets: Set<string>;
  comments: Record<string, Comment[]>;
  commentCounts: Record<string, number>;
  commentsLoaded: Set<string>;
  commentsLoading: Set<string>;
  commentsHaveMore: Record<string, boolean>;
  onLoadComments: (postId: string, reset?: boolean) => void;
  onLike: (post: Post) => void | Promise<void>;
  onSave: (postId: string) => void;
  onFollow: (userId: string) => void;
  onComment: (postId: string, content: string, parentId?: string | null) => Promise<boolean>;
  onDeleteComment: (postId: string, commentId: string) => void;
  onEditComment: (postId: string, commentId: string, content: string) => Promise<boolean>;
  onDeletePost: (post: Post) => void;
  onOpenProfile: (userId: string) => void;
  onOpenPost: (post: Post) => void;
  onOpenReel: (post: Post) => void;
  onShare: (post: Post) => void;
  onReport: (post: Post) => void;
  onOpenProduct: (product: ProductRecord) => void;
  onOpenService: (service: ServiceCatalogRecord) => void;
  onOpenJob: (job: JobRecord) => void;
  onOpenCommunity: (community: SearchCommunityResult) => void;
  onHashtag: (tag: string) => void;
  enrichPosts: (rows: Post[]) => Promise<Post[]>;
}) {
  const tabs: { id: SearchTab; label: string }[] = [
    { id: 'top', label: 'Top' }, { id: 'people', label: 'People' }, { id: 'posts', label: 'Posts' },
    { id: 'reels', label: 'Reels' }, { id: 'hashtags', label: 'Hashtags' }, 
    { id: 'marketplace', label: 'Marketplace' },
  ];
  const [tab, setTab] = useState<SearchTab>('top');
  const [page, setPage] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [hasMore, setHasMore] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [people, setPeople] = useState<SearchPersonResult[]>([]);
  const [postResults, setPostResults] = useState<Post[]>([]);
  const [reelResults, setReelResults] = useState<Post[]>([]);
  const [hashtags, setHashtags] = useState<SearchHashtagResult[]>([]);
  const [trendingTags, setTrendingTags] = useState<SearchHashtagResult[]>([]);
  const [communityResults, setCommunityResults] = useState<SearchCommunityResult[]>([]);
  const [productResults, setProductResults] = useState<ProductRecord[]>([]);
  const [serviceResults, setServiceResults] = useState<ServiceCatalogRecord[]>([]);
  const [jobResults, setJobResults] = useState<JobRecord[]>([]);
  const [verifiedOnly, setVerifiedOnly] = useState(false);
  const [peopleFollowerRange, setPeopleFollowerRange] = useState('any');
  const [recentlyJoined, setRecentlyJoined] = useState(false);
  const [postSort, setPostSort] = useState('recent');
  const [postDateRange, setPostDateRange] = useState('any');
  const [postMediaType, setPostMediaType] = useState('any');
  const [reelSort, setReelSort] = useState('recent');
  const [reelCategory, setReelCategory] = useState('');
  const [hashtagSort, setHashtagSort] = useState('popular');
  const [country, setCountry] = useState('');
  const [city, setCity] = useState('');
  const [category, setCategory] = useState('');
  const [minimumPrice, setMinimumPrice] = useState('');
  const [maximumPrice, setMaximumPrice] = useState('');
  const requestRef = useRef(0);
  const enrichRef = useRef(enrichPosts);
  useEffect(() => { enrichRef.current = enrichPosts; }, [enrichPosts]);
  const normalizedQuery = query.trim().replace(/^#/, '').slice(0, 80);
  const safeQuery = escapeIlikePattern(normalizedQuery);
  const pageSize = 20;

  useEffect(() => {
    if (!db) return;
    let active = true;
    void db.from('posts').select('content,created_at').order('created_at', { ascending: false }).limit(300).then(({ data }) => {
      if (!active) return;
      const counts = new Map<string, SearchHashtagResult>();
      (data ?? []).forEach(row => extractHashtags(row.content).forEach(tag => {
        const key = tag.toLowerCase();
        const existing = counts.get(key);
        if (existing) existing.posts += 1;
        else counts.set(key, { tag, posts: 1, recentAt: row.created_at });
      }));
      setTrendingTags([...counts.values()].sort((a, b) => b.posts - a.posts || b.recentAt.localeCompare(a.recentAt)).slice(0, 8));
    });
    return () => { active = false; };
  }, [db]);

  useEffect(() => {
    const requestId = ++requestRef.current;
    if (!db || normalizedQuery.length < 1) {
      setPeople([]); setPostResults([]); setReelResults([]); setHashtags([]); setCommunityResults([]);
      setProductResults([]); setServiceResults([]); setJobResults([]); setHasMore(false); setLoading(false); setError('');
      return;
    }
    setLoading(true);
    setError('');
    const from = page * pageSize;
    const to = from + pageSize - 1;
    const active = () => requestRef.current === requestId;

    async function runSearch() {
      try {
        if (tab === 'people') {
          let request = db!.from('profiles').select('id,username,name,avatar_url,bio,is_private,verification_badge,reward_badge,created_at')
            .or(`username.ilike.%${safeQuery}%,name.ilike.%${safeQuery}%,bio.ilike.%${safeQuery}%`)
            .order('created_at', { ascending: false }).range(from, to);
          if (verifiedOnly) request = request.not('verification_badge', 'is', null);
          if (recentlyJoined) request = request.gte('created_at', new Date(Date.now() - 90 * 86400000).toISOString());
          const { data, error: queryError } = await request;
          if (queryError) throw queryError;
          const rows = ((data ?? []) as (ConnectionPerson & { bio: string; is_private: boolean; created_at: string })[])
            .filter(person => person.id !== currentUserId && !blockedUserIds.has(person.id));
          const counts = await Promise.all(rows.map(person => db!.rpc('get_profile_counts', { target_user: person.id })));
          if (counts.some(result => result.error)) throw counts.find(result => result.error)!.error!;
          const resolved = rows.map((person, index) => ({
            ...person,
            followers: Number((counts[index].data as { followers?: number }[] | null)?.[0]?.followers ?? 0),
          })).filter(person => {
            if (peopleFollowerRange === '100+') return person.followers >= 100;
            if (peopleFollowerRange === '1000+') return person.followers >= 1000;
            if (peopleFollowerRange === 'under-100') return person.followers < 100;
            return true;
          });
          if (!active()) return;
          setPeople(current => page ? [...current, ...resolved] : resolved);
          setHasMore((data ?? []).length === pageSize);
        } else if (tab === 'posts' || tab === 'reels') {
          let request = db!.from('posts').select('*').ilike('content', `%${safeQuery}%`).order('created_at', { ascending: false }).range(from, to);
          if (tab === 'reels') request = request.eq('media_type', 'video').not('media_url', 'is', null);
          else if (postMediaType !== 'any') request = request.eq('media_type', postMediaType);
          if (tab === 'posts' && postDateRange !== 'any') {
            const days = Number(postDateRange);
            request = request.gte('created_at', new Date(Date.now() - days * 86400000).toISOString());
          }
          if (tab === 'reels' && reelCategory) request = request.ilike('content', `%#${escapeIlikePattern(reelCategory)}%`);
          const { data, error: queryError } = await request;
          if (queryError) throw queryError;
          const enriched = await enrichRef.current((data ?? []) as Post[]);
          if (tab === 'posts') {
            if (postSort === 'likes') enriched.sort((a, b) => b.like_count - a.like_count);
            if (postSort === 'comments') {
              const ids = enriched.map(post => post.id);
              const countsResult = ids.length ? await db!.from('post_comments').select('post_id').in('post_id', ids) : { data: [], error: null };
              if (countsResult.error) throw countsResult.error;
              const counts = new Map<string, number>();
              (countsResult.data ?? []).forEach(row => counts.set(row.post_id, (counts.get(row.post_id) ?? 0) + 1));
              enriched.sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0));
            }
            if (!active()) return;
            setPostResults(current => page ? [...current, ...enriched] : enriched);
          } else {
            if (reelSort === 'views') enriched.sort((a, b) => b.view_count - a.view_count);
            if (reelSort === 'likes') enriched.sort((a, b) => b.like_count - a.like_count);
            if (!active()) return;
            setReelResults(current => page ? [...current, ...enriched] : enriched);
          }
          setHasMore((data ?? []).length === pageSize);
        } else if (tab === 'hashtags') {
          const { data, error: queryError } = await db!.from('posts').select('content,created_at')
            .ilike('content', `%${safeQuery}%`).order('created_at', { ascending: false }).limit(300);
          if (queryError) throw queryError;
          const aggregates = new Map<string, SearchHashtagResult>();
          (data ?? []).forEach(row => extractHashtags(row.content).forEach(tag => {
            if (!tag.toLowerCase().includes(normalizedQuery.toLowerCase())) return;
            const key = tag.toLowerCase();
            const current = aggregates.get(key);
            if (current) current.posts += 1;
            else aggregates.set(key, { tag, posts: 1, recentAt: row.created_at });
          }));
          const sorted = [...aggregates.values()].sort((a, b) => hashtagSort === 'recent'
            ? b.recentAt.localeCompare(a.recentAt) : b.posts - a.posts || b.recentAt.localeCompare(a.recentAt));
          if (hashtagSort === 'trending') sorted.sort((a, b) => b.posts - a.posts || b.recentAt.localeCompare(a.recentAt));
          if (!active()) return;
          setHashtags(sorted);
          setHasMore(false);
        } else if (tab === 'marketplace') {
          let request = db!.from('products').select('*').eq('review_status', 'approved').or(`name.ilike.%${safeQuery}%,brand.ilike.%${safeQuery}%,description.ilike.%${safeQuery}%,category.ilike.%${safeQuery}%`).order('created_at', { ascending: false }).range(from, to);
          if (country) request = request.eq('country', country);
          if (city.trim()) request = request.ilike('city', `%${escapeIlikePattern(city.trim())}%`);
          if (category) request = request.eq('category', category);
          if (minimumPrice) request = request.gte('price', Number(minimumPrice));
          if (maximumPrice) request = request.lte('price', Number(maximumPrice));
          const { data, error: queryError } = await request;
          if (queryError) throw queryError;
          if (!active()) return;
          setProductResults(current => page ? [...current, ...(data as ProductRecord[] ?? [])] : (data ?? []) as ProductRecord[]);
          setHasMore((data ?? []).length === pageSize);
        } else if (tab === 'services') {
          let request = db!.from('services_catalog').select('*').eq('review_status', 'approved').or(`title.ilike.%${safeQuery}%,description.ilike.%${safeQuery}%,category.ilike.%${safeQuery}%`).eq('availability_status', 'available').order('created_at', { ascending: false }).range(from, to);
          if (country) request = request.eq('country', country);
          if (city.trim()) request = request.ilike('city', `%${escapeIlikePattern(city.trim())}%`);
          if (category) request = request.eq('category', category);
          if (minimumPrice) request = request.gte('price', Number(minimumPrice));
          if (maximumPrice) request = request.lte('price', Number(maximumPrice));
          const { data, error: queryError } = await request;
          if (queryError) throw queryError;
          if (!active()) return;
          setServiceResults(current => page ? [...current, ...(data as ServiceCatalogRecord[] ?? [])] : (data ?? []) as ServiceCatalogRecord[]);
          setHasMore((data ?? []).length === pageSize);
        } else if (tab === 'communities') {
          const { data, error: queryError } = await db!.from('listings').select('*').eq('kind', 'community')
            .or(`title.ilike.%${safeQuery}%,description.ilike.%${safeQuery}%,category.ilike.%${safeQuery}%`)
            .order('created_at', { ascending: false }).range(from, to);
          if (queryError) throw queryError;
          if (!active()) return;
          setCommunityResults(current => page ? [...current, ...(data as SearchCommunityResult[] ?? [])] : (data ?? []) as SearchCommunityResult[]);
          setHasMore((data ?? []).length === pageSize);
        } else {
          const [peopleResult, postsResult, reelsResult, productsResult, servicesResult, jobsResult, communitiesResult] = await Promise.all([
            db!.from('profiles').select('id,username,name,avatar_url,bio,is_private,verification_badge,reward_badge,created_at').or(`username.ilike.%${safeQuery}%,name.ilike.%${safeQuery}%,bio.ilike.%${safeQuery}%`).limit(5),
            db!.from('posts').select('*').ilike('content', `%${safeQuery}%`).order('created_at', { ascending: false }).limit(5),
            db!.from('posts').select('*').ilike('content', `%${safeQuery}%`).eq('media_type', 'video').not('media_url', 'is', null).order('created_at', { ascending: false }).limit(3),
            db!.from('products').select('*').eq('review_status', 'approved').or(`name.ilike.%${safeQuery}%,brand.ilike.%${safeQuery}%,description.ilike.%${safeQuery}%`).order('created_at', { ascending: false }).limit(4),
            db!.from('services_catalog').select('*').eq('review_status', 'approved').or(`title.ilike.%${safeQuery}%,description.ilike.%${safeQuery}%`).eq('availability_status', 'available').order('created_at', { ascending: false }).limit(4),
            db!.from('jobs').select('*').eq('review_status', 'approved').or(`title.ilike.%${safeQuery}%,company_name.ilike.%${safeQuery}%,description.ilike.%${safeQuery}%`).eq('status', 'open').order('created_at', { ascending: false }).limit(4),
            db!.from('listings').select('*').eq('kind', 'community').or(`title.ilike.%${safeQuery}%,description.ilike.%${safeQuery}%`).order('created_at', { ascending: false }).limit(4),
          ]);
          const failure = [peopleResult, postsResult, reelsResult, productsResult, servicesResult, jobsResult, communitiesResult].find(result => result.error);
          if (failure?.error) throw failure.error;
          const peopleRows = ((peopleResult.data ?? []) as (ConnectionPerson & { bio: string; is_private: boolean; created_at: string })[]).filter(person => person.id !== currentUserId && !blockedUserIds.has(person.id));
          const topCounts = await Promise.all(peopleRows.map(person => db!.rpc('get_profile_counts', { target_user: person.id })));
          if (topCounts.some(result => result.error)) throw topCounts.find(result => result.error)!.error!;
          setPeople(peopleRows.map((person, index) => ({ ...person, followers: Number((topCounts[index].data as { followers?: number }[] | null)?.[0]?.followers ?? 0) })));
          setPostResults(await enrichRef.current((postsResult.data ?? []) as Post[]));
          setReelResults(await enrichRef.current((reelsResult.data ?? []) as Post[]));
          setProductResults((productsResult.data ?? []) as ProductRecord[]);
          setServiceResults((servicesResult.data ?? []) as ServiceCatalogRecord[]);
          setJobResults((jobsResult.data ?? []) as JobRecord[]);
          setCommunityResults((communitiesResult.data ?? []) as SearchCommunityResult[]);
          const tags = new Map<string, SearchHashtagResult>();
          (postsResult.data ?? []).forEach(row => extractHashtags(row.content).forEach(tag => {
            const key = tag.toLowerCase(); const current = tags.get(key);
            if (current) current.posts += 1; else tags.set(key, { tag, posts: 1, recentAt: row.created_at });
          }));
          setHashtags([...tags.values()].sort((a, b) => b.posts - a.posts).slice(0, 8));
          setHasMore(false);
        }
        if (active()) setLoading(false);
      } catch (caught) {
        if (!active()) return;
        setError(caught instanceof Error ? caught.message : 'Search could not be completed.');
        setLoading(false);
      }
    }
    const timer = window.setTimeout(() => void runSearch(), 140);
    return () => { window.clearTimeout(timer); };
  }, [db, safeQuery, normalizedQuery, tab, page, currentUserId, blockedUserIds, verifiedOnly, recentlyJoined, peopleFollowerRange, postSort, postDateRange, postMediaType, reelSort, reelCategory, hashtagSort, country, city, category, minimumPrice, maximumPrice, retryToken]);

  function chooseTab(nextTab: SearchTab) { setTab(nextTab); setPage(0); setError(''); }
  const visibleReelCategories = [...new Set(reelResults.flatMap(post => extractHashtags(post.content)))].slice(0, 12);
  const filterCategories = tab === 'marketplace'
    ? [...new Set(productResults.map(item => item.category).filter(Boolean))]
    : [...new Set(serviceResults.map(item => item.category).filter(Boolean))];
  const showFilters = tab !== 'top' && tab !== 'communities';

  function renderFilters() {
    if (!showFilters) return null;
    if (tab === 'people') return <div className="search-filter-row">
      <FormSelect value={peopleFollowerRange} onChange={event => { setPeopleFollowerRange(event.target.value); setPage(0); }} aria-label="Filter by follower count"><option value="any">Any followers</option><option value="under-100">Under 100</option><option value="100+">100+ followers</option><option value="1000+">1,000+ followers</option></FormSelect>
      <label className="search-filter-check"><FormInput type="checkbox" checked={verifiedOnly} onChange={event => { setVerifiedOnly(event.target.checked); setPage(0); }} /> Verified</label>
      <label className="search-filter-check"><FormInput type="checkbox" checked={recentlyJoined} onChange={event => { setRecentlyJoined(event.target.checked); setPage(0); }} /> Joined in last 90 days</label>
    </div>;
    if (tab === 'posts') return <div className="search-filter-row"><FormSelect value={postSort} onChange={event => { setPostSort(event.target.value); setPage(0); }} aria-label="Sort posts"><option value="recent">Most recent</option><option value="likes">Most liked</option><option value="comments">Most commented</option></FormSelect><FormSelect value={postDateRange} onChange={event => { setPostDateRange(event.target.value); setPage(0); }} aria-label="Post date range"><option value="any">Any date</option><option value="7">Last 7 days</option><option value="30">Last 30 days</option><option value="365">Last year</option></FormSelect><FormSelect value={postMediaType} onChange={event => { setPostMediaType(event.target.value); setPage(0); }} aria-label="Post media type"><option value="any">All media</option><option value="image">Photos</option><option value="video">Videos</option></FormSelect></div>;
    if (tab === 'reels') return <div className="search-filter-row"><FormSelect value={reelSort} onChange={event => { setReelSort(event.target.value); setPage(0); }} aria-label="Sort reels"><option value="recent">Most recent</option><option value="views">Most viewed</option><option value="likes">Most liked</option></FormSelect><FormSelect value={reelCategory} onChange={event => { setReelCategory(event.target.value); setPage(0); }} aria-label="Filter reels by hashtag"><option value="">Any video topic</option>{visibleReelCategories.map(tag => <option key={tag} value={tag}>{tag}</option>)}</FormSelect></div>;
    if (tab === 'hashtags') return <div className="search-filter-row"><FormSelect value={hashtagSort} onChange={event => { setHashtagSort(event.target.value); setPage(0); }} aria-label="Sort hashtags"><option value="popular">Popular</option><option value="trending">Trending</option><option value="recent">Recent</option></FormSelect></div>;
    return <div className="search-filter-row search-catalog-filters"><FormSelect value={country} onChange={event => { setCountry(event.target.value); setPage(0); }} aria-label="Filter country"><option value="">All countries</option>{COUNTRIES.map(item => <option key={item.code} value={item.name}>{item.name}</option>)}</FormSelect><FormInput value={city} onChange={event => { setCity(event.target.value); setPage(0); }} placeholder="City" aria-label="Filter city"/><FormSelect value={category} onChange={event => { setCategory(event.target.value); setPage(0); }} aria-label="Filter category"><option value="">All categories</option>{filterCategories.map(item => <option key={item} value={item}>{item}</option>)}</FormSelect><FormInput type="number" min="0" value={minimumPrice} onChange={event => { setMinimumPrice(event.target.value); setPage(0); }} placeholder="Min price" aria-label="Minimum price"/><FormInput type="number" min="0" value={maximumPrice} onChange={event => { setMaximumPrice(event.target.value); setPage(0); }} placeholder="Max price" aria-label="Maximum price"/></div>;
  }

  const activeResultsCount = tab === 'people' ? people.length : tab === 'posts' ? postResults.length : tab === 'reels' ? reelResults.length : tab === 'hashtags' ? hashtags.length : tab === 'communities' ? communityResults.length : tab === 'marketplace' ? productResults.length : tab === 'services' ? serviceResults.length : people.length + postResults.length + reelResults.length + hashtags.length + productResults.length + serviceResults.length + jobResults.length + communityResults.length;
  return <section className="search-results-page">
    <header className="search-results-heading"><div><p className="eyebrow">SEARCH Qlipzagram</p><h2>Results for <span>“{query}”</span></h2><p className="muted small">Searches only include content visible to your account.</p></div><button type="button" className="button button-outline" onClick={() => onSearch(query)}>Edit search</button></header>
    <div className="search-tabs" role="tablist" aria-label="Search result categories">{tabs.map(item => <button type="button" key={item.id} role="tab" aria-selected={tab === item.id} className={tab === item.id ? 'active' : ''} onClick={() => chooseTab(item.id)}>{item.label}</button>)}</div>
    {renderFilters()}
    {loading && <div className="search-skeleton-grid" aria-label="Loading search results">{Array.from({ length: tab === 'posts' || tab === 'top' ? 3 : 6 }, (_, index) => <div className="search-result-skeleton" key={index}/>)}</div>}
    {error && <div className="card search-error"><p role="alert">Search failed: {error}</p><button type="button" className="button button-outline button-small" onClick={() => setRetryToken(value => value + 1)}>Retry</button></div>}
    {!loading && !error && normalizedQuery.length < 1 && <div className="card search-history-panel"><div className="row"><h3>Recent searches</h3>{recentSearches.length > 0 && <button className="text-button" onClick={onClearHistory}>Clear history</button>}</div>{recentSearches.length ? <div className="search-history-list">{recentSearches.map(item => <button type="button" key={item} onClick={() => onSearch(item)}><Icon name="search" size={17}/>{item}</button>)}</div> : <p className="muted">Your searches will appear here.</p>}{trendingTags.length > 0 && <><h3 className="search-trending-heading">Popular searches</h3><div className="search-history-list">{trendingTags.map(tag => <button type="button" key={tag.tag} onClick={() => onSearch(`#${tag.tag}`)}><Icon name="megaphone" size={17}/>#{tag.tag}</button>)}</div></>}</div>}
    {!loading && !error && activeResultsCount === 0 && normalizedQuery && <div className="card search-empty"><span className="empty-icon"><Icon name="search"/></span><h3>No results found</h3><p className="muted">Try another name, caption, hashtag, product, service or community.</p>{recentSearches.length > 0 && <div className="search-history-list">{recentSearches.slice(0, 5).map(item => <button key={item} onClick={() => onSearch(item)}>{item}</button>)}</div>}</div>}
    {!loading && !error && tab === 'top' && people.length > 0 && <section className="search-result-section"><div className="search-result-section-heading"><h3>People</h3><button className="text-button" onClick={() => chooseTab('people')}>See all people</button></div><div className="search-people-list">{people.slice(0, 3).map(person => <article className="card search-person-card" key={person.id}><button className="search-person-identity" onClick={() => onOpenProfile(person.id)}><Avatar name={person.name} src={person.avatar_url} size="large"/><span><strong>{person.name} <VerifiedMark badge={person.verification_badge} rewardBadge={person.reward_badge}/></strong><small>@{person.username}</small><small className="search-person-bio">{person.bio || 'Qlipzagram member'}</small><small>{person.followers.toLocaleString()} followers</small></span></button><div className="search-person-actions"><button className={`button button-small ${following.has(person.id) ? 'button-outline' : ''}`} onClick={() => onFollow(person.id)}>{following.has(person.id) ? 'Following' : pendingFollowTargets.has(person.id) ? 'Requested' : 'Follow'}</button><button className="button button-outline button-small" onClick={() => onOpenProfile(person.id)}>View profile</button></div></article>)}</div></section>}
    {!loading && !error && tab === 'people' && people.length > 0 && <div className="search-people-list">{people.map(person => <article className="card search-person-card" key={person.id}><button className="search-person-identity" onClick={() => onOpenProfile(person.id)}><Avatar name={person.name} src={person.avatar_url} size="large"/><span><strong>{person.name} <VerifiedMark badge={person.verification_badge} rewardBadge={person.reward_badge}/></strong><small>@{person.username}</small><small className="search-person-bio">{person.bio || 'Qlipzagram member'}</small><small>{person.followers.toLocaleString()} followers</small></span></button><div className="search-person-actions"><button className={`button button-small ${following.has(person.id) ? 'button-outline' : ''}`} onClick={() => onFollow(person.id)}>{following.has(person.id) ? 'Following' : pendingFollowTargets.has(person.id) ? 'Requested' : 'Follow'}</button><button className="button button-outline button-small" onClick={() => onOpenProfile(person.id)}>View profile</button></div></article>)}</div>}
    {!loading && !error && (tab === 'posts' || (tab === 'top' && postResults.length > 0)) && <div className="search-post-results">{postResults.map(post => <div className="search-post-result" key={post.id}><PostCard post={post} comments={comments[post.id] ?? []} commentCount={commentCounts[post.id] ?? null} commentsLoaded={commentsLoaded.has(post.id)} commentsLoading={commentsLoading.has(post.id)} hasMoreComments={commentsHaveMore[post.id] ?? false} onLoadComments={() => onLoadComments(post.id)} liked={likedPosts.has(post.id)} saved={savedItems.has(`post:${post.id}`)} following={following.has(post.owner)} canFollow={post.owner !== currentUserId} isOwner={post.owner === currentUserId} currentUserId={currentUserId} onLike={() => void onLike(post)} onSave={() => onSave(post.id)} onFollow={() => onFollow(post.owner)} onComment={(content, parentId) => onComment(post.id, content, parentId)} onDeletePost={() => onDeletePost(post)} onDeleteComment={commentId => onDeleteComment(post.id, commentId)} onEditComment={(commentId, content) => onEditComment(post.id, commentId, content)} onProfile={onOpenProfile} onOpenReel={() => onOpenReel(post)} onShare={() => onShare(post)} onReport={() => onReport(post)} onHashtag={onHashtag}/><button type="button" className="button button-outline button-small search-post-open" onClick={() => onOpenPost(post)}>Open post details</button></div>)}</div>}
    {!loading && !error && tab === 'reels' && reelResults.length > 0 && <div className="search-reels-grid">{reelResults.map(post => <button type="button" className="search-reel-tile" key={post.id} onClick={() => onOpenReel(post)} aria-label={`Play reel by ${post.owner_name}`}><SignedVideo src={post.media_url} poster={post.thumbnail_url ?? undefined} muted playsInline preload={post.thumbnail_url ? 'none' : 'metadata'} onMouseEnter={event => { void event.currentTarget.play().catch(() => undefined); }} onMouseLeave={event => { event.currentTarget.pause(); event.currentTarget.currentTime = 0; }}/><span className="search-reel-overlay"><span className="search-reel-play"><Icon name="play" size={22}/></span><span><strong>@{post.owner_username || post.owner_name}</strong><small>{post.content}</small></span><b>{post.view_count.toLocaleString()} views</b></span></button>)}</div>}
    {!loading && !error && tab === 'hashtags' && hashtags.length > 0 && <div className="search-hashtag-list">{hashtags.map(tag => <button className="card search-hashtag-row" key={tag.tag} onClick={() => onHashtag(tag.tag)}><span className="search-hashtag-mark">#</span><span><strong>#{tag.tag}</strong><small>{tag.posts.toLocaleString()} matching posts</small></span><Icon name="arrow-right"/></button>)}</div>}
    {!loading && !error && (tab === 'marketplace' || (tab === 'top' && productResults.length > 0)) && <section className="search-result-section"><div className="search-result-section-heading"><h3>Marketplace</h3>{tab === 'top' && <button className="text-button" onClick={() => chooseTab('marketplace')}>See all results</button>}</div><div className="search-catalog-grid">{productResults.map(product => <button type="button" className="card search-catalog-card" key={product.id} onClick={() => onOpenProduct(product)}>{product.images?.[0] ? <SignedImage src={product.images[0]} alt=""/> : <span className="search-catalog-placeholder"><Icon name="shopping-bag" size={25}/></span>}<span><strong>{product.name}</strong><small>{product.brand}{product.city ? ` · ${product.city}, ${product.country}` : ''}</small><b>{product.discount_price ?? product.price}</b></span></button>)}</div></section>}
    {!loading && !error && (tab === 'services' || (tab === 'top' && serviceResults.length > 0)) && <section className="search-result-section"><div className="search-result-section-heading"><h3>Services</h3>{tab === 'top' && <button className="text-button" onClick={() => chooseTab('services')}>See all results</button>}</div><div className="search-catalog-grid">{serviceResults.map(service => <button type="button" className="card search-catalog-card" key={service.id} onClick={() => onOpenService(service)}>{service.images?.[0] ? <SignedImage src={service.images[0]} alt=""/> : <span className="search-catalog-placeholder"><Icon name="briefcase" size={25}/></span>}<span><strong>{service.title}</strong><small>{service.category} · {service.delivery_method} · {service.city}, {service.country}</small><b>{service.price}</b></span></button>)}</div></section>}
    {!loading && !error && tab === 'communities' && communityResults.length > 0 && <div className="search-community-grid">{communityResults.map(community => <article className="card search-community-card" key={community.id}><span className="search-catalog-placeholder"><Icon name="users" size={23}/></span><div><h3>{community.title}</h3><p className="muted">{community.description}</p><small>{community.category} · {community.city}</small></div><button className="button button-outline button-small" onClick={() => onOpenCommunity(community)}>View community</button></article>)}</div>}
    {!loading && !error && tab === 'top' && hashtags.length > 0 && <section className="search-result-section"><div className="search-result-section-heading"><h3>Hashtags</h3></div><div className="search-hashtag-list">{hashtags.slice(0, 4).map(tag => <button className="card search-hashtag-row" key={tag.tag} onClick={() => onHashtag(tag.tag)}><span className="search-hashtag-mark">#</span><span><strong>#{tag.tag}</strong><small>{tag.posts.toLocaleString()} matching posts</small></span><Icon name="arrow-right"/></button>)}</div></section>}
    {!loading && !error && tab === 'top' && reelResults.length > 0 && <section className="search-result-section"><div className="search-result-section-heading"><h3>Reels</h3></div><div className="search-reels-grid">{reelResults.slice(0, 3).map(post => <button type="button" className="search-reel-tile" key={post.id} onClick={() => onOpenReel(post)} aria-label={`Play reel by ${post.owner_name}`}><SignedVideo src={post.media_url} poster={post.thumbnail_url ?? undefined} muted playsInline preload={post.thumbnail_url ? 'none' : 'metadata'}/><span className="search-reel-overlay"><span className="search-reel-play"><Icon name="play" size={22}/></span><span><strong>@{post.owner_username || post.owner_name}</strong><small>{post.content}</small></span><b>{post.view_count.toLocaleString()} views</b></span></button>)}</div></section>}
    {!loading && !error && tab === 'top' && jobResults.length > 0 && <section className="search-result-section"><div className="search-result-section-heading"><h3>Jobs</h3><button className="text-button" onClick={() => onOpenJob(jobResults[0])}>View matching jobs</button></div><div className="search-job-list">{jobResults.map(job => <button className="card search-job-row" key={job.id} onClick={() => onOpenJob(job)}><span className="search-catalog-placeholder"><Icon name="briefcase"/></span><span><strong>{job.title}</strong><small>{job.company_name} · {job.city} · {job.work_mode}</small></span><Icon name="arrow-right"/></button>)}</div></section>}
    {!loading && !error && hasMore && <button type="button" className="button button-outline search-load-more" disabled={loading} onClick={() => setPage(value => value + 1)}>Load more results</button>}
  </section>;
}

function screenTimeSectionForPath(path: string) {
  if (path === '/') return 'home';
  if (path === '/reels') return 'reels';
  if (path === '/explore' || path === '/search') return 'explore';
  if (path === '/messages') return 'inbox';
  if (path === '/marketplace') return 'marketplace';
  if (path === '/services') return 'services';
  if (path === '/communities') return 'communities';
  return 'other';
}

function ScreenTimeTracker({ db, userId, section, onActiveChange }: {
  db: SupabaseClient | null;
  userId: string;
  section: string;
  onActiveChange: (startedAt: number | null) => void;
}) {
  const tabId = useRef('');
  const sectionRef = useRef(section);
  sectionRef.current = section;

  useEffect(() => {
    if (!db || !userId) return;
    tabId.current = crypto.randomUUID();
    let timer: number | null = null;
    let active = false;
    const heartbeat = async () => {
      if (document.visibilityState !== 'visible') return;
      const { data, error } = await db.rpc('record_screen_time_heartbeat', {
        p_tab_id: tabId.current,
        p_current_section: sectionRef.current,
      });
      const nextActive = !error && data === true;
      if (nextActive && !active) onActiveChange(Date.now());
      if (!nextActive) onActiveChange(null);
      active = nextActive;
    };
    const start = () => {
      if (document.visibilityState !== 'visible') return;
      void heartbeat();
      if (timer === null) timer = window.setInterval(() => void heartbeat(), 15000);
    };
    const stop = () => {
      if (timer !== null) window.clearInterval(timer);
      timer = null;
      if (active) void db.rpc('stop_screen_time_session', { p_tab_id: tabId.current });
      active = false;
      onActiveChange(null);
    };
    const visibilityChange = () => document.visibilityState === 'visible' ? start() : stop();
    document.addEventListener('visibilitychange', visibilityChange);
    window.addEventListener('pagehide', stop);
    start();
    return () => {
      document.removeEventListener('visibilitychange', visibilityChange);
      window.removeEventListener('pagehide', stop);
      stop();
    };
  }, [db, userId, onActiveChange]);

  return null;
}

function ScreenTimeDashboard({ db, userId, liveStartedAt }: {
  db: SupabaseClient | null;
  userId: string;
  liveStartedAt: number | null;
}) {
  const [days, setDays] = useState<{ activity_date: string; total_seconds: number; session_count: number }[]>([]);
  const [sections, setSections] = useState<{ section: string; total_seconds: number }[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [now, setNow] = useState(Date.now());
  const [loadedAt, setLoadedAt] = useState(Date.now());
  const today = new Date().toISOString().slice(0, 10);

  useEffect(() => {
    if (!liveStartedAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [liveStartedAt]);

  const load = useCallback(async () => {
    if (!db) { setLoading(false); setError('Supabase is not configured.'); return; }
    setLoading(true);
    setError('');
    const since = new Date(Date.now() - 6 * 86400000).toISOString().slice(0, 10);
    const [dayResult, sectionResult] = await Promise.all([
      db.from('user_screen_time_daily').select('activity_date,total_seconds,session_count').eq('user_id', userId).gte('activity_date', since).order('activity_date', { ascending: true }),
      db.from('user_screen_time_sections').select('section,total_seconds').eq('user_id', userId).eq('activity_date', today).order('total_seconds', { ascending: false }),
    ]);
    if (dayResult.error || sectionResult.error) {
      setError(dayResult.error?.message ?? sectionResult.error?.message ?? 'Screen time could not be loaded.');
      setLoading(false);
      return;
    }
    setDays((dayResult.data ?? []) as typeof days);
    setSections((sectionResult.data ?? []) as typeof sections);
    setLoadedAt(Date.now());
    setLoading(false);
  }, [db, userId, today]);

  useEffect(() => { void load(); }, [load]);
  const todaySeconds = days.find(item => item.activity_date === today)?.total_seconds ?? 0;
  const weeklySeconds = days.reduce((total, item) => total + item.total_seconds, 0);
  const dailyAverage = Math.round(weeklySeconds / 7);
  const currentSessionSeconds = liveStartedAt ? Math.max(0, Math.floor((now - liveStartedAt) / 1000)) : 0;
  const liveUnsyncedSeconds = liveStartedAt ? Math.max(0, Math.floor((now - Math.max(liveStartedAt, loadedAt)) / 1000)) : 0;
  const todaySessions = days.find(item => item.activity_date === today)?.session_count ?? 0;
  const formatDuration = (seconds: number) => `${Math.floor(seconds / 3600)}h ${Math.floor((seconds % 3600) / 60)}m`;
  const maxSeconds = Math.max(1, ...days.map(item => item.total_seconds));

  return <section className="screen-time-dashboard stack">
    <header className="profile-section-heading"><div><p className="eyebrow">YOUR ACTIVITY</p><h2>Screen time</h2><p className="muted small">Usage is counted while Qlipzagram is visible in one active browser tab.</p></div><button className="button button-outline button-small" disabled={loading} onClick={() => void load()}>{loading ? 'Refreshing…' : 'Refresh'}</button></header>
    {error && <div className="card status-message" role="alert">Screen time failed to load: {error}<button className="button button-outline button-small" onClick={() => void load()}>Retry</button></div>}
    {loading && <div className="card search-result-skeleton" aria-label="Loading screen time"/>}
    {!loading && !error && <>
      <div className="screen-time-stat-grid"><article className="card"><span>Today</span><strong>{formatDuration(todaySeconds + liveUnsyncedSeconds)}</strong><small>{todaySessions.toLocaleString()} sessions</small></article><article className="card"><span>Current session</span><strong>{formatDuration(currentSessionSeconds)}</strong><small>{liveStartedAt ? 'Active now' : 'Paused while this tab is hidden'}</small></article><article className="card"><span>Daily average</span><strong>{formatDuration(dailyAverage)}</strong></article><article className="card"><span>Last 7 days</span><strong>{formatDuration(weeklySeconds + liveUnsyncedSeconds)}</strong></article></div>
      <section className="card screen-time-chart"><div className="profile-section-heading"><h3>Daily usage · last 7 days</h3><span className="muted small">UTC</span></div>{days.length ? <div className="screen-time-bars">{days.map(day => <div className="screen-time-bar-column" key={day.activity_date} title={`${formatDuration(day.total_seconds)}, ${day.session_count} sessions`}><strong>{formatDuration(day.total_seconds)}</strong><span className="screen-time-bar-track"><i style={{ height: `${Math.max(day.total_seconds ? 4 : 0, day.total_seconds / maxSeconds * 100)}%` }}/></span><small>{new Date(`${day.activity_date}T00:00:00Z`).toLocaleDateString(undefined, { weekday: 'short', timeZone: 'UTC' })}</small></div>)}</div> : <p className="muted small">No screen time has been recorded yet.</p>}</section>
      <section className="card screen-time-section-card"><h3>Today by section</h3>{sections.length ? <div className="screen-time-section-list">{sections.map(item => <div key={item.section}><span>{item.section[0].toUpperCase() + item.section.slice(1)}</span><strong>{formatDuration(item.total_seconds)}</strong></div>)}</div> : <p className="muted small">Section activity will appear as you use Qlipzagram.</p>}</section>
    </>}
  </section>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="card empty-state"><span className="empty-icon">✳</span><h2>{title}</h2><p className="muted">{text}</p></div>;
}
