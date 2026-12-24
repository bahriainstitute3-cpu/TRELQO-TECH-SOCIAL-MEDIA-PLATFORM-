'use client';

import { ChangeEvent, FormEvent, Fragment, useCallback, useEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type TouchEvent as ReactTouchEvent, type VideoHTMLAttributes } from 'react';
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
  parseDeviceAccounts,
  safeFileExtension,
  sanitizeFileName,
  storeDeviceAccounts,
  supabaseKey,
  supabaseUrl,
} from '../lib/supabase';
import { safeHttpUrl, type FollowRequestRecord, type JobRecord, type NotificationRecord, type ProductRecord } from '../lib/types';
import { detectUserLocation, readStoredCity, readStoredCountry, writeStoredLocation } from '../lib/location';
import { MarketplaceSection } from '../components/MarketplaceSection';
import { ServicesSection } from '../components/ServicesSection';
import { JobsSection } from '../components/JobsSection';
import { NotificationsSection } from '../components/NotificationsSection';
import { SavedSection } from '../components/SavedSection';
import { AdminDashboard } from '../components/AdminDashboard';
import { hasNextPage, mergePageById, pageCursor, type PageCursor } from '../lib/pagination';
import { matchesExactCatalogLocation } from '../lib/catalog-location';
import { GlobalLeaderboard } from '../components/GlobalLeaderboard';
import { SupportCenter } from '../components/SupportCenter';
import { RewardsPanel } from '../components/RewardsPanel';
import { Icon, type IconName } from '../components/Icon';

const url = supabaseUrl;
const key = supabaseKey;
const db = url && key ? createClient(url, key) : null;

type ListingKind = 'product' | 'service' | 'job' | 'business' | 'event' | 'community';
type CreateKind = ListingKind | 'post' | 'story' | 'ad';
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
};
type Post = {
  id: string;
  owner: string;
  owner_name: string;
  owner_username?: string;
  owner_avatar_url: string | null;
  owner_verification_badge?: Profile['verification_badge'];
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
type ProfileStats = { followers: number; following: number; posts: number; reels: number };
type ProfileTab = 'posts' | 'reels' | 'reposted' | 'saved';
type Comment = { id: string; owner: string; owner_name: string; owner_verification_badge?: Profile['verification_badge']; content: string; parent_id?: string | null; created_at: string };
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
  message_type: 'text' | 'image' | 'video' | 'voice' | 'post' | 'reel' | 'link';
  attachment_path: string | null;
  attachment_mime: string | null;
  attachment_url?: string | null;
  duration_seconds: number | null;
  reply_to: string | null;
  shared_post_id: string | null;
  forwarded_from: string | null;
  edited_at: string | null;
  created_at: string;
};
type ConversationMember = { conversation_id: string; user_id: string; role: 'admin' | 'member'; status: 'pending' | 'accepted' | 'declined'; inbox_category: 'primary' | 'general'; last_read_at: string | null };
type MessageReaction = { message_id: string; user_id: string; reaction: string };
type MessageReceipt = { message_id: string; user_id: string; delivered_at: string | null; read_at: string | null };
type MessageProfile = { id: string; username: string; name: string; avatar_url: string | null };
type PostRepost = { post_id: string; user_id: string; created_at: string };
type ConnectionPerson = { id: string; username: string; name: string; avatar_url: string | null; verification_badge?: Profile['verification_badge'] };

const navigation = [
  { path: '/leaderboard', label: 'Leaderboard', icon: '★' },
  { path: '/', label: 'Home', icon: '⌂' },
  { path: '/explore', label: 'Explore', icon: '⌕' },
  { path: '/reels', label: 'Reels', icon: '▷' },
  { path: '/marketplace', label: 'Marketplace', icon: '▦' },
  { path: '/services', label: 'Services', icon: '✳' },
  { path: '/jobs', label: 'Jobs', icon: '▣' },
  { path: '/notifications', label: 'Notifications', icon: '◈' },
  { path: '/messages', label: 'Inbox', icon: '◌' },
  { path: '/saved', label: 'Saved', icon: '♡' },
  { path: '/drafts', label: 'Drafts', icon: '▤' },
  { path: '/profile', label: 'Profile', icon: '◉' },
  { path: '/communities', label: 'Communities', icon: '◎' },
  { path: '/events', label: 'Events', icon: '▤' },
  { path: '/business', label: 'My Business', icon: '▧' },
  { path: '/ads', label: 'Ads Manager', icon: '↗' },
  { path: '/settings', label: 'Settings', icon: '⚙' },
  { path: '/support', label: 'Support', icon: '?' },
  { path: '/admin', label: 'Admin', icon: '⛨' },
];

const navigationIcons: Record<string, IconName> = {
  '/leaderboard': 'trophy', '/': 'home', '/explore': 'search', '/reels': 'clapperboard',
  '/marketplace': 'shopping-bag', '/services': 'briefcase', '/jobs': 'briefcase',
  '/notifications': 'bell', '/messages': 'message', '/saved': 'bookmark', '/profile': 'user',
  '/communities': 'users', '/events': 'calendar', '/business': 'building', '/ads': 'megaphone', '/drafts': 'bookmark',
  '/settings': 'settings', '/support': 'life-buoy', '/admin': 'shield',
};

type SidebarAction = 'search' | 'create' | 'upload-post' | 'upload-reel' | 'story';
type SidebarEntry = { label: string; icon: IconName; path?: string; action?: SidebarAction };
const sidebarGroups: { title: string; items: SidebarEntry[] }[] = [
  { title: 'MAIN', items: [
    { path: '/', label: 'Home', icon: 'home' }, { path: '/explore', label: 'Explore', icon: 'search' },
    { path: '/reels', label: 'Reels', icon: 'clapperboard' },
    { path: '/messages', label: 'Inbox', icon: 'message' },
    { action: 'create', label: 'Create', icon: 'plus' },
  ] },
  { title: 'COMMUNITY', items: [
    { path: '/communities', label: 'Communities', icon: 'users' },
    { action: 'story', label: 'Create story', icon: 'camera' }, { path: '/saved', label: 'Saved collections', icon: 'bookmark' },
    { path: '/events', label: 'Events', icon: 'calendar' },
  ] },
  { title: 'DISCOVER', items: [
    { path: '/marketplace', label: 'Marketplace', icon: 'shopping-bag' }, { path: '/services', label: 'Services', icon: 'briefcase' },
    { path: '/jobs', label: 'Jobs', icon: 'briefcase' },
  ] },
  { title: 'CREATOR TOOLS', items: [
    { path: '/drafts', label: 'Drafts', icon: 'bookmark' },
    { path: '/ads', label: 'Creator analytics', icon: 'megaphone' }, { path: '/settings', label: 'Content preferences', icon: 'heart' },
    { path: '/business', label: 'My business', icon: 'building' },
  ] },
  { title: 'ACCOUNT', items: [
    { path: '/settings', label: 'Settings', icon: 'settings' },
    { path: '/support', label: 'Help & support / Report a problem', icon: 'life-buoy' }, { path: '/admin', label: 'Admin', icon: 'shield' },
  ] },
];

const settingsCategories: { label: string; detail: string; icon: IconName; target: string; searchTerms?: string }[] = [
  { label: 'Accounts center', detail: 'Accounts on this device and sign-in', icon: 'users', target: '#settings-accounts', searchTerms: 'switch add sign in logout account' },
  { label: 'Edit profile', detail: 'Photos, name, bio and links', icon: 'user', target: '#settings-profile', searchTerms: 'username cover avatar photo website' },
  { label: 'Privacy', detail: 'Account visibility and blocked users', icon: 'shield', target: '#settings-privacy', searchTerms: 'private public blocked' },
  { label: 'Messages', detail: 'Who can start a conversation', icon: 'message', target: '#settings-messages', searchTerms: 'requests chat inbox' },
  { label: 'Content and reels', detail: 'Recommendations and hidden topics', icon: 'clapperboard', target: '#settings-content', searchTerms: 'reels autoplay topics creators' },
  { label: 'Notifications', detail: 'Activity and follow requests', icon: 'bell', target: '/notifications', searchTerms: 'likes comments follows alerts' },
  { label: 'Saved content', detail: 'Your saved posts and listings', icon: 'bookmark', target: '/saved' },
  { label: 'Language and region', detail: 'Interface language and direction', icon: 'link', target: '#settings-language' },
  { label: 'Appearance', detail: 'Theme and device preferences', icon: 'sun', target: '#settings-appearance', searchTerms: 'dark light theme' },
  { label: 'Leaderboard and rewards', detail: 'Rankings, activity and coin balance', icon: 'trophy', target: '#settings-rewards', searchTerms: 'coins badge verification' },
  { label: 'Creator tools', detail: 'Professional analytics', icon: 'megaphone', target: '/ads' },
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
  { kind: 'event', label: 'Create an event' },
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

async function optimizePhotoForUpload(file: File): Promise<File> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return file;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height));
    if (scale === 1 && file.size < 700 * 1024) {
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
    const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.82));
    if (!blob || blob.size >= file.size) return file;
    return new File([blob], `${file.name.replace(/\.[^.]+$/, '')}.webp`, { type: 'image/webp', lastModified: file.lastModified });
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

function normalizeLink(value: string) {
  const trimmed = value.trim();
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

function publishErrorMessage(error: unknown) {
  const details = error instanceof Error ? error.message : String(error);
  if (/\b413\b|maximum size exceeded/i.test(details)) {
    return 'Supabase rejected this file because it exceeds the project upload limit. Run the latest platform.sql, then raise the global limit in Supabase Storage settings if your plan allows it.';
  }
  return `Publish failed: ${details}`;
}

function uploadResumableMedia(
  file: File,
  path: string,
  accessToken: string,
  onProgress: (percent: number) => void,
  bucket = 'trelqo-media',
) {
  if (!url || !key) return Promise.reject(new Error('Supabase is not configured.'));
  return new Promise<void>((resolve, reject) => {
    const upload = new Upload(file, {
      endpoint: `${url}/storage/v1/upload/resumable`,
      retryDelays: [0, 3000, 5000, 10000, 20000],
      headers: { authorization: `Bearer ${accessToken}`, apikey: key },
      metadata: {
        bucketName: bucket,
        objectName: path,
        contentType: file.type,
          cacheControl: '31536000',
      },
      chunkSize: 6 * 1024 * 1024,
      uploadDataDuringCreation: true,
      removeFingerprintOnSuccess: true,
      onProgress: (uploaded, total) => onProgress(Math.floor((uploaded / total) * 100)),
      onError: reject,
      onSuccess: () => resolve(),
    });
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

function extractHashtags(content: string | null | undefined): string[] {
  return Array.from(new Set((content?.match(/#([A-Za-z0-9_]+)/g) ?? []).map(tag => tag.slice(1).toLowerCase())));
}

function SignedImage({ src, alt, className, onError }: { src?: string | null; alt: string; className?: string; onError?: () => void }) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);
  useEffect(() => {
    setFailed(false);
    if (!src) {
      setSignedUrl(null);
      return;
    }
    const bucket = storageBucketFromUrl(src);
    const path = bucket ? storagePathFromPublicUrl(src, bucket) : null;
    if (bucket && src.includes('/storage/v1/object/sign/')) { setSignedUrl(src); return; }
    if (!path) {
      setSignedUrl(src);
      return;
    }
    let active = true;
    setSignedUrl(null);
    void (async () => {
      if (!db) {
        setSignedUrl(src);
        return;
      }
      const { data, error } = await db.storage.from(bucket!).createSignedUrl(path, 86400);
      if (!active) return;
      if (error || !data?.signedUrl) {
        setFailed(true);
        setSignedUrl(null);
      } else setSignedUrl(data.signedUrl);
    })();
    return () => {
      active = false;
    };
  }, [src, retryCount]);
  if (failed) {
    return <span className={`media-unavailable ${className ?? ''}`} role="button" tabIndex={0} aria-label="Image unavailable. Activate to retry." onClick={() => setRetryCount(value => value + 1)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') setRetryCount(value => value + 1); }} />;
  }
  if (!signedUrl) return <span className={`media-loading ${className ?? ''}`} role="status" aria-label={alt} />;
  return <img src={signedUrl} alt={alt} className={className} loading="lazy" decoding="async" onError={() => { setFailed(true); onError?.(); }} />;
}

function SignedVideo({ src, className, ...props }: { src?: string | null; className?: string } & Omit<VideoHTMLAttributes<HTMLVideoElement>, 'src'>) {
  const [signedUrl, setSignedUrl] = useState<string | null>(null);
  const [signFailed, setSignFailed] = useState(false);
  useEffect(() => {
    setSignFailed(false);
    if (!src) {
      setSignedUrl(null);
      return;
    }
    const bucket = storageBucketFromUrl(src);
    const path = bucket ? storagePathFromPublicUrl(src, bucket) : null;
    if (bucket && src.includes('/storage/v1/object/sign/')) { setSignedUrl(src); return; }
    if (!path) {
      setSignedUrl(src);
      return;
    }
    let active = true;
    setSignedUrl(null);
    void (async () => {
      if (!db) {
        setSignedUrl(src);
        return;
      }
      const { data, error } = await db.storage.from(bucket!).createSignedUrl(path, 86400);
      if (!active) return;
      if (error || !data?.signedUrl) {
        setSignFailed(true);
        setSignedUrl(null);
      } else setSignedUrl(data.signedUrl);
    })();
    return () => {
      active = false;
    };
  }, [src]);
  if (signFailed) return <span className={`media-unavailable ${className ?? ''}`} role="img" aria-label="Video unavailable" />;
  if (!signedUrl) return <span className={`media-loading ${className ?? ''}`} role="status" aria-label="Loading video" />;
  return <video {...props} src={signedUrl} className={className} />;
}

const feedVideoVisibility = new Map<HTMLVideoElement, number>();

function updateFeedVideoPlayback(video: HTMLVideoElement, ratio: number) {
  if (ratio > 0) feedVideoVisibility.set(video, ratio);
  else feedVideoVisibility.delete(video);
  const activeVideo = [...feedVideoVisibility.entries()]
    .filter(([, visibility]) => visibility >= 0.5)
    .sort((left, right) => right[1] - left[1])[0]?.[0];
  feedVideoVisibility.forEach((_, candidate) => {
    if (candidate === activeVideo) void candidate.play().catch(() => {});
    else candidate.pause();
  });
}

function FeedAutoVideo({ src, poster, className }: { src: string; poster?: string | null; className?: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);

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
    <video ref={videoRef} className={className} src={src} poster={poster ?? undefined} muted playsInline loop preload="none" />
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

function Avatar({ name, src, size = 'normal' }: { name: string; src?: string | null; size?: 'normal' | 'large' }) {
  const [imageFailed, setImageFailed] = useState(false);
  useEffect(() => setImageFailed(false), [src]);
  const className = `avatar ${size === 'large' ? 'avatar-large' : ''}`;
  return src && !imageFailed
    ? <SignedImage src={src} alt="" className={`${className} avatar-image`} onError={() => setImageFailed(true)} />
    : <span className={className} aria-hidden="true">{initials(name)}</span>;
}

function VerifiedMark({ badge }: { badge?: Profile['verification_badge'] }) {
  if (!badge) return null;
  const title = `${badge[0].toUpperCase()}${badge.slice(1)} verified`;
  return <span className={`verified-badge verified-${badge}`} role="img" aria-label={title} title={title}>✓</span>;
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

function PostCard({
  post, comments, commentCount, commentsLoaded, commentsLoading, hasMoreComments, onLoadComments, liked, saved, following, canFollow, isOwner, currentUserId,
  onLike, onSave, onFollow, onComment, onDeletePost, onDeleteComment, onProfile, onOpenReel,
  onShare, onShowLikes, onReport, onHashtag, onRecommendationFeedback, onEditPost, onCopyLink, onAddToStory,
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
  onToggleComments?: (post: Post) => void;
  onBlock?: (userId: string) => void;
}) {
  const [showComments, setShowComments] = useState(false);
  const [comment, setComment] = useState('');
  const [replyingTo, setReplyingTo] = useState<string | null>(null);
  const [replyText, setReplyText] = useState('');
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


  return (
    <article className="card post-card">
      <div className="post-header">
        <button className="identity-button" onClick={() => onProfile(post.owner)}>
          <Avatar name={post.owner_name} src={post.owner_avatar_url} />
          <span className="grow">
            <strong>{post.owner_name} <VerifiedMark badge={post.owner_verification_badge} /></strong>
            <span className="muted small">{post.owner_username ? `@${post.owner_username} · ` : ''}{formatDate(post.created_at)}</span>
          </span>
        </button>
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
              {onAddToStory && post.media_type === 'video' && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onAddToStory(post); }}>Add to Story</button>}
              {onToggleComments && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onToggleComments(post); }}>{post.allow_comments === false ? 'Turn comments on' : 'Turn comments off'}</button>}
              <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onEditPost?.(post, 2); }}>Manage audience</button>
            </> : <>
              <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onSave(); }}>{saved ? 'Unsave post' : 'Save post'}</button>
              {onCopyLink && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onCopyLink(post); }}>Copy link</button>}
              {onShare && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onShare(); }}>Share</button>}
              {onAddToStory && post.media_type === 'video' && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onAddToStory(post); }}>Add to Story</button>}
              {onReport && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onReport(); }}>Report post</button>}
              {onRecommendationFeedback && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onRecommendationFeedback(post, 'not_interested'); }}>Not interested</button>}
              {onRecommendationFeedback && <button type="button" role="menuitem" onClick={() => { setPostMenuOpen(false); onRecommendationFeedback(post, 'less_like_this'); }}>Show less like this</button>}
              {onBlock && <button type="button" role="menuitem" className="post-menu-danger" onClick={() => { setPostMenuOpen(false); onBlock(post.owner); }}>Block user</button>}
            </>}
          </div>}
        </div>
      </div>
      <CaptionWithHashtags content={post.content} onHashtag={onHashtag} />
      {post.visibility === 'private' && isOwner && <span className="post-visibility">Private · followers only</span>}
      {(post.media_url || post.media_urls?.length) && (post.media_type === 'video'
        ? <div className="reel-preview" role="button" tabIndex={0} onClick={() => onOpenReel(post.id)} onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onOpenReel(post.id); } }} aria-label="Open reel">
          <FeedAutoVideo className="post-media" src={post.media_url!} poster={post.thumbnail_url} />
          <span><Icon name="play" /> Open reel</span>
        </div>
        : <PostMediaGallery post={post} />)}
      <div className="post-actions">
        <button className={liked ? 'action active' : 'action'} onClick={onLike}><Icon name="heart" /> {!post.hide_like_count && <span>{post.like_count}</span>}</button>
        {!post.hide_like_count && post.like_count > 0 && onShowLikes && (
          <button className="action" onClick={onShowLikes} title="See who liked">Liked by</button>
        )}
        <button className="action" onClick={() => { const opening = !showComments; setShowComments(opening); if (opening && !commentsLoaded) onLoadComments(); }}><Icon name="message" /> <span>{post.allow_comments === false ? 'Comments off' : commentCount === null ? 'Comments' : `${commentCount} comments`}</span></button>
        {onShare && <button className="action" onClick={onShare}><Icon name="send" /> Share</button>}
        <button className={saved ? 'action active' : 'action'} onClick={onSave}><Icon name="bookmark" /> {saved ? 'Saved' : 'Save'}</button>
      </div>
      {showComments && (
        <div className="comment-list">
          {!commentsLoaded && commentsLoading && <p className="muted small">Loading comments…</p>}
          {rootComments.map(item => (
            <div className="stack" key={item.id} style={{ gap: 6 }}>
              <div className="comment comment-row">
                <span><strong>{item.owner_name} <VerifiedMark badge={item.owner_verification_badge} /></strong> {item.content}</span>
                <span className="row" style={{ gap: 6 }}>
                  <button type="button" className="text-button comment-delete" onClick={() => { setReplyingTo(replyingTo === item.id ? null : item.id); setReplyText(''); }}>Reply</button>
                  {item.owner === currentUserId && (
                    <button type="button" className="text-button danger comment-delete" onClick={() => onDeleteComment(item.id)}>Delete</button>
                  )}
                </span>
              </div>
              {(repliesByParent.get(item.id) ?? []).length > 0 && (
                <div className="comment-replies">
                  {(repliesByParent.get(item.id) ?? []).map(reply => (
                    <div className="comment comment-row" key={reply.id}>
                      <span><strong>{reply.owner_name} <VerifiedMark badge={reply.owner_verification_badge} /></strong> {reply.content}</span>
                      {reply.owner === currentUserId && (
                        <button type="button" className="text-button danger comment-delete" onClick={() => onDeleteComment(reply.id)}>Delete</button>
                      )}
                    </div>
                  ))}
                </div>
              )}
              {replyingTo === item.id && (
                <form className="reply-form" onSubmit={e => void submitReply(e, item.id)}>
                  <input autoFocus value={replyText} onChange={e => setReplyText(e.target.value)} placeholder={`Reply to ${item.owner_name}…`} maxLength={1000} />
                  <button className="button button-small" disabled={sending || !replyText.trim()}>Reply</button>
                </form>
              )}
            </div>
          ))}
          {!rootComments.length && <p className="muted small">Be the first to comment.</p>}
          {commentsLoaded && hasMoreComments && <button type="button" className="text-button self-start" disabled={commentsLoading} onClick={onLoadComments}>{commentsLoading ? 'Loading…' : 'Load more comments'}</button>}
          {post.allow_comments !== false ? <form className="inline-form" onSubmit={submitComment}>
            <input value={comment} onChange={event => setComment(event.target.value)} placeholder="Write a comment" maxLength={1000} />
            <button className="button button-small" disabled={sending || !comment.trim()}>{sending ? 'Sending...' : 'Send'}</button>
          </form> : <p className="muted small">The creator turned comments off for this post.</p>}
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
    <span className="reel-job-label">TRELQO JOBS</span>
  </article>;
}

function SponsoredAdCard({ ad, placement }: { ad: DeliveredAd; placement: 'feed' | 'reels' | 'explore' }) {
  const cardRef = useRef<HTMLElement>(null);
  const impressionRef = useRef('');
  const eventKeyRef = useRef('');
  const [trackingError, setTrackingError] = useState('');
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
  return <article ref={cardRef} className={`card sponsored-ad-card ${placement === 'reels' ? 'sponsored-reel-card reel-slide' : ''}`}>
    <span className="sponsored-label">Sponsored</span>
    {ad.media_url && ad.media_type === 'video' ? <video src={ad.media_url} controls muted playsInline preload="metadata" />
      : ad.media_url ? <img src={ad.media_url} alt={ad.title} loading="lazy" /> : null}
    <div className="sponsored-copy"><h3>{ad.title}</h3><p>{ad.content}</p>
      {destination && <a className="button button-small self-start" href={destination} target="_blank" rel="noopener noreferrer" onClick={followClick}>{ad.call_to_action || 'Learn more'}</a>}
      {trackingError && <span className="muted tiny">Ad tracking unavailable.</span>}
    </div>
  </article>;
}

function ReelsViewer({
  posts, promotedJobs, sponsoredAds, onOpenJob, onFeedback, onTrack, onResetPreferences, comments, likedPosts, savedItems, following, reposts, currentUserId, startPostId, message,
  commentCounts, commentsLoaded, commentsLoading, commentsHaveMore, onLoadComments,
  reelMode, recommendationError, hasMoreReels, loadingMoreReels, onReelModeChange, onLoadMoreReels,
  onClose, onLike, onSave, onFollow, onRepost, onShare, onComment, onProfile, onView, onError, onReport, onCopyLink, onMessage, isAdmin, startTime, onShareToStory, onBlock,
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
  reposts: PostRepost[];
  currentUserId: string;
  startPostId: string;
  message: string;
  commentCounts: Record<string, number>;
  commentsLoaded: Set<string>;
  commentsLoading: Set<string>;
  commentsHaveMore: Record<string, boolean>;
  onLoadComments: (postId: string, reset?: boolean) => void;
  reelMode: 'forYou' | 'following';
  recommendationError: string;
  hasMoreReels: boolean;
  loadingMoreReels: boolean;
  onReelModeChange: (mode: 'forYou' | 'following') => void;
  onLoadMoreReels: () => void;
  onClose: () => void;
  onLike: (post: Post) => void | Promise<void>;
  onSave: (postId: string) => void;
  onFollow: (userId: string) => void;
  onRepost: (postId: string) => void;
  onShare: (post: Post) => void;
  onComment: (postId: string, content: string) => Promise<boolean>;
  onProfile: (userId: string, reelId: string, playbackTime: number) => void;
  onView: (postId: string) => void | Promise<void>;
  onError: (error: unknown) => void;
  onReport: (post: Post) => void;
  onCopyLink: (post: Post) => void;
  onMessage: (text: string) => void;
  isAdmin: boolean;
  startTime: number;
  onShareToStory: (post: Post) => void;
  onBlock: (userId: string) => void;
}) {
  const reelPosts = posts.filter(post => post.media_type === 'video' && post.media_url);
  const scrollRef = useRef<HTMLDivElement>(null);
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
  const [sendingComment, setSendingComment] = useState(false);
  const [volume, setVolume] = useState(1);
  const [muted, setMuted] = useState(true);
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
  const [videoLoading, setVideoLoading] = useState(true);
  const [videoError, setVideoError] = useState('');
  const [feedbackMenuId, setFeedbackMenuId] = useState('');
  const lastVideoTap = useRef<{ time: number; x: number; y: number } | null>(null);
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
        if (typeof preferences.muted === 'boolean') setMuted(preferences.muted);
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
    if (!startPostId || !scrollRef.current) return;
    const slide = Array.from(scrollRef.current.children).find(
      child => child.getAttribute('data-reel-id') === startPostId,
    );
    if (slide instanceof HTMLElement) {
      const root = scrollRef.current;
      root.scrollTo({ top: root.scrollTop + slide.getBoundingClientRect().top - root.getBoundingClientRect().top, behavior: 'auto' });
    }
  }, [startPostId, reelPosts.length]);

  useEffect(() => {
    if (!reelPosts.length) {
      setActiveReelId('');
      previousActiveReel.current = '';
      return;
    }
    if (startPostId && reelPosts.some(post => post.id === startPostId)) {
      setActiveReelId(startPostId);
      return;
    }
    setActiveReelId(current => (current && reelPosts.some(post => post.id === current) ? current : reelPosts[0].id));
  }, [startPostId, reelPosts]);

  useEffect(() => {
    const previousId = previousActiveReel.current;
    if (previousId && previousId !== activeReelId) {
      const previousPost = reelPosts.find(post => post.id === previousId);
      const video = videoRefs.current.get(previousId);
      if (previousPost && video && video.duration > 0 && video.currentTime / video.duration < 0.5) {
        const tag = extractHashtags(previousPost.content)[0];
        onTrack(previousPost.id, 'skip', Math.round(video.currentTime * 1000), video.currentTime / video.duration * 100, tag ? `#${tag}` : undefined);
      }
    }
    previousActiveReel.current = activeReelId;
  }, [activeReelId, reelPosts, onTrack]);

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
  }, [reelPosts.length, promotedJobs.length, sponsoredAds.length, reelMode]);

  useEffect(() => {
    if (!pendingAutoAdvance.current || !autoScroll || !activeReelId) return;
    const index = reelPosts.findIndex(post => post.id === activeReelId);
    if (index < 0 || index >= reelPosts.length - 1) return;
    pendingAutoAdvance.current = false;
    scrollToReel(1);
  }, [activeReelId, autoScroll, reelPosts.length]);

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
  }, [hasMoreReels, loadingMoreReels, onLoadMoreReels, reelPosts.length]);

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
      void video.play().catch(error => {
        if (playAttempt !== playAttemptRef.current || postId !== activeReelId) return;
        setIsPlaying(false);
        if (error instanceof DOMException && (error.name === 'NotAllowedError' || error.name === 'AbortError')) return;
        onError(error);
      });
    });
  }, [activeReelId, onError]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (event.key === 'Escape') {
        if (volumeOpen) setVolumeOpen(false);
        else if (videoContextMenu) setVideoContextMenu(null);
        else if (commentPostId) setCommentPostId('');
        else onClose();
        return;
      }
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      if (event.key === 'ArrowDown') {
        event.preventDefault();
        scrollToReel(1);
      } else if (event.key === 'ArrowUp') {
        event.preventDefault();
        scrollToReel(-1);
      } else if (event.key === ' ') {
        event.preventDefault();
        togglePlayback(activeReelId);
      } else if (event.key.toLowerCase() === 'm') {
        setMuted(current => !current);
      }
    };
    window.addEventListener('keydown', onKeyDown);

    return () => window.removeEventListener('keydown', onKeyDown);
  }, [commentPostId, videoContextMenu, volumeOpen, onClose, activeReelId, togglePlayback]);

  useEffect(() => {
    const video = videoRefs.current.get(activeReelId);
    if (!video) return;
    video.muted = muted;
    video.volume = volume;
    video.playbackRate = playbackRate;
  }, [activeReelId, muted, playbackRate, volume]);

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
    const video = videoRefs.current.get(activeReelId);
    if (video) {
      video.volume = normalized;
      video.muted = nextMuted;
    }
  }

  function toggleReelSound() {
    const video = videoRefs.current.get(activeReelId);
    if (muted || volume === 0) {
      const nextVolume = volume > 0 ? volume : 0.7;
      setVolume(nextVolume);
      setMuted(false);
      if (video) {
        video.volume = nextVolume;
        video.muted = false;
        void video.play().catch(error => {
          if (error instanceof DOMException && error.name === 'NotAllowedError') setMuted(true);
        });
      }
      setVolumeOpen(false);
    } else {
      setVolumeOpen(open => !open);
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
    const index = reelPosts.findIndex(post => post.id === activeReelId);
    const target = reelPosts[index + offset];
    if (!target) return;
    const slide = scrollRef.current?.querySelector<HTMLElement>(`[data-reel-id="${target.id}"]`);
    if (slide && scrollRef.current) {
      const root = scrollRef.current;
      root.scrollTo({ top: root.scrollTop + slide.getBoundingClientRect().top - root.getBoundingClientRect().top, behavior: 'smooth' });
    }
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
    if (!isDoubleTap) return;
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
      const activePost = reelPosts.find(post => post.id === activeReelId);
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
    const activePost = reelPosts.find(post => post.id === activeReelId);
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

  function handleReelDownload(post: Post) {
    if (!post.allow_download && post.owner !== currentUserId && !isAdmin) {
      onMessage('The creator has not enabled downloads for this video.');
      return;
    }
    const video = videoRefs.current.get(post.id);
    const source = video?.currentSrc || post.media_url;
    if (!source) { onMessage('This reel video is unavailable for download.'); return; }
    void fetch(source).then(response => {
      if (!response.ok) throw new Error('The video file could not be downloaded.');
      return response.blob();
    }).then(blob => {
      const objectUrl = URL.createObjectURL(blob);
      const anchor = document.createElement('a');
      anchor.href = objectUrl;
      const extension = blob.type.includes('webm') ? 'webm' : blob.type.includes('ogg') ? 'ogv' : 'mp4';
      anchor.download = `trelqo-reel-${post.id}.${extension}`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 1000);
      onMessage('Video download started.');
    }).catch(error => onMessage(error instanceof Error ? error.message : 'Video download failed.'));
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
    if (await onComment(postId, content)) {
      setCommentText('');
      onLoadComments(postId, true);
    }
    setSendingComment(false);
  }

  const contextMenuPost = videoContextMenu ? reelPosts.find(post => post.id === videoContextMenu.postId) : null;
  const contextMenuVideo = contextMenuPost ? videoRefs.current.get(contextMenuPost.id) : null;
  const contextCaptionsAvailable = Boolean(contextMenuVideo && Array.from(contextMenuVideo.textTracks).some(track => track.kind === 'captions' || track.kind === 'subtitles'));
  const activeReelIndex = reelPosts.findIndex(post => post.id === activeReelId);

  return (
    <section className="reels-viewer" aria-label="Reels">
      <div className="reels-mode-bar" role="group" aria-label="Reel feed">
        <button type="button" className={reelMode === 'forYou' ? 'active' : ''} onClick={() => onReelModeChange('forYou')}>For You</button>
        <button type="button" className={reelMode === 'following' ? 'active' : ''} onClick={() => onReelModeChange('following')}>Following</button>
        <button type="button" onClick={onResetPreferences}>Reset recommendations</button>
        {recommendationError && <span className="muted small">{recommendationError}</span>}
      </div>
      <button type="button" className="reels-close" onClick={onClose} aria-label="Close reels">×</button>
      {message && <p role="status" className="reel-status">{message}</p>}
      {!reelPosts.length && !(reelMode === 'forYou' && (promotedJobs.length || sponsoredAds.length)) ? (
        <div className="reels-empty"><h2>No reels yet</h2><p>Upload a video post and it will appear here.</p><button className="button" onClick={onClose}>Go back</button></div>
      ) : (
        <div className="reels-scroll" ref={scrollRef}>
          {!reelPosts.length && reelMode === 'forYou' && promotedJobs.slice(0, 10).map(job => <ReelJobCard key={`job-${job.id}`} job={job} onOpen={onOpenJob} />)}
          {!reelPosts.length && reelMode === 'forYou' && sponsoredAds.map(ad => <SponsoredAdCard key={`ad-${ad.id}`} ad={ad} placement="reels" />)}
          {reelPosts.map((post, postIndex) => {
            const postComments = comments[post.id] ?? [];
            const repostCount = reposts.filter(item => item.post_id === post.id).length;
            const isReposted = reposts.some(item => item.post_id === post.id && item.user_id === currentUserId);
            const active = activeReelId === post.id;

            return (
              <Fragment key={post.id}>
              <article className="reel-slide" data-reel-id={post.id} key={post.id}>
                <div className="reel-frame" ref={frame => {
                  if (frame) frameRefs.current.set(post.id, frame);
                  else frameRefs.current.delete(post.id);
                }} onContextMenu={event => handleVideoContextMenu(event, post)} onTouchStart={event => { handleHorizontalGesture(event, 'start'); handleVideoLongPressStart(event, post); }} onTouchMove={handleVideoLongPressMove} onTouchEnd={event => { handleHorizontalGesture(event, 'end'); clearVideoLongPress(); }} onTouchCancel={clearVideoLongPress} onMouseDown={event => handleHorizontalMouse(event, 'start')} onMouseUp={event => handleHorizontalMouse(event, 'end')}>
                  <video
                    className="reel-video"
                    src={active || postIndex === activeReelIndex + 1 ? post.media_url ?? undefined : undefined}
                    poster={post.thumbnail_url ?? undefined}
                    playsInline
                    preload={active ? 'auto' : postIndex === activeReelIndex + 1 ? 'metadata' : 'none'}
                    onClick={event => handleVideoTap(event, post)}
                    onPlay={event => {
                      if (!active) return;
                      setIsPlaying(true);
                      const count = (playCounts.current.get(post.id) ?? 0) + 1;
                      playCounts.current.set(post.id, count);
                      if (count > 1) onTrack(post.id, 'rewatch', Math.round(event.currentTarget.currentTime * 1000), duration ? event.currentTarget.currentTime / duration * 100 : 0, extractHashtags(post.content)[0] ? `#${extractHashtags(post.content)[0]}` : undefined);
                    }}
                    onPause={() => { if (active) setIsPlaying(false); }}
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
                        const nextReel = reelPosts[postIndex + 1];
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
                  {active && <div className="reel-volume-control" ref={volumeControlRef}>
                    <button type="button" className="reel-volume-button" aria-label={muted || volume === 0 ? 'Turn sound on' : 'Volume settings'} aria-expanded={volumeOpen} onClick={toggleReelSound}>
                      <Icon name={muted || volume === 0 ? 'volume-x' : volume < 0.5 ? 'volume-low' : 'volume'} size={19} />
                    </button>
                    {volumeOpen && <div className="reel-volume-popover" role="group" aria-label="Reel volume control">
                      <input aria-label="Reel volume" type="range" min="0" max="1" step="0.01" value={muted ? 0 : volume} onChange={event => updateReelVolume(Number(event.target.value))} />
                      <output>{Math.round((muted ? 0 : volume) * 100)}%</output>
                    </div>}
                  </div>}
                  {active && !isPlaying && !videoError && <button className="reel-play" onClick={() => togglePlayback(post.id)} aria-label="Play reel">▶</button>}
                  {heartBurst?.postId === post.id && <span key={heartBurst.id} className="reel-heart-burst" style={{ left: heartBurst.x, top: heartBurst.y }} aria-hidden="true">♥</span>}
                  <div className="reel-player-controls">
                    <div className="reel-control-row">
                      <button onClick={() => scrollToReel(-1)} disabled={reelPosts[0]?.id === post.id} aria-label="Previous reel">↑</button>
                      <button onClick={() => togglePlayback(post.id)} aria-label={isPlaying ? 'Pause reel' : 'Play reel'}>{isPlaying ? '❚❚' : '▶'}</button>
                      <button onClick={() => scrollToReel(1)} disabled={reelPosts[reelPosts.length - 1]?.id === post.id} aria-label="Next reel">↓</button>
                      <span>{formatMediaTime(currentTime)} / {formatMediaTime(duration)}</span>
                    </div>
                    <input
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
                      <select aria-label="Playback speed" value={playbackRate} onChange={event => setPlaybackRate(Number(event.target.value))}>
      {[0.75, 1, 1.25, 1.5, 2].map(rate => <option key={rate} value={rate}>{rate}×</option>)}
                      </select>
                      <button onClick={() => void toggleFullscreen(post.id)} aria-label="Toggle fullscreen">⛶</button>
                    </div>
                  </div>
                  <div className="reel-caption">
                    <button className="identity-button reel-creator" onClick={() => openCreator(post)}>
                      <Avatar name={post.owner_name} src={post.owner_avatar_url} />
                      <strong>{post.owner_name} <VerifiedMark badge={post.owner_verification_badge} /></strong>
                    </button>
                    <p>{post.content}</p>
                  </div>
                </div>
                <div className="reel-action-rail">
                  <button type="button" className="reel-creator-action" onClick={() => openCreator(post)} aria-label={`View ${post.owner_name} profile`}><Avatar name={post.owner_name} src={post.owner_avatar_url} /></button>
                  <button className={likedPosts.has(post.id) ? 'reel-action active' : 'reel-action'} onClick={() => onLike(post)} aria-label="Like reel">♥<span>{post.like_count}</span></button>
                  <button className="reel-action" onClick={() => { const opening = commentPostId !== post.id; setCommentPostId(opening ? post.id : ''); if (opening && !commentsLoaded.has(post.id)) onLoadComments(post.id); }} aria-label="Show comments">◌<span>{commentCounts[post.id] ?? 'Comments'}</span></button>
                  <button className="reel-action" onClick={() => onShare(post)} aria-label="Share reel">↗<span>Share</span></button>
                  <button className={isReposted ? 'reel-action active' : 'reel-action'} onClick={() => onRepost(post.id)} aria-label="Repost reel">⟳<span>{isReposted ? 'Reposted' : `Repost${repostCount ? ` · ${repostCount}` : ''}`}</span></button>
                  <span className="reel-views" aria-label={`${post.view_count} views`}>◉ {post.view_count}</span>
                  <button type="button" className={savedItems.has(`post:${post.id}`) ? 'reel-action active' : 'reel-action'} aria-pressed={savedItems.has(`post:${post.id}`)} onClick={() => onSave(post.id)} aria-label={savedItems.has(`post:${post.id}`) ? 'Unsave reel' : 'Save reel'}>♡<span>{savedItems.has(`post:${post.id}`) ? 'Saved' : 'Save'}</span></button>
                  {post.owner !== currentUserId && <button className="reel-follow" onClick={() => onFollow(post.owner)}>{following.has(post.owner) ? 'Following' : 'Follow'}</button>}
                  <button type="button" className="reel-more-button" aria-label="More reel options" aria-expanded={feedbackMenuId === post.id} onClick={() => setFeedbackMenuId(current => current === post.id ? '' : post.id)}>•••</button>
                </div>
                {feedbackMenuId === post.id && <aside className="reel-feedback-menu" aria-label="Recommendation controls">
                  <strong>Reel options</strong>
                  <button type="button" onClick={() => { onShareToStory(post); setFeedbackMenuId(''); }}>Add to Story</button>
                  <button type="button" onClick={() => { openCreator(post); setFeedbackMenuId(''); }}>View creator profile</button>
                  <button type="button" onClick={() => { onShare(post); setFeedbackMenuId(''); }}>Share reel</button>
                  <button type="button" aria-pressed={savedItems.has(`post:${post.id}`)} onClick={() => { onSave(post.id); setFeedbackMenuId(''); }}>{savedItems.has(`post:${post.id}`) ? 'Remove from saved' : 'Save reel'}</button>
                  <button type="button" onClick={() => { onCopyLink(post); setFeedbackMenuId(''); }}>Copy reel link</button>
                  {post.owner !== currentUserId && <button type="button" onClick={() => { onReport(post); setFeedbackMenuId(''); }}>Report reel</button>}
                  {post.owner !== currentUserId && <button type="button" className="danger" onClick={() => { onBlock(post.owner); setFeedbackMenuId(''); }}>Block creator</button>}
                  {post.owner !== currentUserId && following.has(post.owner) && <button type="button" onClick={() => { onFollow(post.owner); setFeedbackMenuId(''); }}>Unfollow creator</button>}
                  <button type="button" onClick={() => { onFeedback(post, 'not_interested'); setFeedbackMenuId(''); }}>Not interested</button>
                  <button type="button" onClick={() => { onFeedback(post, 'less_like_this'); setFeedbackMenuId(''); }}>Show less like this</button>
                  <button type="button" onClick={() => { onFeedback(post, 'more_like_this'); setFeedbackMenuId(''); }}>Show more like this</button>
                  {post.owner !== currentUserId && <button type="button" onClick={() => { onFeedback(post, 'hide_creator'); setFeedbackMenuId(''); }}>Hide creator</button>}
                  {extractHashtags(post.content)[0] && <button type="button" onClick={() => { onFeedback(post, 'mute_hashtag', extractHashtags(post.content)[0]); setFeedbackMenuId(''); }}>Mute #{extractHashtags(post.content)[0]}</button>}
                </aside>}
                {commentPostId === post.id && (
                  <aside className="reel-comments">
                    <div className="row"><strong>Comments</strong><button type="button" className="icon-button" aria-label="Close comments" onClick={() => setCommentPostId('')}>×</button></div>
                    <div className="reel-comment-list">
                      {postComments.map(item => <p className="comment" key={item.id}><strong>{item.owner_name} <VerifiedMark badge={item.owner_verification_badge} /></strong> {item.content}</p>)}
                      {!postComments.length && !commentsLoading.has(post.id) && <p className="muted small">Be the first to comment.</p>}
                      {commentsLoading.has(post.id) && <p className="muted small">Loading comments…</p>}
                      {commentsLoaded.has(post.id) && commentsHaveMore[post.id] && <button type="button" className="text-button self-start" onClick={() => onLoadComments(post.id)} disabled={commentsLoading.has(post.id)}>{commentsLoading.has(post.id) ? 'Loading…' : 'Load more comments'}</button>}
                    </div>
                    <form className="inline-form" onSubmit={event => void submitReelComment(event, post.id)}>
                      <input value={commentText} onChange={event => setCommentText(event.target.value)} placeholder="Write a comment" maxLength={1000} />
                      <button className="button button-small" disabled={sendingComment || !commentText.trim()}>{sendingComment ? 'Sending…' : 'Send'}</button>
                    </form>
                  </aside>
                )}
              </article>
              {reelMode === 'forYou' && ((postIndex + 1) % 4 === 0 || postIndex === reelPosts.length - 1) && promotedJobs[Math.floor(postIndex / 4)] && (() => {
                const job = promotedJobs[Math.floor(postIndex / 4)];
                return <ReelJobCard key={`job-${job.id}`} job={job} onOpen={onOpenJob} />;
              })()}
              {((postIndex + 1) % 6 === 0 || postIndex === reelPosts.length - 1) && sponsoredAds.length > 0 && <SponsoredAdCard key={`reel-ad-${postIndex}-${sponsoredAds[Math.floor(postIndex / 6) % sponsoredAds.length].id}`} ad={sponsoredAds[Math.floor(postIndex / 6) % sponsoredAds.length]} placement="reels" />}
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
        <label className="reel-context-speed"><span><Icon name="play" /> Playback speed</span><select aria-label="Playback speed" value={[0.75, 1, 1.25, 1.5, 2].includes(playbackRate) ? playbackRate : 1} onChange={event => { setPlaybackRate(Number(event.target.value)); setVideoContextMenu(null); }}>
          <option value="0.75">0.75x</option><option value="1">1.0x</option><option value="1.25">1.25x</option><option value="1.5">1.5x</option><option value="2">2.0x</option>
        </select></label>
        <button type="button" role="switch" aria-checked={autoScroll} className="reel-context-menu-row" onClick={() => { setAutoScroll(value => !value); setVideoContextMenu(null); }}><span><Icon name="arrow-down" /> Auto scroll</span><span className={`reel-context-switch ${autoScroll ? 'active' : ''}`} aria-hidden="true"><i /></span></button>
        <button type="button" className="reel-context-menu-row" onClick={() => { setVideoContextMenu(null); void toggleFloatingPlayer(contextMenuPost.id); }}><span><Icon name="clapperboard" /> Floating player</span><span className="reel-context-menu-trailing">{floatingPlayerId === contextMenuPost.id ? 'On' : 'Open'}</span></button>
        <button type="button" className={`reel-context-menu-row ${contextCaptionsAvailable ? '' : 'unavailable'}`} onClick={() => { toggleCaptions(contextMenuPost.id); setVideoContextMenu(null); }}><span><Icon name="message" /> Captions</span><span className="reel-context-menu-trailing">{contextCaptionsAvailable ? captionsEnabled ? 'On' : 'Off' : 'Unavailable'}</span></button>
        <button type="button" className={`reel-context-menu-row ${!contextMenuPost.allow_download && contextMenuPost.owner !== currentUserId && !isAdmin ? 'unavailable' : ''}`} onClick={() => { handleReelDownload(contextMenuPost); setVideoContextMenu(null); }}><span><Icon name="arrow-down" /> Download video</span></button>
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
  kind, busy, message, sharedReel = null, editingPost = null, initialDraft = null, initialStep = 0,
  onClose, onSubmit, onClearMessage, onSavePostDraft,
}: {
  kind: CreateKind;
  busy: boolean;
  message: string;
  sharedReel?: Post | null;
  editingPost?: Post | null;
  initialDraft?: PostDraft | null;
  initialStep?: number;
  onClose: () => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onClearMessage: () => void;
  onSavePostDraft?: (formData: FormData, id: string | null, media: DraftMedia[], files: File[], cover: File | null, coverUrl: string | null) => Promise<PostDraft>;
}) {
  const [selectedMedia, setSelectedMedia] = useState<File[]>([]);
  const [selectedCameraMedia, setSelectedCameraMedia] = useState<File[]>([]);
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
  const cameraInputRef = useRef<HTMLInputElement>(null);
  const coverInputRef = useRef<HTMLInputElement>(null);
  const storyGalleryInputRef = useRef<HTMLInputElement>(null);
  const storyCameraInputRef = useRef<HTMLInputElement>(null);
  const allSelectedMedia = [...selectedMedia, ...selectedCameraMedia];
  const previewUrls = useMemo(() => allSelectedMedia.map(file => URL.createObjectURL(file)), [selectedMedia, selectedCameraMedia]);
  useEffect(() => () => previewUrls.forEach(url => URL.revokeObjectURL(url)), [previewUrls]);
  useEffect(() => { onClearMessage(); }, [kind, onClearMessage]);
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
  useEffect(() => () => { if (coverPreviewUrl) URL.revokeObjectURL(coverPreviewUrl); }, [coverPreviewUrl]);

  async function saveDraftNow() {
    if (!isPost || editingPost || !onSavePostDraft || draftSavingRef.current || !formRef.current) return;
    const formData = new FormData(formRef.current);
    const files = [...selectedMedia, ...selectedCameraMedia];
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
      setDraftStatus(`Draft save failed: ${error instanceof Error ? error.message : String(error)}`);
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
    <div className="modal-backdrop" onMouseDown={onClose}>
      <form ref={formRef} className={`card modal create-dialog ${isPost ? 'create-post-dialog' : ''}`} onChange={scheduleDraftAutosave} onSubmit={event => {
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
              <div className="composer-media-actions"><button type="button" className="composer-media-button" onClick={() => galleryInputRef.current?.click()}><Icon name="plus"/> Add photos or video</button><button type="button" className="composer-media-button" onClick={() => cameraInputRef.current?.click()}><Icon name="camera"/> Take a photo</button></div>
              <input ref={galleryInputRef} className="composer-file-input" type="file" name="media" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" multiple onChange={event => setSelectedMedia(Array.from(event.currentTarget.files ?? []))} aria-label="Choose photos or video from gallery" />
              <input ref={cameraInputRef} className="composer-file-input" type="file" name="camera_media" accept="image/*" capture="environment" onChange={event => setSelectedCameraMedia(Array.from(event.currentTarget.files ?? []))} aria-label="Take a photo with camera" />
              <p className="muted tiny composer-media-hint">Choose up to 10 photos, or one MP4/WebM video. Select again to replace your selection.</p>
              {(draftPreviewMedia.length > 0 || allSelectedMedia.length > 0) && <div className="media-upload-previews" aria-label="Post media preview">
                {draftPreviewMedia.map((item, index) => <div className="create-media-preview" key={`${item.url}-${index}`}>
                  {item.type === 'video' ? <SignedVideo src={item.url} poster={item.thumbnail ?? undefined} muted playsInline preload="metadata" /> : <SignedImage src={item.url} alt="Saved post image preview" />}
                  {initialDraft && <button type="button" aria-label={`Remove ${item.name}`} onClick={() => { setSavedMedia(current => current.filter(media => media.url !== item.url)); scheduleDraftAutosave(); }}>Remove</button>}
                </div>)}
                {allSelectedMedia.map((file, index) => <div className="create-media-preview" key={`${file.name}-${index}`}>
                  {file.type.startsWith('video/') ? <video src={previewUrls[index]} controls playsInline preload="metadata" /> : <img src={previewUrls[index]} alt={`Selected image ${index + 1}`} />}
                  <button type="button" aria-label={`Remove ${file.name}`} onClick={() => { if (index < selectedMedia.length) setSelectedMedia(current => current.filter((_, itemIndex) => itemIndex !== index)); else setSelectedCameraMedia(current => current.filter((_, itemIndex) => itemIndex !== index - selectedMedia.length)); }}>Remove</button>
                </div>)}
              </div>}
              <label className="field-label">Cover image (optional)<input ref={coverInputRef} type="file" name="cover_media" accept="image/jpeg,image/png,image/webp,image/gif" onChange={event => setSelectedCover(event.currentTarget.files?.[0] ?? null)} /><small className="muted">Choose an image to use as the video cover.</small></label>
              {selectedCover && coverPreviewUrl && <div className="create-cover-preview"><img src={coverPreviewUrl} alt="Selected cover preview"/><button type="button" className="text-button" onClick={() => { setSelectedCover(null); if (coverInputRef.current) coverInputRef.current.value = ''; }}>Remove cover</button></div>}
              {!selectedCover && savedCoverUrl && <div className="create-cover-preview"><SignedImage src={savedCoverUrl} alt="Saved cover preview"/><button type="button" className="text-button" onClick={() => setSavedCoverUrl(null)}>Remove cover</button></div>}
            </fieldset>
            <fieldset className="create-post-step" hidden={postStep !== 1}>
              <legend>Post details</legend>
              <label className="field-label">Caption<textarea name="content" defaultValue={initialDraft?.content ?? editingPost?.content ?? ''} placeholder="Write a caption. Add #hashtags or @mentions…" maxLength={3000} rows={6} /></label>
              <p className="muted tiny">Hashtags and @mentions in your caption are linked automatically.</p>
              <label className="field-label">Location<input name="location" defaultValue={initialDraft?.location ?? editingPost?.location ?? ''} placeholder="Add a place" maxLength={160} /></label>
              <label className="field-label">Accessibility description<input name="alt_text" defaultValue={initialDraft?.alt_text ?? editingPost?.alt_text ?? ''} placeholder="Describe the media for screen reader users" maxLength={500} /></label>
            </fieldset>
            <fieldset className="create-post-step" hidden={postStep !== 2}>
              <legend>Audience and privacy</legend>
              <label className="field-label">Who can see this post<select name="visibility" defaultValue={initialDraft?.visibility ?? editingPost?.visibility ?? 'public'}><option value="public">Public</option><option value="private">Followers</option><option value="only_me">Only me</option></select></label>
              <div className="audience-explanations"><p><strong>Public</strong><span>Anyone can view it. Private accounts still limit access to approved followers.</span></p><p><strong>Followers</strong><span>Only approved followers can view it.</span></p><p><strong>Only me</strong><span>Only you can view it.</span></p></div>
            </fieldset>
            <fieldset className="create-post-step" hidden={postStep !== 3}>
              <legend>Advanced options</legend>
              <label className="checkbox-row"><input type="checkbox" name="allow_comments" defaultChecked={initialDraft?.allow_comments ?? editingPost?.allow_comments ?? true} /> Allow comments</label>
              <label className="checkbox-row"><input type="checkbox" name="allow_sharing" defaultChecked={initialDraft?.allow_sharing ?? editingPost?.allow_sharing ?? true} /> Allow sharing</label>
              <label className="checkbox-row"><input type="checkbox" name="allow_repost" defaultChecked={initialDraft?.allow_repost ?? editingPost?.allow_repost ?? true} /> Allow reposting</label>
              <label className="checkbox-row"><input type="checkbox" name="allow_download" defaultChecked={initialDraft?.allow_download ?? editingPost?.allow_download ?? false} /> Allow video downloads where supported</label>
              <label className="checkbox-row"><input type="checkbox" name="hide_like_count" defaultChecked={initialDraft?.hide_like_count ?? editingPost?.hide_like_count ?? false} /> Hide like counts</label>
            </fieldset>
            <section className="create-post-step" hidden={postStep !== 4} aria-label="Review and publish">
              <h3>Review your post</h3>
              <p>{initialDraft?.content || editingPost?.content || 'Your caption will appear here after you add it.'}</p>
              <p className="muted small">{draftPreviewMedia.length + allSelectedMedia.length} media item(s) · {initialDraft?.visibility ?? editingPost?.visibility ?? 'public'} audience</p>
              {draftStatus && <p className={draftStatus.startsWith('Draft save failed') ? 'status-message' : 'muted small'} role="status">{draftStatus}</p>}
            </section>
            {!draftStatus && initialDraft && <span className="sr-only">Draft opened</span>}
            <input type="hidden" name="draft_id" value={draftId ?? ''} />
            {draftStatus && postStep !== 4 && <p className={`draft-autosave-status ${draftStatus.startsWith('Draft save failed') ? 'error' : ''}`} role="status">{draftStatus}</p>}
          </>
        ) : isStory ? (
          <>
            {sharedReel && <div className="story-reel-share-preview">{sharedReel.thumbnail_url ? <SignedImage src={sharedReel.thumbnail_url} alt="Reel preview"/> : sharedReel.media_url && <SignedVideo src={sharedReel.media_url} muted playsInline preload="metadata"/>}<span><strong>{sharedReel.owner_name}</strong><small>Original Reel</small><small>{sharedReel.content}</small></span></div>}
            <label className="field-label">Story text (optional)<textarea name="caption" placeholder="Add a status or caption…" maxLength={500} rows={3} /></label>
            {!sharedReel && <div className="composer-media-actions"><button type="button" className="composer-media-button" onClick={() => storyGalleryInputRef.current?.click()}><Icon name="plus"/> Choose story media</button><button type="button" className="composer-media-button" onClick={() => storyCameraInputRef.current?.click()}><Icon name="camera"/> Capture story</button></div>}
            {!sharedReel && <>
            <input ref={storyGalleryInputRef} className="composer-file-input" type="file" name="story_media" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" aria-label="Choose story photo or video" />
            <input ref={storyCameraInputRef} className="composer-file-input" type="file" name="story_camera" accept="image/*" capture="environment" aria-label="Take a story photo with camera" />
            <p className="muted tiny composer-media-hint">Stories expire after 24 hours. Camera access depends on your device and browser.</p>
            <label className="field-label">Add music / audio (optional)<input type="file" name="story_audio" accept="audio/*" /><span className="muted tiny">Upload audio you have permission to use. Viewers can play it with the story.</span></label>
            </>}
          </>
        ) : isAd ? (
          <>
            <label className="field-label">Campaign name<input name="title" required minLength={3} maxLength={100} /></label>
            <label className="field-label">Advertisement text<textarea name="content" placeholder="What are you promoting?" required maxLength={1000} rows={3} /></label>
            <label className="field-label">Image or video<input name="ad_media" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" required /><span className="muted tiny">Up to 30 MB. Your ad must pass review before delivery.</span></label>
            <label className="field-label">Destination website<input name="destination_url" type="url" placeholder="https://example.com" required /></label>
            <div className="form-grid-2">
              <label className="field-label">Total budget (Rs)<input name="budget" type="number" min="1" step="1" required /></label>
              <label className="field-label">Daily limit (optional)<input name="daily_budget" type="number" min="1" step="1" /><span className="muted tiny">Must not exceed total budget.</span></label>
              <label className="field-label">Audience area<select name="audience" defaultValue="All Pakistan"><option>All Pakistan</option><option>Lahore</option><option>Karachi</option><option>Islamabad</option><option>Remote</option></select></label>
              <label className="field-label">Call to action<select name="call_to_action" defaultValue="Learn more"><option>Learn more</option><option>Shop now</option><option>Sign up</option><option>Contact us</option><option>Book now</option></select></label>
              <label className="field-label">Starts<input name="starts_at" type="datetime-local" required defaultValue={localDateTime(1)} /></label>
              <label className="field-label">Ends<input name="ends_at" type="datetime-local" required defaultValue={localDateTime(24 * 7)} /></label>
            </div>
            <fieldset className="ad-placement-fieldset"><legend>Placements</legend>
              {(['feed', 'reels', 'explore'] as const).map((placement, index) => <label className="checkbox-row" key={placement}><input type="checkbox" name="placements" value={placement} defaultChecked={index === 0} />{placement === 'feed' ? 'Home feed' : placement === 'reels' ? 'Reels' : 'Explore'}</label>)}
            </fieldset>
          </>
        ) : (
          <>
            <input name="title" placeholder={kind === 'business' ? 'Business name' : 'Title'} required minLength={3} maxLength={100} />
            <select name="category" defaultValue={kind === 'job' ? 'Business' : 'Other'}>
              {categories.map(category => <option key={category}>{category}</option>)}
            </select>
            <textarea name="description" placeholder="Description" required maxLength={3000} rows={4} />
            <input name="city" placeholder="City or Remote" defaultValue="Remote" maxLength={80} />
            {needsPrice && <input name="price" type="number" min="0" step="1" placeholder={kind === 'job' ? 'Monthly pay (Rs, optional)' : 'Price (Rs)'} required={kind !== 'job'} />}
            {kind === 'job' && <select name="jobType"><option>Full-time</option><option>Part-time</option><option>Internship</option><option>Freelance</option></select>}
            {kind === 'event' && <input name="eventDate" type="date" />}
          </>
        )}
        <div className="row end">
          <button type="button" className="button button-outline" onClick={onClose}>Cancel</button>
          <button className="button" disabled={busy}>{busy ? 'Publishing...' : 'Publish'}</button>
        </div>
      </form>
    </div>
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
      db.from('products').select('id,owner,name,description,category,subcategory,images,video_url,price,discount_price,stock_quantity,condition,brand,sku,variations,sizes,colors,delivery_charges,return_policy,specifications,location,city,country,whatsapp_phone,availability_status,created_at').in('availability_status', ['in_stock', 'pre_order']).order('created_at', { ascending: false }).limit(12),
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
      </div>)}</div> : <p className="muted small home-rail-empty">People you may know will appear here as you discover TRELQO.</p>}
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
  const [profileTargetId, setProfileTargetId] = useState('');
  const [reelTargetId, setReelTargetId] = useState('');
  const [reelResumeTime, setReelResumeTime] = useState(0);
  const [profileFromReels, setProfileFromReels] = useState(false);
  const profileSwipeStart = useRef<{ x: number; y: number } | null>(null);
  const profileMouseSwipeStart = useRef<{ x: number; y: number } | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [sidebarCreateOpen, setSidebarCreateOpen] = useState(false);
  const [sidebarPreferenceLoaded, setSidebarPreferenceLoaded] = useState(false);
  const [session, setSession] = useState<Session | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [message, setMessage] = useState('');
  const clearMessage = useCallback(() => setMessage(''), []);
  const reportReelError = useCallback((error: unknown) => {
    setMessage(error instanceof Error ? `Reel playback error: ${error.message}` : 'Reel playback failed.');
  }, []);
  const recordReelView = useCallback(async (postId: string) => {
    if (!db || !session) return;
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
  }, [session]);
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
  const [exploreSearchOpen, setExploreSearchOpen] = useState(false);
  useEffect(() => {
    if (!session || search.trim().length < 2) return;
    const timer = window.setTimeout(() => { void recordRecommendationEvent(null, 'search'); }, 700);
    return () => window.clearTimeout(timer);
  }, [search, session?.user.id, recordRecommendationEvent]);
  const [createKind, setCreateKind] = useState<CreateKind | null>(null);
  const [storyReelPost, setStoryReelPost] = useState<Post | null>(null);
  const [editingPost, setEditingPost] = useState<Post | null>(null);
  const [postEditorStep, setPostEditorStep] = useState(0);
  const [postDraftToEdit, setPostDraftToEdit] = useState<PostDraft | null>(null);
  const [postDrafts, setPostDrafts] = useState<PostDraft[]>([]);
  const [postDraftsLoading, setPostDraftsLoading] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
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
  const [reelMode, setReelMode] = useState<'forYou' | 'following'>('forYou');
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
  const [shareRecipientQuery, setShareRecipientQuery] = useState('');
  const [shareRecipients, setShareRecipients] = useState<ConnectionPerson[]>([]);
  const [shareRecipientIds, setShareRecipientIds] = useState<Set<string>>(new Set());
  const [shareRecipientsLoading, setShareRecipientsLoading] = useState(false);
  const [messageBusy, setMessageBusy] = useState(false);
  const [conversationMembers, setConversationMembers] = useState<ConversationMember[]>([]);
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
  const [forwardMessageId, setForwardMessageId] = useState('');
  const [messagePrivacy, setMessagePrivacy] = useState<'everyone' | 'followers' | 'following' | 'nobody'>('everyone');
  const [appLanguage, setAppLanguage] = useState('en');
  const [settingsSearch, setSettingsSearch] = useState('');
  const [settingsActiveCategory, setSettingsActiveCategory] = useState('settings-privacy');
  const [blockedUsers, setBlockedUsers] = useState<MessageProfile[]>([]);
  const fileInputRef = useRef<HTMLInputElement>(null);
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
  const profileCursorRef = useRef<PageCursor | null>(null);
  const profileGenerationRef = useRef(0);
  const profileLoadingRef = useRef(false);
  const profileSentinelRef = useRef<HTMLDivElement>(null);
  const commentCursorRef = useRef<Record<string, PageCursor | null>>({});
  const commentLoadingRef = useRef<Set<string>>(new Set());
  const commentsLoadedRef = useRef<Set<string>>(new Set());
  const loadingFeedRef = useRef(false);
  const loadingReelsRef = useRef(false);
  const feedSentinelRef = useRef<HTMLDivElement>(null);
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
    const urls = rows.flatMap(row => [row.media_url, ...(row.media_urls ?? []), row.thumbnail_url].filter((value): value is string => Boolean(value)));
    const grouped = new Map<MediaBucket, Set<string>>();
    urls.forEach(mediaUrl => {
      const bucket = storageBucketFromUrl(mediaUrl);
      const path = bucket ? storagePathFromPublicUrl(mediaUrl, bucket) : null;
      if (!bucket || !path) return;
      if (!grouped.has(bucket)) grouped.set(bucket, new Set());
      grouped.get(bucket)!.add(path);
    });
    if (!grouped.size) return rows;
    const signed = new Map<string, string>();
    await Promise.all([...grouped].map(async ([bucket, paths]) => {
      const { data, error } = await db!.storage.from(bucket).createSignedUrls([...paths], 86400);
      if (!error) (data ?? []).forEach(item => { if (item.path && item.signedUrl) signed.set(`${bucket}:${item.path}`, item.signedUrl); });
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
      db.from('post_likes').select('post_id,user_id').in('post_id', rows.map(post => post.id)),
      db.from('posts').select('id,media_urls,thumbnail_url').in('id', rows.map(post => post.id)),
    ]);
    if (profilesResult.error || likesResult.error || mediaResult.error) {
      throw new Error(profilesResult.error?.message ?? likesResult.error?.message ?? mediaResult.error?.message ?? 'Could not enrich posts');
    }
    const badgeResult = ownerIds.length ? await db.from('profiles').select('id,verification_badge').in('id', ownerIds) : { data: [] };
    const badgeById = new Map(((badgeResult.data ?? []) as { id: string; verification_badge?: Profile['verification_badge'] }[]).map(item => [item.id, item.verification_badge]));
    const mediaById = new Map(((mediaResult.data ?? []) as { id: string; media_urls: string[]; thumbnail_url: string | null }[]).map(item => [item.id, item]));
    const names = new Map(((profilesResult.data ?? []) as { id: string; name: string; username: string; avatar_url: string | null }[])
      .map(item => [item.id, item]));
    const likes = (likesResult.data ?? []) as { post_id: string; user_id: string }[];
    const likeCounts = new Map<string, number>();
    likes.forEach(like => likeCounts.set(like.post_id, (likeCounts.get(like.post_id) ?? 0) + 1));
    const enriched = rows.map(post => ({
      ...post,
      media_urls: mediaById.get(post.id)?.media_urls ?? post.media_urls ?? (post.media_url ? [post.media_url] : []),
      thumbnail_url: mediaById.get(post.id)?.thumbnail_url ?? post.thumbnail_url ?? null,
      owner_name: names.get(post.owner)?.name ?? 'Member',
      owner_username: names.get(post.owner)?.username,
      owner_avatar_url: names.get(post.owner)?.avatar_url ?? null,
      owner_verification_badge: badgeById.get(post.owner) ?? null,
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

  async function rememberAccountSession(nextSession: Session) {
    if (!db) return;
    try {
      const client = getAccountAuthClient(nextSession.user.id);
      const { data: existingResult, error: existingError } = await client.auth.getSession();
      if (existingError) throw existingError;
      if (existingResult.session?.access_token !== nextSession.access_token) {
        const { error } = await client.auth.setSession({
          access_token: nextSession.access_token,
          refresh_token: nextSession.refresh_token,
        });
        if (error) throw error;
      }

      const accounts = parseDeviceAccounts(localStorage.getItem(deviceAccountsStorageKey));
      let account = accounts.find(item => item.id === nextSession.user.id);
      if (!account) {
        const { data, error } = await client.from('profiles')
          .select('id,name,username,avatar_url')
          .eq('id', nextSession.user.id)
          .maybeSingle();
        if (error) throw error;
        const meta = nextSession.user.user_metadata ?? {};
        const fallbackName = String(meta.name ?? meta.full_name ?? nextSession.user.email?.split('@')[0] ?? 'Member').slice(0, 60);
        const fallbackAvatar = typeof meta.avatar_url === 'string' ? meta.avatar_url
          : typeof meta.picture === 'string' ? meta.picture : null;
        account = {
          id: nextSession.user.id,
          name: data?.name ?? fallbackName,
          username: data?.username ?? '',
          avatar_url: data?.avatar_url ?? fallbackAvatar,
        };
      }
      const { data: activeResult, error: activeError } = await db.auth.getSession();
      if (activeError) throw activeError;
      const updatedAccounts = [...accounts.filter(item => item.id !== account?.id), account];
      storeDeviceAccounts(updatedAccounts);
      setDeviceAccounts(updatedAccounts);
      if (activeResult.session?.user.id === nextSession.user.id) {
        localStorage.setItem(activeDeviceAccountStorageKey, account.id);
        setActiveAccountId(account.id);
      }
    } catch (error) {
      setMessage(error instanceof Error ? `Could not securely save this account on the device: ${error.message}` : 'Could not save this account on the device.');
    }
  }

  useEffect(() => {
    const readRoute = () => {
      const params = new URLSearchParams(window.location.search);
      const route = params.get('view');
      const path = route && navigation.some(item => item.path === route) ? route : '/';
      setCurrentPath(path);
      if (path === '/settings') {
        const requestedSection = window.location.hash.slice(1);
        if (settingsCategories.some(category => category.target === `#${requestedSection}`)) setSettingsActiveCategory(requestedSection);
      }
      setProfileTargetId(path === '/profile' ? params.get('user') ?? '' : '');
      setReelTargetId(path === '/reels' ? params.get('reel') ?? '' : '');
      setReelResumeTime(path === '/reels' ? Math.max(0, Number(params.get('reelTime') ?? 0)) : 0);
      setProfilePostId(path === '/' ? params.get('post') ?? '' : '');
      if (path !== '/profile') setProfileFromReels(false);
    };
    readRoute();
    window.addEventListener('popstate', readRoute);

  return () => window.removeEventListener('popstate', readRoute);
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
    const syncSection = () => {
      const sectionId = window.location.hash.slice(1);
      if (settingsCategories.some(category => category.target === `#${sectionId}`)) setSettingsActiveCategory(sectionId);
    };
    syncSection();
    window.addEventListener('popstate', syncSection);
    return () => window.removeEventListener('popstate', syncSection);
  }, [currentPath]);

  useEffect(() => {
    try { setSidebarCollapsed(window.localStorage.getItem('trelqo-sidebar-collapsed') === 'true'); }
    catch { /* Keep the expanded layout if local storage is unavailable. */ }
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
      const ownerIds = [...new Set(rows.map(row => row.owner))];
      const profileResult = ownerIds.length
        ? await db.from('profiles').select('id,name,verification_badge').in('id', ownerIds)
        : { data: [], error: null };
      if (profileResult.error) throw profileResult.error;
      const commentProfiles = new Map(((profileResult.data ?? []) as { id: string; name: string; verification_badge?: Profile['verification_badge'] }[]).map(person => [person.id, person]));
      const incoming = rows.map(row => ({ ...row, owner_name: commentProfiles.get(row.owner)?.name ?? 'Member', owner_verification_badge: commentProfiles.get(row.owner)?.verification_badge ?? null }));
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
      setMessage(error instanceof Error ? `Comments could not be loaded: ${error.message}` : 'Comments could not be loaded.');
    } finally {
      commentLoadingRef.current.delete(postId);
      setCommentsLoading(current => { const next = new Set(current); next.delete(postId); return next; });
    }
  }

  async function loadCommentCounts(postIds: string[]) {
    if (!db || !postIds.length) return;
    const { data, error } = await db.rpc('get_post_comment_counts', { target_posts: postIds });
    if (error) return;
    setCommentCounts(current => ({
      ...current,
      ...Object.fromEntries(((data ?? []) as { post_id: string; comment_count: number }[])
        .map(row => [row.post_id, Number(row.comment_count)])),
    }));
  }

  const loadStories = useCallback(async (userId: string) => {
    if (!db) return;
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
      ownPostResult,
      reelsResult,
      repostResult,
      likeResult,
      listingResult,
      legacyServiceResult,
      actionResult,
      savedResult,
      followResult,
      campaignResult,
      conversationMemberResult,
      blockedResult,
    ] = await Promise.all([
      db.from('posts').select('*').order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20),
      db.from('posts').select('*').eq('owner', userId).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20),
      db.from('posts').select('*').eq('media_type', 'video').not('media_url', 'is', null).order('created_at', { ascending: false }).order('id', { ascending: false }).limit(20),
      db.from('post_reposts').select('post_id,user_id,created_at'),
      db.from('post_likes').select('post_id,user_id'),
      db.from('listings').select('*').order('created_at', { ascending: false }).limit(100),
      db.from('services').select('id,owner,title,description,price,city,category,created_at').order('created_at', { ascending: false }).limit(50),
      db.from('listing_actions').select('listing_id,action').eq('user_id', userId),
      db.from('saved_items').select('post_id,listing_id').eq('user_id', userId),
      db.from('follows').select('followed').eq('follower', userId),
      db.from('ad_campaigns').select('*').eq('owner', userId).order('created_at', { ascending: false }),
      db.from('conversation_members').select('conversation_id,user_id,role,status,inbox_category,last_read_at').eq('user_id', userId),
      db.from('blocked_users').select('blocked_user_id').eq('user_id', userId),
    ]);

    if (requestId !== workspaceGenerationRef.current) return;
    const postLoadFailure = [postResult.error, ownPostResult.error, reelsResult.error].find(Boolean);
    if (postLoadFailure) {
      setMessage(postLoadFailure.message);
      setLoading(false);
      return;
    }
    let postRows = Array.from(new Map(
      [...(postResult.data ?? []), ...(ownPostResult.data ?? []), ...(reelsResult.data ?? [])].map(post => [post.id, post]),
    ).values()).sort((left, right) => right.created_at.localeCompare(left.created_at)) as Omit<Post, 'owner_name' | 'owner_avatar_url' | 'like_count'>[];
    feedCursorRef.current = pageCursor((postResult.data ?? []) as { id: string; created_at: string }[]);
    setHasMoreFeed(hasNextPage(postResult.data ?? [], 20));

    const failed = [
      likeResult.error, listingResult.error,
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
      const extraPostsResult = await db.from('posts').select('*').in('id', extraPostIds);
      if (requestId !== workspaceGenerationRef.current) return;
      if (extraPostsResult.error) setMessage(extraPostsResult.error.message);
      else {
        postRows = Array.from(new Map(
          [...postRows, ...(extraPostsResult.data ?? [])].map(post => [post.id, post]),
        ).values()).sort((left, right) => right.created_at.localeCompare(left.created_at)) as typeof postRows;
      }
    }

    const listingRows = (listingResult.data ?? []) as Omit<Listing, 'owner_name'>[];
    const legacyRows = (legacyServiceResult.data ?? []) as {
      id: number; owner: string; title: string; description: string; price: number; city: string; category: string; created_at: string;
    }[];
    const memberRows = (conversationMemberResult.data ?? []) as ConversationMember[];
    const conversationIds = memberRows.map(member => member.conversation_id);
    const [conversationRowsResult, membersResult, latestMessagesResult] = conversationIds.length
      ? await Promise.all([
        db.from('conversations').select('id,user_a,user_b,listing_id,is_group,title,created_by,created_at').in('id', conversationIds),
        db.from('conversation_members').select('conversation_id,user_id,role,status,inbox_category,last_read_at').in('conversation_id', conversationIds),
        db.from('messages').select('conversation_id,sender,content,message_type,created_at').in('conversation_id', conversationIds).order('created_at', { ascending: false }).limit(2000),
      ])
      : [
        { data: [], error: null },
        { data: [], error: null },
        { data: [], error: null },
      ];
    if (requestId !== workspaceGenerationRef.current) return;
    const conversationQueryError = [conversationRowsResult.error, membersResult.error, latestMessagesResult.error].find(Boolean);
    if (conversationQueryError) {
      setMessage(conversationQueryError.message);
      setLoading(false);
      return;
    }
    const conversationRows = (conversationRowsResult.data ?? []) as {
      id: string; user_a: string; user_b: string; listing_id: string | null; is_group: boolean; title: string; created_by: string | null; created_at: string;
    }[];
    const allMembers = (membersResult.data ?? []) as ConversationMember[];
    const latestMessages = (latestMessagesResult.data ?? []) as Pick<Message, 'conversation_id' | 'sender' | 'content' | 'message_type' | 'created_at'>[];
    const conversationsWithIncoming = [...new Set(latestMessages.filter(item => item.sender !== userId).map(item => item.conversation_id))];
    if (conversationsWithIncoming.length) {
      const receiptResults = await Promise.all(conversationsWithIncoming.map(conversationId =>
        db.rpc('mark_conversation_delivered', { target_conversation: conversationId }),
      ));
      if (requestId !== workspaceGenerationRef.current) return;
      const receiptError = receiptResults.find(result => result.error)?.error;
      if (receiptError) setMessage(receiptError.message);
    }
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
      .select('id,username,name,headline,bio,skills,location,city,is_private,account_status,role,avatar_url,cover_url,website,instagram_url,linkedin_url,youtube_url,links,message_privacy,app_language,reduced_motion,font_scale')
      .in('id', ids);
    if (requestId !== workspaceGenerationRef.current) return;
    if (profileResult.error) {
      setMessage(profileResult.error.message);
      setLoading(false);
      return;
    }

    const profileRows = (profileResult.data ?? []) as Profile[];
    const badgeResult = profileRows.length
      ? await db.from('profiles').select('id,verification_badge').in('id', profileRows.map(item => item.id))
      : { data: [] };
    const badgesById = new Map(((badgeResult.data ?? []) as { id: string; verification_badge?: Profile['verification_badge'] }[]).map(row => [row.id, row.verification_badge]));
    const profiles = profileRows.map(item => ({ ...item, verification_badge: badgesById.get(item.id) ?? null }));
    const profileMap = new Map(profiles.map(item => [item.id, item]));
    const likes = (likeResult.data ?? []) as { post_id: string; user_id: string }[];
    const likeCounts = new Map<string, number>();
    likes.forEach(like => likeCounts.set(like.post_id, (likeCounts.get(like.post_id) ?? 0) + 1));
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
      setMessage('Your account is suspended and cannot access TRELQO right now.');
      return;
    }
    const hydratedPosts = postRows.map(post => ({
      ...post,
      owner_name: profileMap.get(post.owner)?.name ?? 'Member',
      owner_avatar_url: profileMap.get(post.owner)?.avatar_url ?? null,
      owner_verification_badge: profileMap.get(post.owner)?.verification_badge ?? null,
      like_count: likeCounts.get(post.id) ?? 0,
    }));
    setPosts(await signPostRows(hydratedPosts));
    void loadCommentCounts(postRows.map(post => post.id));
    setLikedPosts(new Set(likes.filter(like => like.user_id === userId).map(like => like.post_id)));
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
      const recent = latestMessages.filter(item => item.conversation_id === conversation.id);
      const lastMessage = recent[0];
      const unreadCount = ownMember?.last_read_at
        ? recent.filter(item => item.sender !== userId && item.created_at > ownMember.last_read_at!).length
        : recent.filter(item => item.sender !== userId).length;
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
        last_message: lastMessage
          ? lastMessage.message_type === 'text'
            ? lastMessage.content
            : lastMessage.message_type === 'voice'
              ? 'Sent a voice message'
              : `Sent a ${lastMessage.message_type}`
          : '',
        last_message_at: lastMessage?.created_at ?? conversation.created_at,
        unread_count: unreadCount,
      };
    }).filter(conversation => conversation.status !== 'declined').sort((a, b) => b.last_message_at.localeCompare(a.last_message_at)));
    setLoading(false);
  }, []);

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
      let query = db.from('posts').select('*')
        .order('created_at', { ascending: false })
        .order('id', { ascending: false })
        .limit(20);
      const cursor = feedCursorRef.current ?? { created_at: current[current.length - 1].created_at, id: current[current.length - 1].id };
      query = query.or(`created_at.lt.${cursor.created_at},and(created_at.eq.${cursor.created_at},id.lt.${cursor.id})`);
      const { data, error } = await query;
      if (error) throw error;
      const rows = (data ?? []) as Post[];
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

  const loadReelFeed = useCallback(async (reset = false) => {
    if (!db || !session || loadingReelsRef.current) return;
    if (reset) {
      setReelPosts([]);
      reelPostsRef.current = [];
      reelCursorRef.current = null;
      setHasMoreReels(true);
      setRecommendationError('');
    }
    loadingReelsRef.current = true;
    setLoadingMoreReels(true);
    try {
      let rows: Post[] = [];
      let followingHasMore: boolean | null = null;
      let followingCursor: { time: string; id: string } | null = null;
      const [feedbackResult, interestsResult, visitsResult] = await Promise.all([
        db.from('recommendation_feedback').select('post_id,creator_id,hashtag,feedback_type').eq('user_id', session.user.id),
        db.from('user_interests').select('interest,score').eq('user_id', session.user.id).order('score', { ascending: false }).limit(40),
        db.from('recommendation_events').select('event_context').eq('user_id', session.user.id).eq('event_type', 'profile_visit').order('created_at', { ascending: false }).limit(100),
      ]);
      if (feedbackResult.error || interestsResult.error || visitsResult.error) throw feedbackResult.error ?? interestsResult.error ?? visitsResult.error;
      const feedbackRows = (feedbackResult.data ?? []) as { post_id: string | null; creator_id: string | null; hashtag: string | null; feedback_type: string }[];
      const notInterestedIds = feedbackRows.filter(item => item.feedback_type === 'not_interested').flatMap(item => item.post_id ? [item.post_id] : []);
      const lessLikeThisIds = feedbackRows.filter(item => item.feedback_type === 'less_like_this').flatMap(item => item.post_id ? [item.post_id] : []);
      const moreLikeThisIds = feedbackRows.filter(item => item.feedback_type === 'more_like_this').flatMap(item => item.post_id ? [item.post_id] : []);
      const hiddenCreatorIds = feedbackRows.filter(item => item.feedback_type === 'hide_creator').flatMap(item => item.creator_id ? [item.creator_id] : []);
      const mutedHashtags = feedbackRows.filter(item => item.feedback_type === 'mute_hashtag').flatMap(item => item.hashtag ? [item.hashtag] : []);
      const excludedIds = new Set(notInterestedIds);
      const hiddenIds = new Set(hiddenCreatorIds);
      const mutedTags = new Set(mutedHashtags.map(tag => tag.toLowerCase()));
      const isAllowed = (post: Post) => !excludedIds.has(post.id) && !hiddenIds.has(post.owner)
        && !extractHashtags(post.content).some(tag => mutedTags.has(tag.toLowerCase()));
      if (reelMode === 'following') {
        const followed = [...following];
        if (!followed.length) {
          setReelPosts([]);
          reelPostsRef.current = [];
          setHasMoreReels(false);
          return;
        }
        let query = db.from('posts').select('*')
          .eq('media_type', 'video')
          .not('media_url', 'is', null)
          .in('owner', followed)
          .order('created_at', { ascending: false })
          .order('id', { ascending: false })
          .limit(10);
        const cursor = reelCursorRef.current;
        if (cursor) query = query.or(`created_at.lt.${cursor.time},and(created_at.eq.${cursor.time},id.lt.${cursor.id})`);
        const { data, error } = await query;
        if (error) throw error;
        const pageRows = (data ?? []) as Post[];
        followingHasMore = pageRows.length === 10;
        const lastPageRow = pageRows[pageRows.length - 1];
        followingCursor = lastPageRow ? { time: lastPageRow.created_at, id: lastPageRow.id } : null;
        rows = pageRows.filter(isAllowed);
        if (!rows.length) {
          if (followingCursor) reelCursorRef.current = followingCursor;
          setHasMoreReels(followingHasMore);
          return;
        }
      } else {
        const { data: candidateData, error } = await db.rpc('get_reel_candidates', { p_limit: 100 });
        if (error) throw error;
        const candidates = ((candidateData ?? []) as Post[]).filter(isAllowed);
        const engagedIds = new Set([
          ...likedPosts,
          ...[...savedItems].filter(key => key.startsWith('post:')).map(key => key.slice(5)),
          ...postReposts.filter(item => item.user_id === session.user.id).map(item => item.post_id),
        ]);
        const engagedInterests = Array.from(new Set(
          postsRef.current
            .filter(post => engagedIds.has(post.id))
            .flatMap(post => extractHashtags(post.content)),
        ));
        const learnedInterests = ((interestsResult.data ?? []) as { interest: string; score: number }[])
          .filter(item => Number(item.score) > 0)
          .map(item => item.interest);
        const interests = [...new Set([...learnedInterests, ...engagedInterests])].slice(0, 40);
        const creatorEngagement = new Map<string, number>();
        postsRef.current.filter(post => engagedIds.has(post.id)).forEach(post => {
          creatorEngagement.set(post.owner, (creatorEngagement.get(post.owner) ?? 0) + 1);
        });
        ((visitsResult.data ?? []) as { event_context: string | null }[]).forEach(visit => {
          if (visit.event_context) creatorEngagement.set(visit.event_context, (creatorEngagement.get(visit.event_context) ?? 0) + 1);
        });
        const maxCreatorEngagement = Math.max(1, ...creatorEngagement.values());
        const creatorAffinity = Object.fromEntries([...creatorEngagement].map(([creatorId, count]) => [creatorId, count / maxCreatorEngagement]));
        const ranked = await fetchRankedReels(candidates, {
          user_id: session.user.id,
          followed_ids: [...following],
          exclude_ids: reelPostsRef.current.map(post => post.id),
          interests,
          not_interested_ids: notInterestedIds,
          less_like_this_ids: lessLikeThisIds,
          more_like_this_ids: moreLikeThisIds,
          hidden_creator_ids: hiddenCreatorIds,
          muted_hashtags: mutedHashtags,
          creator_affinity: creatorAffinity,
        });
        const byId = new Map(candidates.map(candidate => [candidate.id, candidate]));
        const rankedRows = ranked
          ? ranked.map(id => byId.get(id)).filter((post): post is Post => Boolean(post))
          : [];
        rows = rankedRows.filter(post => !reelPostsRef.current.some(item => item.id === post.id)).slice(0, 10);
        if (!rows.length) {
          let feedQuery = db.rpc('get_reel_feed', { p_limit: 10, p_mode: 'for_you' });
          const cursor = reelCursorRef.current;
          if (cursor) feedQuery = db.rpc('get_reel_feed', {
            p_limit: 10,
            p_mode: 'for_you',
            p_before: cursor.time,
            p_before_id: cursor.id,
          });
          const { data, error: fallbackError } = await feedQuery;
          if (fallbackError) throw fallbackError;
          rows = ((data ?? []) as Post[]).filter(isAllowed);
        }
        rows = rows.filter(post => !reelPostsRef.current.some(item => item.id === post.id));
        if (!rows.length) {
          setHasMoreReels(false);
          return;
        }
      }
      const enriched = await enrichPostRows(rows);
      // Keep the recommendation service's ordering. Sorting by creation time here
      // silently discarded its ranking before the reels reached the viewer.
      const merged = mergePageById(reelPostsRef.current, enriched);
      setReelPosts(merged);
      reelPostsRef.current = merged;
      const chronological = [...merged].sort((left, right) =>
        right.created_at.localeCompare(left.created_at) || right.id.localeCompare(left.id));
      const oldest = chronological[chronological.length - 1];
      reelCursorRef.current = followingHasMore !== null
        ? followingCursor
        : oldest ? { time: oldest.created_at, id: oldest.id } : null;
      setHasMoreReels(followingHasMore ?? true);
    } catch (error) {
      setRecommendationError(error instanceof Error ? error.message : 'Could not load more reels.');
      setHasMoreReels(false);
    } finally {
      loadingReelsRef.current = false;
      setLoadingMoreReels(false);
    }
  }, [db, session?.user.id, following, likedPosts, savedItems, postReposts, reelMode]);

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
    setHasMoreReels(true);
    setMessage('Recommendation preferences reset.');
    void loadReelFeed(true);
  }

  const changeReelMode = useCallback((mode: 'forYou' | 'following') => {
    if (mode === reelMode) return;
    setReelMode(mode);
    setReelPosts([]);
    reelPostsRef.current = [];
    reelCursorRef.current = null;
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
    void db.from('jobs').select('*').eq('status', 'open').order('created_at', { ascending: false }).limit(20)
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
        if (!active) return;
        const signedByPath = new Map((signedRows ?? []).flatMap(item => item.path && item.signedUrl ? [[item.path, item.signedUrl] as const] : []));
        setSponsoredAds(rows.map(ad => {
          const path = storagePathFromPublicUrl(ad.media_url, 'trelqo-media');
          return path && signedByPath.has(path) ? { ...ad, media_url: signedByPath.get(path)! } : ad;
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
    if (loadingFeedRef.current || !hasMoreFeed) return;
    const node = feedSentinelRef.current;
    if (!node) return;
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) void loadMorePosts();
    }, { rootMargin: '500px' });
    observer.observe(node);
    return () => observer.disconnect();
  }, [currentPath, hasMoreFeed, loadMorePosts]);

  const scheduleWorkspaceReload = useCallback((userId: string) => {
    if (workspaceReloadTimerRef.current) clearTimeout(workspaceReloadTimerRef.current);
    workspaceReloadTimerRef.current = setTimeout(() => {
      workspaceReloadTimerRef.current = null;
      void loadWorkspace(userId);
    }, 350);
  }, [loadWorkspace]);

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
      if (event === 'PASSWORD_RECOVERY') {
        setPasswordRecovery(true);
        setPassword('');
        setMessage('Choose a new password for your account.');
      }
      setSession(nextSession);
      finishAuthBootstrap();
      if (nextSession) {
        if (window.location.search.includes('code=')) {
          const cleaned = new URL(window.location.href);
          cleaned.searchParams.delete('code');
          window.history.replaceState({}, '', cleaned);
        }
        window.setTimeout(() => void rememberAccountSession(nextSession), 0);
      }
    });
    void db.auth.getSession().then(({ data, error }) => {
      if (!active) return;
      if (error) setMessage(error.message);
      setSession(data.session);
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
        void db.rpc('is_admin').then(({ data }) => setIsAdmin(Boolean(data)));
        void loadTrelqoExtras(session.user.id);
      }
    } else {
      setIsAdmin(false);
      setNotifications([]);
      setFollowRequests([]);
    }
  }, [session?.user.id, loadWorkspace]);

  const loadTrelqoExtras = useCallback(async (userId: string) => {
    if (!db) return;
    const [notifRes, reqRes, sentReqRes, savedCatRes] = await Promise.all([
      db.from('notifications').select('*').eq('user_id', userId).order('created_at', { ascending: false }).limit(80),
      db.from('follow_requests').select('requester,target,status,created_at').eq('target', userId).eq('status', 'pending'),
      db.from('follow_requests').select('target').eq('requester', userId).eq('status', 'pending'),
      db.from('saved_items').select('product_id,service_id,job_id').eq('user_id', userId),
    ]);
    if (!notifRes.error) setNotifications((notifRes.data ?? []) as NotificationRecord[]);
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
        setNotifications(curr => [payload.new as NotificationRecord, ...curr].slice(0, 80));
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
    else if (notif.target_type === 'booking') navigate('/services');
    else if (notif.target_type === 'application') navigate('/jobs');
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
    const reasonInput = window.prompt(`Report this ${targetType}? Please describe the reason (3–500 chars):`, '');
    if (reasonInput === null) return;
    const reason = reasonInput.trim();
    if (reason.length < 3 || reason.length > 500) {
      setMessage('Report reason must be 3 to 500 characters.');
      return;
    }
    const { error } = await db.from('reports').insert({
      reporter_id: session.user.id,
      target_type: targetType,
      target_id: targetId,
      reported_user_id: reportedUserId,
      reason,
    });
    setMessage(error ? error.message : 'Report submitted for admin review.');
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
        ? db.from('products').select('id,name,brand,description,city,country,availability_status,stock_quantity')
          .or(`name.ilike.%${safeQuery}%,brand.ilike.%${safeQuery}%,description.ilike.%${safeQuery}%,category.ilike.%${safeQuery}%`)
          .ilike('city', escapeIlikePattern(userCity)).ilike('country', escapeIlikePattern(userCountry)).limit(50)
        : Promise.resolve({ data: [], error: null });
      const servicesQuery = db.from('services_catalog').select('id,title,description,category,city,country,delivery_method,availability_status')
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
          const detail = error instanceof Error ? error.message : String(error);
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
      .select('id,username,name,headline,bio,skills,location,is_private,avatar_url,cover_url,website,instagram_url,linkedin_url,youtube_url,links,message_privacy')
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
    void loadProfileItems(true);
  }, [currentPath, profileTargetId, session?.user.id, profileTab]);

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
      const { data, error } = await db.from('messages').select('*')
        .eq('conversation_id', activeConversation)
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
      const older = hydrated.reverse();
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
    if (!db || !session || !activeConversation || currentPath !== '/messages') {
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
        db.from('messages').select('*').eq('conversation_id', activeConversation)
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
  }, [activeConversation, chatReloadToken, currentPath, session?.user.id]);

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
          setMessageSearchError(error instanceof Error ? error.message : String(error));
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
          setConversationSearchError(error instanceof Error ? error.message : String(error));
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
      .subscribe(status => {
        if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') setMessage('Inbox live updates could not connect.');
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
          setMessage('Online status is temporarily unavailable.');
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
        : currentPath === '/events' ? 'event'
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
        result = feedRankedIds.flatMap(id => byId.has(id) ? [byId.get(id)!] : []);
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
        options: { data: { name: name.trim() }, emailRedirectTo: window.location.origin },
      })
      : await db.auth.signInWithPassword({ email, password });

    if (result.error?.message === 'Email not confirmed') {
      setUnconfirmedEmail(email);
      const { error } = await db.auth.resend({
        type: 'signup',
        email,
        options: { emailRedirectTo: window.location.origin },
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

  async function resendConfirmation() {
    if (!db || !unconfirmedEmail) return;
    setBusy(true);
    const { error } = await db.auth.resend({
      type: 'signup',
      email: unconfirmedEmail,
      options: { emailRedirectTo: window.location.origin },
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
      redirectTo: window.location.origin,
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
          redirectTo: `${window.location.origin}/`,
          queryParams: { prompt: 'select_account' },
        },
      });
      if (error) {
        setMessage(`Google sign-in failed: ${error.message}. Ensure the Google provider and redirect URL (${window.location.origin}/) are enabled in Supabase Authentication.`);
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

  async function switchAccount(userId: string, allowBusy = false) {
    if (!db || !session || accountBusy && !allowBusy) return false;
    if (userId === session.user.id) {
      setAccountManagerOpen(false);
      setMessage('This account is already active.');
      return true;
    }
    setAccountBusy(true);
    setMessage('Switching account…');
    try {
      const currentClient = getAccountAuthClient(session.user.id);
      const currentStored = await currentClient.auth.getSession();
      if (currentStored.error) throw currentStored.error;
      if (currentStored.data.session?.access_token !== session.access_token) {
        const { error } = await currentClient.auth.setSession({
          access_token: session.access_token,
          refresh_token: session.refresh_token,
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
      navigate('/');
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
        const optimizedAvatar = await optimizePhotoForUpload(accountAvatarFile);
        const fileName = sanitizeFileName(optimizedAvatar.name);
        const path = `${userId}/${crypto.randomUUID()}-${fileName}`;
        try {
          await uploadStorageObject(client, 'avatars', path, optimizedAvatar, data.session.access_token);
          avatarUrl = client.storage.from('avatars').getPublicUrl(path).data.publicUrl;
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
        const { error: cleanupError } = await pendingClient.auth.signOut({ scope: 'local' });
        if (cleanupError) setMessage(`Could not clear the temporary sign-in session: ${cleanupError.message}`);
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
      setMessage('Account removed from this device. The TRELQO account itself was not deleted.');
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
        const file = originalFile.type.startsWith('image/') ? await optimizePhotoForUpload(originalFile) : originalFile;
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
        allow_comments: formData.get('allow_comments') === 'on',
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
      if (audioFile && !audioFile.type.startsWith('audio/')) {
        setMessage('Choose a supported audio file for story music.');
        setBusy(false);
        return;
      }
      const uploadedPaths: { bucket: MediaBucket; path: string }[] = [];
      const uploadStoryFile = async (file: File, label: string) => {
        file = await optimizePhotoForUpload(file);
        const bucket: MediaBucket = file.type.startsWith('video/') ? 'videos' : file.type.startsWith('image/') ? 'posts' : 'trelqo-media';
        const path = `${session.user.id}/stories/${crypto.randomUUID()}-${sanitizeFileName(file.name)}`;
        const { data: freshSessionData } = await db.auth.getSession();
        await uploadStorageObject(db, bucket, path, file, freshSessionData.session?.access_token ?? session.access_token, percent => {
          setMessage(`Uploading ${label}… ${percent}%`);
        });
        uploadedPaths.push({ bucket, path });
        return db.storage.from(bucket).getPublicUrl(path).data.publicUrl;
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
      const { data: currentAuth, error: authError } = await db.auth.getSession();
      if (authError) throw authError;
      const publisherId = currentAuth.session?.user.id;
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
      const mediaFiles = [...formData.getAll('media'), ...formData.getAll('camera_media')]
        .filter((value): value is File => value instanceof File && value.size > 0);
      const draftMedia = postDraftToEdit?.media ?? [];
      const currentMediaUrls = editingPost ? (editingPost.media_urls?.length ? editingPost.media_urls : editingPost.media_url ? [editingPost.media_url] : []) : [];
      if (!field('content')) throw new Error('Add a caption before publishing.');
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
        const preparedFiles = mediaType === 'video' ? mediaFiles : await Promise.all(mediaFiles.map(optimizePhotoForUpload));
        if (preparedFiles.some(file => file.size > (mediaType === 'video' ? 50 : 15) * 1024 * 1024)
          || preparedFiles.reduce((total, file) => total + file.size, 0) > 40 * 1024 * 1024) {
          setMessage(mediaType === 'video' ? 'Videos must be 50 MB or smaller.' : 'Each image must be 15 MB or smaller and the full post must be 40 MB or smaller.');
          setBusy(false);
          return;
        }
        const bucket: MediaBucket = mediaType === 'video' ? 'videos' : 'posts';
        const { data: freshSessionData } = await db.auth.getSession();
        const accessToken = freshSessionData.session?.access_token ?? session.access_token;
        try {
          for (let index = 0; index < preparedFiles.length; index += 1) {
            const uploadMedia = preparedFiles[index];
            const path = `${publisherId}/${mediaType}/${crypto.randomUUID()}-${sanitizeFileName(uploadMedia.name)}`;
            setMessage(`Uploading ${mediaType === 'video' ? 'video' : `image ${index + 1} of ${preparedFiles.length}`}…`);
            await uploadStorageObject(db, bucket, path, uploadMedia, accessToken, percent => {
              setMessage(`Uploading ${mediaType === 'video' ? 'video' : `image ${index + 1} of ${preparedFiles.length}`}… ${percent}%`);
            });
            uploadedObjects.push({ bucket, path });
            mediaUrls.push(db.storage.from(bucket).getPublicUrl(path).data.publicUrl);
          }
          if (mediaType === 'video') {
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
        allow_download: mediaType === 'video' && formData.get('allow_download') === 'on',
        allow_comments: formData.get('allow_comments') === 'on',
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
      if (error) {
        if (uploadedObjects.length) {
          const cleanupResults = await Promise.all(uploadedObjects.map(object => db.storage.from(object.bucket).remove([object.path])));
          const cleanupError = cleanupResults.find(result => result.error)?.error;
          setMessage(cleanupError ? `${error.message} (media cleanup failed: ${cleanupError.message})` : error.message);
        } else {
          setMessage(error.message);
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
      if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'video/mp4', 'video/webm'].includes(adFile.type) || adFile.size > 30 * 1024 * 1024) {
        throw new Error('Ad media must be JPG, PNG, WebP, GIF, MP4 or WebM and 30 MB or smaller.');
      }
      if (!destinationUrl) throw new Error('Enter a valid HTTP or HTTPS destination URL.');
      if (!placements.length || Number.isNaN(startsAt.getTime()) || Number.isNaN(endsAt.getTime()) || endsAt <= startsAt) {
        throw new Error('Choose at least one placement and a valid campaign schedule.');
      }
      const uploadMedia = await optimizePhotoForUpload(adFile);
      const uploadPath = `${session.user.id}/ads/${crypto.randomUUID()}-${sanitizeFileName(uploadMedia.name)}`;
      const { error: uploadError } = await db.storage.from('trelqo-media').upload(uploadPath, uploadMedia, { contentType: uploadMedia.type, cacheControl: '31536000' });
      if (uploadError) throw uploadError;
      const { data: savedCampaign, error } = await db.from('ad_campaigns').insert({
        owner: session.user.id,
        title: field('title'),
        content: field('content'),
        budget: Number(field('budget')),
        daily_budget: field('daily_budget') ? Number(field('daily_budget')) : null,
        audience: field('audience'),
        media_url: db.storage.from('trelqo-media').getPublicUrl(uploadPath).data.publicUrl,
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
        await db.storage.from('trelqo-media').remove([uploadPath]);
        throw error;
      }
      setCampaigns(current => [savedCampaign as Campaign, ...current]);
      setMessage('Ad submitted for review. It will deliver only after an administrator approves it.');
      created = true;
    } else if (createKind) {
      const details: Record<string, string> = {};
      if (createKind === 'job') details.job_type = field('jobType');
      if (createKind === 'event' && field('eventDate')) details.event_date = field('eventDate');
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
      if (createKind === 'post') window.dispatchEvent(new Event('trelqo:verified-activity-updated'));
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

  async function toggleFollow(otherId: string) {
    if (!db || !session || otherId === session.user.id || followBusyIds.has(otherId)) return;
    const isCurrentlyFollowing = following.has(otherId);
    const isPending = pendingFollowTargets.has(otherId);
    followBusyRef.current.add(otherId);
    setFollowBusyIds(current => new Set(current).add(otherId));
    try {
      if (isCurrentlyFollowing) {
        const { error } = await db.from('follows').delete().eq('follower', session.user.id).eq('followed', otherId);
        if (error) { setMessage(error.message); return; }
        setFollowing(curr => { const n = new Set(curr); n.delete(otherId); return n; });
        setProfileStats(current => {
          const otherStats = current[otherId] ?? { followers: 0, following: 0, posts: 0, reels: 0 };
          const ownStats = current[session.user.id];
          return {
            ...current,
            [otherId]: { ...otherStats, followers: Math.max(0, otherStats.followers - 1) },
            ...(ownStats ? { [session.user.id]: { ...ownStats, following: Math.max(0, ownStats.following - 1) } } : {}),
          };
        });
      } else if (isPending) {
        const { error } = await db.from('follow_requests').delete().eq('requester', session.user.id).eq('target', otherId);
        if (error) { setMessage(error.message); return; }
        setPendingFollowTargets(curr => { const n = new Set(curr); n.delete(otherId); return n; });
        setMessage('Follow request cancelled.');
      } else {
        const { data: status, error } = await db.rpc('request_or_follow_user', { target_user: otherId });
        if (error) {
          setMessage(error.message);
          return;
        }
        if (status === 'requested') {
          setPendingFollowTargets(curr => new Set(curr).add(otherId));
          setMessage('Follow request sent.');
        } else {
          setFollowing(curr => new Set(curr).add(otherId));
          setProfileStats(current => {
            const otherStats = current[otherId] ?? { followers: 0, following: 0, posts: 0, reels: 0 };
            const ownStats = current[session.user.id];
            return {
              ...current,
              [otherId]: { ...otherStats, followers: otherStats.followers + 1 },
              ...(ownStats ? { [session.user.id]: { ...ownStats, following: ownStats.following + 1 } } : {}),
            };
          });
        }
      }
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'The follow update could not be completed.');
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
        ? await db.from('profiles').select('id,verification_badge').in('id', fallbackRows.map(person => person.id))
        : { data: [] };
      const badgeById = new Map(((fallbackBadges.data ?? []) as { id: string; verification_badge?: Profile['verification_badge'] }[]).map(row => [row.id, row.verification_badge]));
      setConnectionProfiles(fallbackRows.map(person => ({ ...person, verification_badge: badgeById.get(person.id) ?? null })));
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
      ? await db.from('profiles').select('id,verification_badge').in('id', people.map(person => person.id))
      : { data: [] };
    const badgeById = new Map(((badgeResult.data ?? []) as { id: string; verification_badge?: Profile['verification_badge'] }[]).map(row => [row.id, row.verification_badge]));
    setConnectionProfiles(people.map(person => ({ ...person, verification_badge: badgeById.get(person.id) ?? null })));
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
      ? await db.from('profiles').select('id,verification_badge').in('id', people.map(person => person.id))
      : { data: [] };
    const badgeById = new Map(((badgeResult.data ?? []) as { id: string; verification_badge?: Profile['verification_badge'] }[]).map(row => [row.id, row.verification_badge]));
    setConnectionProfiles(current => mergePageById(current, people.map(person => ({ ...person, verification_badge: badgeById.get(person.id) ?? null }))));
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
        await navigator.share({ title: 'TRELQO Reel', text: post.content, url: shareUrl.toString() });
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
    if (!navigator.clipboard) { setMessage('Clipboard access is unavailable. Use Share outside TRELQO.'); return; }
    void navigator.clipboard.writeText(shareUrl.toString())
      .then(() => setMessage('Reel link copied. Send it to friends or paste it into another app.'))
      .catch(() => setMessage('Could not copy the reel link. Use Share outside TRELQO to open your phone share menu.'));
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
    const text = `${post.owner_name} shared a reel on TRELQO CONNECT${post.content ? `: ${post.content}` : ''} ${shareUrl.toString()}`;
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
      if (navigator.share) await navigator.share({ title: `${profileShareTarget.name} on TRELQO`, url: shareUrl });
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
    const text = `${profileShareTarget.name} on TRELQO ${profileShareUrl(profileShareTarget.id)}`;
    window.open(`https://wa.me/?text=${encodeURIComponent(text)}`, '_blank', 'noopener,noreferrer');
    setProfileShareTarget(null);
  }

  async function inviteFriends() {
    const inviteUrl = `${window.location.origin}/`;
    try {
      if (navigator.share) await navigator.share({ title: 'Join TRELQO CONNECT', text: 'Connect, share reels and chat with me on TRELQO CONNECT.', url: inviteUrl });
      else if (navigator.clipboard) {
        await navigator.clipboard.writeText(inviteUrl);
        setMessage('TRELQO invite link copied. Share it with your friends.');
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

  async function deletePost(post: Post) {
    if (!db || !session || post.owner !== session.user.id) return;
    if (!window.confirm('Delete this post? This action cannot be undone.')) return;
    const { error } = await db.from('posts').delete().eq('id', post.id).eq('owner', session.user.id);
    if (error) {
      setMessage(error.message);
      return;
    }
    const mediaUrls = [...new Set([post.media_url, ...(post.media_urls ?? []), post.thumbnail_url].filter((value): value is string => Boolean(value)))];
    const cleanup = await Promise.all(mediaUrls.flatMap(mediaUrl => {
      const bucket = storageBucketFromUrl(mediaUrl);
      const path = bucket ? storagePathFromPublicUrl(mediaUrl, bucket) : null;
      return bucket && path ? [db.storage.from(bucket).remove([path])] : [];
    }));
    const cleanupError = cleanup.find(result => result.error)?.error;
    if (cleanupError) setMessage(`Post deleted, but media cleanup failed: ${cleanupError.message}`);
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
    if (!mediaUrls.length) setMessage('Post deleted.');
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
    if (!db || !session || !activeConversation) return;
    const content = messageDraft.trim();
    if (!content) return;
    if (!await persistMessage({ content, replyTo: replyToMessage?.id })) return;
    setMessageDraft('');
    setReplyToMessage(null);
    sendTyping(false);
  }

  async function sendAttachment(file: File) {
    if (!db || !session || !activeConversation || attachmentUploading) return;
    if (file.size > MAX_DM_ATTACHMENT_BYTES) {
      setMessage('Direct-message attachments must be 25 MB or smaller.');
      return;
    }
    const messageType: Message['message_type'] = (ALLOWED_IMAGE_TYPES as readonly string[]).includes(file.type) ? 'image'
      : file.type === 'video/mp4' || file.type === 'video/webm' ? 'video'
        : 'text';
    if (messageType === 'text') {
      setMessage('Choose a supported image, MP4 or WebM video.');
      return;
    }
    setAttachmentUploading(true);
    const extension = safeFileExtension(file.name, file.type);
    const path = `${activeConversation}/${session.user.id}/${crypto.randomUUID()}.${extension}`;
    const { error: uploadError } = await db.storage.from('trelqo-dm').upload(path, file, {
      contentType: file.type,
      cacheControl: '3600',
      upsert: false,
    });
    if (uploadError) {
      setMessage(uploadError.message);
      setAttachmentUploading(false);
      return;
    }
    const row = await persistMessage({
      content: messageDraft.trim() || (messageType === 'image' ? 'Photo' : 'Video'),
      messageType,
      attachmentPath: path,
      attachmentMime: file.type,
      replyTo: replyToMessage?.id,
    });
    if (row) {
      setMessageDraft('');
      setReplyToMessage(null);
    }
    setAttachmentUploading(false);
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
    const { error } = await db.storage.from('trelqo-dm').upload(path, file, { contentType: mimeType, upsert: false });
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

  async function forwardMessage(message: Message, conversationId: string) {
    const isSharedPost = (message.message_type === 'post' || message.message_type === 'reel') && Boolean(message.shared_post_id);
    const original = message.content.trim() || `Shared ${message.message_type}`;
    const forwarded = await persistMessage({
      conversationId,
      content: isSharedPost ? original : `Forwarded: ${original}`,
      messageType: isSharedPost ? message.message_type : 'text',
      sharedPostId: isSharedPost ? message.shared_post_id : null,
      forwardedFrom: message.id,
    });
    if (forwarded) {
      setForwardMessageId('');
      setMessage(message.attachment_path ? 'Message text forwarded (media attachments cannot be re-copied across chats).' : 'Message forwarded.');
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
      const conversationIds: string[] = [];
      for (const recipientId of recipientIds) {
        const existing = conversations.find(item => !item.is_group && item.other_id === recipientId && item.status !== 'declined');
        if (existing) {
          conversationIds.push(existing.id);
          continue;
        }
        const { data, error } = await db.rpc('start_conversation', {
          other_user: recipientId,
          about_listing: null,
        });
        if (error) throw error;
        if (typeof data !== 'string' || !data) throw new Error('A conversation could not be opened for one of the selected accounts.');
        conversationIds.push(data);
      }

      const uniqueConversationIds = [...new Set(conversationIds)];
      const { data, error } = await db.from('messages').insert(uniqueConversationIds.map(conversationId => ({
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
      }))).select('*');
      if (error) throw error;
      const sentMessages = (data ?? []) as Message[];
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
    if (!db || !session) return;
    const { error } = await db.from('profiles').update({ message_privacy: messagePrivacy }).eq('id', session.user.id);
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
      setMessage(`Account privacy could not be updated: ${error instanceof Error ? error.message : String(error)}`);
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
    setAppLanguage(nextLanguage);
    if (!db || !session) return;
    const { error } = await db.from('profiles').update({ app_language: nextLanguage }).eq('id', session.user.id);
    if (error) setMessage(`Language preference could not be saved: ${error.message}`);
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
    const { data, error } = await db.from('posts').select('id,owner,media_type').eq('id', message.shared_post_id).maybeSingle();
    if (error) {
      setMessage(error.message);
      return;
    }
    if (!data) {
      setMessage('The shared post is no longer available.');
      return;
    }
    if (data.media_type === 'video') openReel(data.id);
    else openProfile(data.owner);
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

  function handleMessageFile(event: ChangeEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0];
    event.currentTarget.value = '';
    if (file) void sendAttachment(file);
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
    const rawLinks = String(form.get('links') ?? '').split(/\r?\n/).map(value => value.trim()).filter(Boolean);
    const links = rawLinks.map(normalizeLink);
    const socialValues = {
      website: String(form.get('website') ?? '').trim(),
      instagram_url: String(form.get('instagram_url') ?? '').trim(),
      linkedin_url: String(form.get('linkedin_url') ?? '').trim(),
      youtube_url: String(form.get('youtube_url') ?? '').trim(),
    };
    const username = String(form.get('username') ?? '').trim().toLowerCase();
    if (!/^[a-z0-9_]{3,30}$/.test(username)) {
      setMessage('Username must be 3–30 characters using lowercase letters, numbers or underscores.');
      setProfileSaving(false);
      return;
    }
    const socials = Object.fromEntries(
      Object.entries(socialValues).map(([key, value]) => [key, normalizeLink(value)]),
    ) as Record<keyof typeof socialValues, string | null>;
    const invalidSocial = Object.entries(socialValues).some(([key, value]) =>
      Boolean(value && !socials[key as keyof typeof socials]));
    if (links.some(link => link === null) || invalidSocial) {
      setMessage('Enter valid links starting with a website address, such as https://example.com.');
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
      const optimizedFile = await optimizePhotoForUpload(file);
      const bucket: MediaBucket = fieldName === 'avatar' ? 'avatars' : 'trelqo-media';
      const path = `${session.user.id}/profile/${fieldName}-${crypto.randomUUID()}-${sanitizeFileName(optimizedFile.name)}`;
      try {
        await uploadStorageObject(db, bucket, path, optimizedFile, session.access_token);
      } catch (error) {
        return { url: existingUrl, error: error instanceof Error ? error.message : 'Profile photo upload failed.', replaced: false };
      }
      uploadedPaths.push({ bucket, path });
      return { url: db.storage.from(bucket).getPublicUrl(path).data.publicUrl, error: '', replaced: true };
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
      website: socials.website || '',
      instagram_url: socials.instagram_url || '',
      linkedin_url: socials.linkedin_url || '',
      youtube_url: socials.youtube_url || '',
      links: links.filter((link): link is string => Boolean(link)),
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
    if (path === '/') nextUrl.searchParams.delete('view');
    else nextUrl.searchParams.set('view', path);
    nextUrl.searchParams.delete('user');
    nextUrl.searchParams.delete('reel');
    nextUrl.searchParams.delete('reelTime');
    nextUrl.searchParams.delete('post');
    window.history.pushState({}, '', nextUrl);
    setCurrentPath(path);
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

  if (passwordRecovery && session) {

  return (
      <main className="setup-page">
        <div className="auth-card">
          <Brand />
          <div><p className="eyebrow">ACCOUNT SECURITY</p><h1>Set a new password</h1><p className="muted">Choose a password with at least 8 characters.</p></div>
          <form className="stack" onSubmit={updateRecoveredPassword}>
            <label className="field-label">New password<input type="password" value={password} onChange={event => setPassword(event.target.value)} required minLength={8} autoComplete="new-password" /></label>
            <button className="button button-full" disabled={busy}>{busy ? 'Updating…' : 'Update password'}</button>
          </form>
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
          <form className="stack" onSubmit={submitAuth}>
            {signingUp && <label className="field-label">Name<input value={name} onChange={event => setName(event.target.value)} required maxLength={60} autoComplete="name" /></label>}
            <label className="field-label">Email<input type="email" value={email} onChange={event => setEmail(event.target.value)} required autoComplete="email" /></label>
            <label className="field-label">Password<input type="password" value={password} onChange={event => setPassword(event.target.value)} required minLength={8} autoComplete={signingUp ? 'new-password' : 'current-password'} /></label>
            <button className="button button-full" disabled={busy}>{busy ? 'Please wait…' : signingUp ? 'Create account' : 'Log in'}</button>
          </form>
          {!signingUp && <button className="text-button self-start" onClick={() => void requestPasswordReset()} disabled={busy}>Forgot password?</button>}
          <button className="button button-outline button-full" onClick={() => void signInWithGoogle()} disabled={busy}>Continue with Google</button>
          {unconfirmedEmail && <button className="text-button" onClick={() => void resendConfirmation()} disabled={busy}>{busy ? 'Sending…' : 'Resend confirmation email'}</button>}
          <p role="status" className="status-message">{message}</p>
          <p className="muted small">{signingUp ? 'Already have an account?' : 'New to TRELQO?'} <button className="link-button" onClick={() => { setSigningUp(!signingUp); setMessage(''); setUnconfirmedEmail(''); }}>{signingUp ? 'Log in' : 'Create an account'}</button></p>
          <p className="muted tiny">Email confirmation is required. Open the link sent to your inbox before logging in.</p>
        </div>
      </main>
    );
  }

  const filteredPosts = searchedPosts;
  const visibleFeedPosts = currentPath === '/' || currentPath === '/explore'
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
  const events = filteredListings.filter(item => item.kind === 'event');
  const businesses = filteredListings.filter(item => item.kind === 'business' && item.owner === session.user.id);
  const selectedConversation = conversations.find(item => item.id === activeConversation);
  const conversationQuery = normalizeSearchText(conversationSearch);
  const conversationSearchWords = conversationQuery.split(/\s+/).filter(Boolean);
  const visibleConversations = conversations.filter(conversation => {
    const matchesTab = inboxTab === 'requests'
      ? conversation.status === 'pending'
      : inboxTab === 'groups'
        ? conversation.status === 'accepted' && conversation.is_group
        : inboxTab === 'messages'
          ? conversation.status === 'accepted' && !conversation.is_group
          : false;
    const searchableConversation = normalizeSearchText(
      `${conversation.other_name} ${conversation.other_username} ${conversation.title} ${conversation.last_message}`,
    );
    const matchesSearch = conversationSearchWords.every(word => searchableConversation.includes(word))
      || conversationMessageMatchIds.has(conversation.id);
    return matchesTab && matchesSearch;
  });
  const unreadConversationCount = conversations.reduce((total, conversation) => total + conversation.unread_count, 0);
  const messageRequestCount = conversations.filter(conversation => conversation.status === 'pending').length;
  const visibleMessages = messageSearch.trim().length >= 2 ? messageSearchResults : messages;
  const otherConversationMembers = conversationMembers.filter(member => member.user_id !== session.user.id && member.status === 'accepted');
  const viewedProfileId = profileTargetId || session.user.id;
  const viewedProfile = profilesById[viewedProfileId] ?? (profile?.id === viewedProfileId ? profile : null);
  const viewingOwnProfile = viewedProfileId === session.user.id;
  const viewedListings = listings.filter(listing => listing.owner === viewedProfileId);
  const viewedStats = profileStats[viewedProfileId] ?? { followers: 0, following: 0, posts: 0, reels: 0 };
  const profileGridPosts = profileItems;
  const selectedProfilePost = [...posts, ...profileItems].find(post => post.id === profilePostId);
  const viewedProfileLinks: [string, string][] = viewedProfile ? [
    ['Website', viewedProfile.website],
    ['Instagram', viewedProfile.instagram_url],
    ['LinkedIn', viewedProfile.linkedin_url],
    ['YouTube', viewedProfile.youtube_url],
    ...viewedProfile.links.map((link, index) => [`Link ${index + 1}`, link] as [string, string]),
  ].flatMap(([label, value]) => {
    const normalized = normalizeLink(value);
    return normalized ? [[label, normalized] as [string, string]] : [];
  }) : [];
  const storyOwnerIds = [...new Set(stories.map(story => story.owner))];
  const activeStory = stories[storyViewerIndex];

  const unreadNotificationCount = notifications.filter(n => !n.is_read).length + followRequests.length;
  const visibleNav = navigation.filter(item => item.path !== '/admin' || isAdmin);

  return (
    <div className={`app-shell ${currentPath === '/profile' ? 'profile-view-mode' : ''} ${currentPath === '/' ? 'home-view-mode' : ''} ${sidebarCollapsed ? 'sidebar-collapsed' : ''}`}>
      <header className={searchOpen ? 'topbar search-expanded' : 'topbar'} ref={topbarRef}>
        <button className="mobile-menu icon-button" aria-label={sidebarOpen ? 'Close menu' : 'Open menu'} aria-expanded={sidebarOpen} onClick={() => setSidebarOpen(open => !open)}><Icon name={sidebarOpen ? 'close' : 'menu'} /></button>
        <button className="brand-button" onClick={() => navigate('/')}><Brand /></button>
        <div className="global-search-wrap" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setSearchOpen(false); }}>
          <button type="button" className="mobile-search-trigger" aria-label="Open search" onClick={() => { setSearchOpen(true); window.setTimeout(() => searchInputRef.current?.focus(), 0); }}><Icon name="search"/></button>
          <div className="global-search-entry">
            <label className="search-box"><span aria-hidden="true"><Icon name="search" /></span><input ref={searchInputRef} value={search} onFocus={() => setSearchOpen(true)} onKeyDown={event => { if (event.key === 'Escape') setSearchOpen(false); }} onChange={event => setSearch(event.target.value)} placeholder="Search people, products, services…" aria-label="Search TRELQO people, products and services" /></label>
            {searchOpen && <button type="button" className="search-close" aria-label="Close search" onMouseDown={event => event.preventDefault()} onClick={() => { setSearchOpen(false); setSearch(''); }}><Icon name="close" /></button>}
          </div>
          {searchOpen && <div className="global-search-panel card" role="listbox" aria-label="TRELQO search results">
            {search.trim().length < 2 ? <><p className="global-search-hint">Search by a person’s name or @username, or find location-matched products and services.</p><button className="global-search-person search-location-link" onClick={() => { setCatalogSearch(''); setSearchOpen(false); navigate('/marketplace'); }}>Browse products and set your location</button></> : <>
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
          <button className="button create-button" onClick={() => { setAccountMenuOpen(false); setMenuOpen(open => !open); }}><Icon name="plus" /> <span>Create</span></button>
          <button className="icon-button theme-button" aria-label="Toggle color theme" onClick={() => setDarkMode(!darkMode)}><Icon name={darkMode ? 'sun' : 'moon'} /></button>
          <button className="profile-trigger" aria-label="Open account menu" aria-expanded={accountMenuOpen} onClick={() => { setMenuOpen(false); setAccountMenuOpen(open => !open); }}><Avatar name={profile?.name ?? 'Member'} src={profile?.avatar_url} /></button>
        </div>
        {menuOpen && <div className="create-menu card">{createOptions.map(option => <button key={option.kind} onClick={() => { setMenuOpen(false); if (option.kind === 'job') navigate('/jobs'); else setCreateKind(option.kind); }}>{option.label}</button>)}</div>}
        {accountMenuOpen && <div className="account-menu card">
          <div className="account-menu-current"><Avatar name={profile?.name ?? 'Member'} src={profile?.avatar_url} /><span><strong>{profile?.name ?? 'Your account'}</strong><small>@{profile?.username || 'member'} · Active</small></span></div>
          <button onClick={() => openAccountManager('login')}>Switch accounts{deviceAccounts.length ? ` (${deviceAccounts.length})` : ''}</button>
          <button onClick={() => openAccountManager('login')}>Add existing account</button>
          <button onClick={() => openAccountManager('create')}>Create new account</button>
          <button onClick={() => { setAccountMenuOpen(false); navigate('/settings'); }}>Settings</button>
          <button className="account-menu-danger" onClick={() => void signOut()}>Log out of this account</button>
          <button className="account-menu-danger" onClick={() => void removeDeviceAccount(session.user.id, true)}>Log out of all accounts</button>
        </div>}
      </header>

      <div className="workspace">
        <aside className={`sidebar ${sidebarOpen ? 'sidebar-open' : ''}`}>
          <div className="sidebar-head">
            <button type="button" className="sidebar-brand" onClick={() => navigate('/')} aria-label="TRELQO home"><Brand /></button>
            <button type="button" className="sidebar-collapse-toggle" aria-label={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} title={sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'} onClick={() => setSidebarCollapsed(value => !value)}><Icon name={sidebarCollapsed ? 'arrow-right' : 'arrow-left'} /></button>
          </div>
          <nav className="sidebar-nav" aria-label="Main navigation">
            {sidebarGroups.map(group => {
              const groupItems = group.items.filter(item => item.path !== '/admin' || isAdmin);
              return groupItems.length ? <div className="sidebar-nav-group" key={group.title}>
                <p className="sidebar-group-label">{group.title}</p>
                {groupItems.map(item => {
                  const active = item.path ? currentPath === item.path && item.label !== 'Content preferences' : item.action === 'search' && searchOpen;
                  const click = () => {
                    if (item.path) { setSidebarOpen(false); navigate(item.path); }
                    else if (item.action === 'search') openSidebarSearch();
                    else if (item.action === 'create') { if (sidebarCollapsed) setSidebarCollapsed(false); setSidebarCreateOpen(open => !open); setMenuOpen(false); }
                    else if (item.action === 'upload-post') openSidebarCreate('post');
                    else if (item.action === 'upload-reel') openSidebarCreate('post');
                    else if (item.action === 'story') openSidebarCreate('story');
                  };
                  return <button key={`${item.label}:${item.path ?? item.action}`} type="button" title={sidebarCollapsed ? item.label : undefined} aria-label={item.label} className={`nav-link ${active ? 'nav-active' : ''} ${item.action === 'create' ? 'nav-link-create' : ''} ${['/reels', '/communities'].includes(item.path ?? '') ? 'mobile-sidebar-hidden' : ''}`} onClick={click}>
                    <span className="nav-icon"><Icon name={item.icon} /></span><span className="nav-label">{item.label}</span>
                    {item.path === '/messages' && unreadConversationCount > 0 && <span className="unread-badge">{unreadConversationCount}</span>}
                    {item.path === '/notifications' && unreadNotificationCount > 0 && <span className="unread-badge">{unreadNotificationCount}</span>}
                  </button>;
                })}
                {group.title === 'MAIN' && sidebarCreateOpen && <div className="sidebar-create-menu" aria-label="Create menu">
                  <button type="button" onClick={() => openSidebarCreate('post')}><Icon name="plus" /><span>Create post</span></button>
                  <button type="button" onClick={() => openSidebarCreate('post')}><Icon name="clapperboard" /><span>Upload reel / video</span></button>
                  <button type="button" onClick={() => openSidebarCreate('story')}><Icon name="camera" /><span>Create story</span></button>
                  <button type="button" onClick={() => openSidebarCreate('post')}><Icon name="message" /><span>Text post</span></button>
                  {createOptions.filter(option => !['post', 'story'].includes(option.kind)).map(option => <button type="button" key={option.kind} onClick={() => openSidebarCreate(option.kind)}><Icon name={option.kind === 'job' ? 'briefcase' : option.kind === 'service' ? 'life-buoy' : option.kind === 'product' ? 'shopping-bag' : 'plus'} /><span>{option.label}</span></button>)}
                </div>}
              </div> : null;
            })}
          </nav>
          <div className="sidebar-footer">
            <button className="sidebar-profile" title={sidebarCollapsed ? profile?.name ?? 'My profile' : undefined} aria-label="Open your profile" onClick={() => { setSidebarOpen(false); navigate('/profile'); }}>
              <Avatar name={profile?.name ?? 'Member'} src={profile?.avatar_url} />
              <span className="grow"><strong>{profile?.name ?? 'Your profile'}</strong><span className="muted small">{profile?.headline || 'Edit your profile'}</span></span>
            </button>
            <button type="button" className="sidebar-logout" title={sidebarCollapsed ? 'Log out' : undefined} onClick={() => void signOut()}><Icon name="close" /><span>Log out</span></button>
          </div>
        </aside>
        {sidebarOpen && <button type="button" className="sidebar-scrim" aria-label="Close navigation menu" onClick={() => setSidebarOpen(false)} />}

        <main className="main-content">
          <div className="page-heading">
            <div><p className="eyebrow">TRELQO TECH</p><h1>{currentSection}</h1></div>
            {!['/settings', '/messages', '/marketplace', '/services', '/jobs', '/notifications', '/admin'].includes(currentPath) && <button className="button" onClick={() => setCreateKind(defaultCreateKind)}>＋ Create</button>}
          </div>
          {message && !createKind && <p role="status" className="status-message">{message}</p>}
          {loading && <p className="muted loading-message">Syncing your workspace…</p>}

          {currentPath === '/leaderboard' ? (
            <GlobalLeaderboard db={db} currentUserId={session.user.id} following={following} onProfile={openProfile} onFollow={id => void toggleFollow(id)} />
          ) : currentPath === '/support' ? (
            <SupportCenter db={db} userId={session.user.id} isAdmin={isAdmin} />
          ) : currentPath === '/reels' ? (
            <ReelsViewer
              posts={reelPosts}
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
              onClose={() => navigate('/')}
              onLike={toggleLike}
              onSave={postId => void toggleSaved('post', postId)}
              onFollow={userId => void toggleFollow(userId)}
              onRepost={postId => void toggleRepost(postId)}
              onShare={post => void shareReel(post)}
              onComment={addComment}
              onProfile={openProfileFromReel}
              onView={recordReelView}
              onError={reportReelError}
              onReport={post => void reportEntity('reel', post.id, post.owner)}
              onCopyLink={copyReelLink}
              onMessage={setMessage}
              onShareToStory={post => { setStoryReelPost(post); setCreateKind('story'); setMessage(''); }}
              onBlock={userId => void blockUser(userId)}
              isAdmin={isAdmin}
              startTime={reelResumeTime}
            />
          ) : currentPath === '/profile' ? (
            <section className={`profile-page stack ${profileFromReels ? 'profile-from-reels' : ''}`} onTouchStart={handleProfileSwipeStart} onTouchEnd={handleProfileSwipeEnd} onMouseDown={event => handleProfileMouseSwipe(event, 'start')} onMouseUp={event => handleProfileMouseSwipe(event, 'end')}>
              {profileFromReels && <button type="button" className="return-to-reel-button" onClick={returnToReelFromProfile} aria-label="Back to the reel">← Back to reel</button>}
              {viewedProfile ? (
                <>
                  <article className="card public-profile">
                    <div className={`profile-cover ${viewedProfile.cover_url ? 'has-cover' : ''}`}>
                      {viewedProfile.cover_url && <SignedImage src={viewedProfile.cover_url} alt="" />}
                    </div>
                    <div className="public-profile-body">
                      <div className="row profile-heading-row">
                        <Avatar name={viewedProfile.name} src={viewedProfile.avatar_url} size="large" />
                        <div className="grow">
                          <h2 className="profile-verified-name">{viewedProfile.name} <VerifiedMark badge={viewedProfile.verification_badge} /></h2>
                          <p className="muted small">@{viewedProfile.username}</p>
                          {viewingOwnProfile && viewedProfile.is_private && <span className="account-privacy-pill">Private account</span>}
                          <p className="muted tiny profile-view-count">◉ {profileViewCounts[viewedProfileId] ?? 0} profile visits</p>
                          {viewedProfile.headline && <p className="muted">{viewedProfile.headline}</p>}
                          <div className="profile-counts">
                            <span><strong>{viewedStats.posts}</strong><small>posts</small></span>
                            <button onClick={() => void showConnections('followers', viewedProfile.id)}><strong>{viewedStats.followers}</strong><small>followers</small></button>
                            <button onClick={() => void showConnections('following', viewedProfile.id)}><strong>{viewedStats.following}</strong><small>following</small></button>
                          </div>
                        </div>
                        {viewingOwnProfile
                          ? <div className="row profile-actions">
                            <button type="button" aria-label="Switch account" title="Switch account" className="icon-button profile-settings-button profile-switch-button" onClick={() => openAccountManager('login')}><Icon name="users" /></button>
                            <button aria-label="Account settings" title="Settings" className="icon-button profile-settings-button" onClick={() => navigate('/settings')}><Icon name="settings" /></button>
                          </div>
                          : <div className="row profile-public-actions">
                            <button className="button profile-primary-action" disabled={followBusyIds.has(viewedProfile.id)} onClick={() => void toggleFollow(viewedProfile.id)}>
                              {followBusyIds.has(viewedProfile.id) ? 'Saving…' : following.has(viewedProfile.id) ? 'Following' : pendingFollowTargets.has(viewedProfile.id) ? 'Requested' : 'Follow'}
                            </button>
                            <button className="button button-outline profile-secondary-action" onClick={() => void shareProfile(viewedProfile.id, viewedProfile.name)}>Share</button>
                            <button className="button button-outline profile-secondary-action" disabled={messageBusy} onClick={() => void startConversation(viewedProfile.id)}>{messageBusy ? 'Opening…' : 'Message'}</button>
                            <button className="text-button danger" onClick={() => void reportEntity('user', viewedProfile.id, viewedProfile.id)}>Report</button>
                            <button className="text-button danger" onClick={() => void blockUser(viewedProfile.id)}>Block</button>
                          </div>}
                      </div>
                      {viewedProfile.location && <p className="muted small profile-location">{viewedProfile.location}</p>}
                      {viewedProfile.bio && <p className="profile-bio">{viewedProfile.bio}</p>}
                      {viewedProfile.skills && <div className="profile-skills">{viewedProfile.skills.split(',').map(skill => <span className="tag" key={skill}>{skill.trim()}</span>)}</div>}
                      {!!viewedProfileLinks.length && <div className="profile-links">{viewedProfileLinks.map(([label, link]) => (
                        <a key={`${label}-${link}`} href={safeLink(link) ?? undefined} target="_blank" rel="noopener noreferrer">{label} ↗</a>
                      ))}</div>}
                      {viewingOwnProfile && <div className="profile-cta-row"><button type="button" className="button profile-primary-action" onClick={() => navigate('/settings')}>Edit profile</button><button type="button" className="button button-outline profile-secondary-action" onClick={() => void shareProfile(viewedProfile.id, viewedProfile.name)}>Share profile</button></div>}
                      {viewingOwnProfile && <div className="profile-quick-links"><button type="button" className="button button-outline" onClick={() => navigate('/leaderboard')}><Icon name="trophy"/>Leaderboard</button><button type="button" className="button button-outline profile-notification-link" onClick={() => navigate('/notifications')}><Icon name="bell"/>Notifications{unreadNotificationCount > 0 && <span className="profile-notification-count">{unreadNotificationCount}</span>}</button></div>}
                    </div>
                  </article>
                  <div className="profile-section-heading profile-tabs-heading">
                    <div className="profile-tabs" role="tablist" aria-label="Profile content">
                      {([
                        ['posts', 'Posts'],
                        ['reels', 'Reels'],
                        ['reposted', 'Reposted'],
                        ...(viewingOwnProfile ? [['saved', 'Saved']] : []),
                      ] as [ProfileTab, string][]).map(([tab, label]) => (
                        <button key={tab} role="tab" aria-selected={profileTab === tab} className={profileTab === tab ? 'profile-tab-active' : ''} onClick={() => setProfileTab(tab)}>{label}</button>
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
              ) : loading ? <EmptyState title="Loading profile…" text="Syncing profile details from TRELQO." />
                : <EmptyState title="Profile unavailable" text="This profile could not be found. If this is your account, run the latest platform.sql migration and sign in again." />}
            </section>
          ) : currentPath === '/settings' ? (
            <section className="card settings-card">
              <header className="settings-hub-header"><button type="button" className="settings-mobile-back" onClick={() => window.history.length > 1 ? window.history.back() : navigate('/')}>‹ Back</button><p className="eyebrow">TRELQO ACCOUNT CENTER</p><h1>Settings and privacy</h1><p className="muted small">Manage your profile, privacy, account access and app preferences.</p></header>
              <div className="settings-layout">
                <aside className="settings-sidebar" aria-label="Settings navigation">
                  <label className="settings-search"><Icon name="search"/><input type="search" value={settingsSearch} onChange={event => setSettingsSearch(event.target.value)} placeholder="Search settings" aria-label="Search settings categories"/><button type="button" aria-label="Clear settings search" hidden={!settingsSearch} onClick={() => setSettingsSearch('')}>×</button></label>
                  <nav className="settings-hub-nav" aria-label="Settings sections">
                    {settingsCategories.filter(category => !settingsSearch.trim() || `${category.label} ${category.detail} ${category.searchTerms ?? ''}`.toLowerCase().includes(settingsSearch.trim().toLowerCase())).map(category => {
                      const sectionId = category.target.startsWith('#') ? category.target.slice(1) : '';
                      return <a key={category.label} href={category.target} className={sectionId && settingsActiveCategory === sectionId ? 'settings-nav-active' : ''} onClick={event => {
                        if (sectionId) {
                          event.preventDefault();
                          setSettingsActiveCategory(sectionId);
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
              <div id="settings-rewards" className="settings-anchor" hidden={settingsActiveCategory !== 'settings-rewards'}><RewardsPanel db={db} userId={session.user.id} /></div>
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
                  <div><h2>Accounts on this device</h2><p className="muted small">Sessions are managed by Supabase Auth. Passwords are never saved by TRELQO.</p></div>
                  <button type="button" className="button button-outline button-small" onClick={() => openAccountManager('login')}>Switch / add</button>
                </div>
                <p className="muted small">Signed in as <strong>{session.user.email ?? 'Email not provided'}</strong></p>
                {session.user.email && <button type="button" className="text-button self-start" disabled={busy} onClick={async () => { setBusy(true); const { error } = await db.auth.resetPasswordForEmail(session.user.email!, { redirectTo: window.location.origin }); setMessage(error ? `Password reset could not be sent: ${error.message}` : 'Password reset link sent. Check your email inbox and spam folder.'); setBusy(false); }}>{busy ? 'Sending password reset…' : 'Change password'}</button>}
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
              <form id="settings-profile" className="stack settings-anchor" hidden={settingsActiveCategory !== 'settings-profile'} key={profile?.id ?? 'profile-loading'} onSubmit={saveProfile}>
                <div className="profile-image-grid">
                  <label className="field-label">Profile photo<input name="avatar" type="file" accept="image/jpeg,image/png,image/webp" />{profile?.avatar_url && <SignedImage className="profile-photo-preview" src={profile.avatar_url} alt="Current profile photo" />}</label>
                  <label className="field-label">Cover photo<input name="cover" type="file" accept="image/jpeg,image/png,image/webp,image/gif" />{profile?.cover_url && <SignedImage className="cover-photo-preview" src={profile.cover_url} alt="Current cover photo" />}</label>
                </div>
                <label className="field-label">Username<input name="username" defaultValue={profile?.username ?? ''} required minLength={3} maxLength={30} pattern="[a-zA-Z0-9_]+" autoCapitalize="none" /></label>
                <label className="field-label">Name<input name="name" defaultValue={profile?.name ?? ''} required maxLength={60} /></label>
                <label className="field-label">Headline<input name="headline" defaultValue={profile?.headline ?? ''} maxLength={120} placeholder="Founder, designer, developer…" /></label>
                <label className="field-label">Location<input name="location" defaultValue={profile?.location ?? ''} maxLength={100} placeholder="City, country or remote" /></label>
                <label className="field-label">City (for local discovery)<input name="city" defaultValue={profile?.city ?? userCity} maxLength={80} placeholder="Lahore, Karachi, Islamabad…" /></label>
                <label className="field-label">Bio<textarea name="bio" defaultValue={profile?.bio ?? ''} rows={4} maxLength={1000} /></label>
                <label className="field-label">Skills<input name="skills" defaultValue={profile?.skills ?? ''} maxLength={300} placeholder="Design, sales, strategy…" /></label>
                <div className="profile-edit-links">
                  <label className="field-label">Website<input name="website" type="text" inputMode="url" defaultValue={profile?.website ?? ''} placeholder="https://your-site.com" /></label>
                  <label className="field-label">Instagram profile<input name="instagram_url" type="text" inputMode="url" defaultValue={profile?.instagram_url ?? ''} placeholder="https://instagram.com/username" /></label>
                  <label className="field-label">LinkedIn profile<input name="linkedin_url" type="text" inputMode="url" defaultValue={profile?.linkedin_url ?? ''} placeholder="https://linkedin.com/in/username" /></label>
                  <label className="field-label">YouTube channel<input name="youtube_url" type="text" inputMode="url" defaultValue={profile?.youtube_url ?? ''} placeholder="https://youtube.com/@channel" /></label>
                </div>
                <label className="field-label">Other links, one URL per line<textarea name="links" defaultValue={profile?.links.join('\n') ?? ''} rows={3} placeholder={'https://portfolio.example\nhttps://shop.example'} /></label>
                <button className="button self-start" disabled={profileSaving}>{profileSaving ? 'Saving profile…' : 'Save changes'}</button>
              </form>
              <div id="settings-language" className="message-privacy-setting settings-anchor" hidden={settingsActiveCategory !== 'settings-language'}>
                <div><h3>Language & region</h3><p className="muted small">Save your preferred interface language and apply right-to-left layout for Arabic, Persian, Hebrew and Urdu.</p></div>
                <label className="field-label">Interface language
                  <select value={appLanguage} onChange={event => void saveAppLanguage(event.target.value)}>
                    <option value="en">English</option><option value="ur">اردو (Urdu)</option><option value="ar">العربية (Arabic)</option><option value="fa">فارسی (Persian)</option><option value="he">עברית (Hebrew)</option><option value="fr">Français</option><option value="es">Español</option><option value="ja">日本語</option><option value="zh">简体中文</option>
                  </select>
                </label>
                <button type="button" className="text-button" onClick={() => void navigate('/support')}>Help & Support · Report a problem</button>
              </div>
              <div id="settings-appearance" className="message-privacy-setting settings-anchor" hidden={settingsActiveCategory !== 'settings-appearance'}>
                <div><h3>Appearance & accessibility</h3><p className="muted small">Theme stays on this device. Text size and reduced motion are saved to your account.</p></div>
                <button type="button" className="button button-outline button-small self-start" onClick={() => setDarkMode(current => !current)}>
                  {darkMode ? 'Switch to light mode' : 'Switch to dark mode'}
                </button>
                <label className="field-label">Text size
                  <select value={String(profile?.font_scale ?? 1)} disabled={busy} onChange={event => void saveAccessibilityPreference({ font_scale: Number(event.target.value) })}>
                    <option value="0.9">Compact</option><option value="1">Default</option><option value="1.1">Large</option><option value="1.2">Extra large</option>
                  </select>
                </label>
                <button type="button" role="switch" aria-checked={Boolean(profile?.reduced_motion)} className={`privacy-switch ${profile?.reduced_motion ? 'active' : ''}`} disabled={busy} onClick={() => void saveAccessibilityPreference({ reduced_motion: !profile?.reduced_motion })}>
                  <span>Reduce motion</span><span className="privacy-switch-track"><span className="privacy-switch-thumb" /></span><span>{busy ? 'Saving…' : profile?.reduced_motion ? 'On' : 'Off'}</span>
                </button>
              </div>
              <div id="settings-messages" className="message-privacy-setting settings-anchor" hidden={settingsActiveCategory !== 'settings-messages'}>
                <div><h3>Message privacy</h3><p className="muted small">Choose who may start a chat. New unestablished conversations go to Message Requests.</p></div>
                <label className="field-label">Who can message you?
                  <select value={messagePrivacy} onChange={event => setMessagePrivacy(event.target.value as typeof messagePrivacy)}>
                    <option value="everyone">Everyone (requests allowed)</option>
                      <option value="followers">People who follow you</option>
                      <option value="following">People you follow</option>
                    <option value="nobody">Nobody new</option>
                  </select>
                </label>
                <button className="button button-outline button-small self-start" onClick={() => void saveMessagePrivacy()}>Save message privacy</button>
              </div>
              <div id="settings-blocked" className="message-privacy-setting settings-anchor" hidden={settingsActiveCategory !== 'settings-blocked'}>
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
                <div className="inbox-heading">
                  <div><h2>Inbox</h2><span className="muted small">{unreadConversationCount} unread messages</span></div>
                  <div className="row">
                    <button className="icon-button" aria-label="New message" title="New message" onClick={() => { setNewMessageOpen(true); setNewGroupOpen(false); }}>＋</button>
                    <button className="icon-button" aria-label="Create group chat" title="Create group chat" onClick={() => { setNewGroupOpen(true); setGroupInviteMode(false); setNewMessageOpen(false); }}>♧</button>
                  </div>
                </div>
                <div className="inbox-story-rail" aria-label="Stories">
                  <button type="button" className="inbox-story" onClick={() => setCreateKind('story')} aria-label="Add a story">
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
                <label className="conversation-search"><span aria-hidden="true">⌕</span><input value={conversationSearch} onChange={event => setConversationSearch(event.target.value)} placeholder="Search conversations" aria-label="Search conversations" /></label>
                {conversationSearch.trim() && <p className={conversationSearchError ? 'status-message' : 'muted small'} role={conversationSearchError ? 'alert' : 'status'}>
                  {conversationSearchError
                    ? `Conversation search failed: ${conversationSearchError}`
                    : conversationSearchLoading
                      ? 'Searching conversations and message history…'
                      : 'Search includes names, usernames, recent previews, and accepted message history.'}
                </p>}
                <div className="inbox-tabs" role="tablist" aria-label="Inbox">
                  <button role="tab" aria-selected={inboxTab === 'messages'} className={inboxTab === 'messages' ? 'inbox-tab-active' : ''} onClick={() => setInboxTab('messages')}>Messages</button>
                  <button role="tab" aria-selected={inboxTab === 'activity'} className={inboxTab === 'activity' ? 'inbox-tab-active' : ''} onClick={() => setInboxTab('activity')}>Activity {unreadNotificationCount > 0 && <span className="unread-badge">{unreadNotificationCount}</span>}</button>
                  <button role="tab" aria-selected={inboxTab === 'requests'} className={inboxTab === 'requests' ? 'inbox-tab-active' : ''} onClick={() => setInboxTab('requests')}>Requests {messageRequestCount > 0 && <span className="unread-badge">{messageRequestCount}</span>}</button>
                  <button role="tab" aria-selected={inboxTab === 'groups'} className={inboxTab === 'groups' ? 'inbox-tab-active' : ''} onClick={() => setInboxTab('groups')}>Groups</button>
                </div>
                {!visibleConversations.length && inboxTab !== 'activity' && <p className="muted small inbox-empty">{inboxTab === 'requests' ? 'No message requests.' : inboxTab === 'groups' ? 'Your group conversations will appear here.' : conversations.length ? 'No conversations here yet.' : 'Start a conversation with a registered TRELQO member.'}</p>}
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
                    <span className="conversation-avatar-wrap"><Avatar name={conversation.other_name} src={conversation.other_avatar_url} />{onlineUserIds.has(conversation.other_id) && <span className="online-dot" aria-label="Online" />}</span>
                    <span className="conversation-copy"><strong>{conversation.is_group ? conversation.title || conversation.other_name : conversation.other_name}</strong><small className="muted">{conversation.last_message || (conversation.status === 'pending' ? 'New message request' : conversation.is_group ? 'Group conversation' : 'Start chatting')}</small></span>
                    <span className="conversation-meta">{conversation.last_message_at && <small className="muted">{formatDate(conversation.last_message_at)}</small>}{conversation.unread_count > 0 && <span className="unread-badge">{conversation.unread_count}</span>}</span>
                  </button>
                ))}
              </div>
              <div className={`card chat-panel ${inboxTab === 'activity' ? 'inbox-activity-panel' : ''}`}>
                {inboxTab === 'activity' ? (
                  <NotificationsSection
                    notifications={notifications}
                    followRequests={followRequests}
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
                      <button type="button" className="chat-title chat-profile-link" disabled={!selectedConversation || selectedConversation.is_group} onClick={() => selectedConversation && !selectedConversation.is_group && openProfile(selectedConversation.other_id)}><strong>{selectedConversation?.other_name ?? 'Conversation'}</strong><small className="muted">
                        {selectedConversation?.is_group ? `${conversationMembers.filter(member => member.status === 'accepted').length} members`
                          : onlineUserIds.has(selectedConversation?.other_id ?? '') ? 'Online' : 'Offline'}
                      </small></button>
                      {selectedConversation?.is_group && <button className="button button-outline button-small" onClick={() => { setNewGroupTitle(selectedConversation.title); setGroupMembersOpen(!groupMembersOpen); }}>Members</button>}
                      {selectedConversation?.status === 'accepted' && !selectedConversation.is_group && <button className="text-button danger chat-block-button" onClick={() => void blockConversationUser(selectedConversation)}>Block</button>}
                    </div>
                    {groupMembersOpen && selectedConversation?.is_group && <section className="group-members-panel">
                      {conversationMembers.some(member => member.user_id === session.user.id && member.role === 'admin') && (
                        <div className="group-title-edit"><input aria-label="Group name" value={newGroupTitle} onChange={event => setNewGroupTitle(event.target.value)} maxLength={80} placeholder="Group name" /><button className="button button-small" disabled={!newGroupTitle.trim()} onClick={() => void updateGroupTitle()}>Save name</button></div>
                      )}
                      {conversationMembers.filter(member => member.status !== 'declined').map(member => {
                        const person = profilesById[member.user_id];
                        const ownRole = conversationMembers.find(item => item.user_id === session.user.id)?.role;
                        return <div className="group-member-row" key={member.user_id}>
                          <Avatar name={person?.name ?? 'Member'} src={person?.avatar_url} />
                          <span className="grow"><strong>{person?.name ?? 'Member'}</strong><small className="muted">{member.role}{member.status === 'pending' ? ' · invited' : ''}</small></span>
                          {(ownRole === 'admin' && member.user_id !== session.user.id || member.user_id === session.user.id && member.role !== 'admin') &&
                            <button className="text-button danger" onClick={() => void manageGroupMember(member.user_id, 'remove')}>{member.user_id === session.user.id ? 'Leave' : 'Remove'}</button>}
                        </div>;
                      })}
                      {conversationMembers.some(member => member.user_id === session.user.id && member.role === 'admin') && <button className="button button-outline button-small" onClick={() => { setGroupInviteMode(true); setNewGroupOpen(true); }}>＋ Add member</button>}
                    </section>}
                    <div className="chat-search-row"><label className="conversation-search"><span aria-hidden="true">⌕</span><input aria-label="Search messages" value={messageSearch} onChange={event => setMessageSearch(event.target.value)} placeholder="Search in conversation" /></label></div>
                    {messageSearch.trim() && <p className={messageSearchError ? 'status-message' : 'muted small'} role={messageSearchError ? 'alert' : 'status'}>
                      {messageSearchError
                        ? `Message search failed: ${messageSearchError}`
                        : messageSearch.trim().length < 2
                          ? 'Enter at least 2 characters to search message history.'
                          : messageSearchLoading
                            ? 'Searching message history…'
                            : `Showing up to ${visibleMessages.length} matching messages.`}
                    </p>}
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
                      {messagesReady ? visibleMessages.map(item => {
                        const mine = item.sender === session.user.id;
                        const parentMessage = item.reply_to ? messages.find(parent => parent.id === item.reply_to) : null;
                        const myReaction = messageReactions.find(reaction => reaction.message_id === item.id && reaction.user_id === session.user.id)?.reaction;
                        const itemReactions = messageReactions.filter(reaction => reaction.message_id === item.id);
                        const receiptRows = messageReceipts.filter(receipt => receipt.message_id === item.id && receipt.user_id !== session.user.id);
                        return <article key={item.id} className={`chat-message-row ${mine ? 'chat-message-mine' : ''}`}>
                          {!mine && <Avatar name={profilesById[item.sender]?.name ?? 'Member'} src={profilesById[item.sender]?.avatar_url} />}
                          <div className={`chat-message-content ${mine ? 'chat-bubble chat-mine' : 'chat-bubble'}`}>
                            {!mine && selectedConversation?.is_group && <strong className="message-sender-name">{profilesById[item.sender]?.name ?? 'Member'}</strong>}
                            {item.reply_to && <div className="reply-preview">{parentMessage?.content ?? 'Replied to a message'}</div>}
                            {editingMessageId === item.id ? <form className="message-edit-form" onSubmit={event => { event.preventDefault(); void editMessage(item.id); }}>
                              <input autoFocus value={editMessageDraft} onChange={event => setEditMessageDraft(event.target.value)} maxLength={4000} />
                              <button className="button button-small">Save</button><button type="button" className="text-button" onClick={() => setEditingMessageId('')}>Cancel</button>
                            </form> : <>
                              {item.message_type === 'image' && (item.attachment_url ? <img className="chat-attachment-image" src={item.attachment_url} alt="Shared image" /> : <span>Image unavailable</span>)}
                              {item.message_type === 'video' && (item.attachment_url ? <video className="chat-attachment-video" src={item.attachment_url} controls playsInline /> : <span>Video unavailable</span>)}
                              {item.message_type === 'voice' && (item.attachment_url ? <div className="voice-message-player"><audio controls preload="metadata" src={item.attachment_url} onPlay={event => { setActiveVoiceId(item.id); event.currentTarget.playbackRate = voicePlaybackRate; }} onRateChange={event => { if (activeVoiceId === item.id) setVoicePlaybackRate(event.currentTarget.playbackRate); }} /><select aria-label="Voice note playback speed" value={activeVoiceId === item.id ? voicePlaybackRate : 1} onChange={event => { const rate = Number(event.target.value); setVoicePlaybackRate(rate); const audio = event.currentTarget.parentElement?.querySelector('audio'); if (audio) audio.playbackRate = rate; }}><option value="1">1×</option><option value="1.5">1.5×</option><option value="2">2×</option></select><small>{item.duration_seconds ?? 0}s</small></div> : <span>Voice note unavailable</span>)}
                              {(item.message_type === 'text' || item.message_type === 'link' || item.message_type === 'post' || item.message_type === 'reel') && <p className="chat-message-text">{item.content}</p>}
                              {item.shared_post_id && <button className="shared-post-link" onClick={() => void openSharedPost(item)}>{item.message_type === 'reel' ? '▶ Open shared reel' : 'View shared post'}</button>}
                              {item.edited_at && <small className="message-edited">Edited</small>}
                            </>}
                            <div className="message-reactions">
                              {itemReactions.map(reaction => <span className={reaction.user_id === session.user.id ? 'message-reaction mine' : 'message-reaction'} key={`${reaction.user_id}-${reaction.reaction}`}>{reaction.reaction}</span>)}
                              <div className="message-quick-reactions">{reactionOptions.map(reaction => <button key={reaction} className={myReaction === reaction ? 'quick-reaction active' : 'quick-reaction'} onClick={() => void toggleMessageReaction(item.id, reaction)} aria-label={`React ${reaction}`}>{reaction}</button>)}</div>
                            </div>
                            <div className="message-footer"><time>{formatMessageTime(item.created_at)}</time>{mine && <small className={receiptRows.some(receipt => receipt.read_at) ? 'message-seen' : 'message-unseen'}>{receiptRows.some(receipt => receipt.read_at) ? 'Seen' : 'Unseen'}</small>}</div>
                            <div className="message-actions">
                              <button onClick={() => setReplyToMessage(item)}>Reply</button>
                              <button onClick={() => void copyMessage(item.content)}>Copy</button>
                              <button onClick={() => setForwardMessageId(item.id)}>Forward</button>
                              {mine && item.message_type === 'text' && <button onClick={() => { setEditingMessageId(item.id); setEditMessageDraft(item.content); }}>Edit</button>}
                              {mine && <button className="danger" onClick={() => void deleteMessage(item.id)}>Delete</button>}
                              {!mine && <button className="danger" onClick={() => void reportMessage(item)}>Report</button>}
                            </div>
                          </div>
                        </article>;
                      }) : <p className="muted">Loading conversation…</p>}
                      {messagesReady && !visibleMessages.length && !messageSearchLoading && <p className="muted">{messageSearch ? messageSearch.trim().length < 2 ? 'Enter at least 2 characters to search.' : messageSearchError ? 'Message search could not be completed.' : 'No messages match your search.' : 'Start the conversation.'}</p>}
                      {typingMember && <p className="typing-indicator">{typingMember} is typing…</p>}
                    </div>
                    {replyToMessage && <div className="replying-to"><span>Replying to: {replyToMessage.content}</span><button className="text-button" onClick={() => setReplyToMessage(null)}>Cancel</button></div>}
                    {selectedConversation?.status === 'accepted' ? <>
                      <input ref={fileInputRef} className="visually-hidden" type="file" accept="image/jpeg,image/png,image/webp,image/gif,video/mp4,video/webm" onChange={handleMessageFile} />
                      <input ref={cameraFileInputRef} className="visually-hidden" type="file" accept="image/*" capture="environment" onChange={handleMessageFile} aria-label="Take and send a photo" />
                      <form className="message-composer" onSubmit={sendMessage}>
                        <button type="button" className="icon-button" aria-label="Take a photo" title="Take a photo" disabled={attachmentUploading} onClick={() => cameraFileInputRef.current?.click()}><Icon name="camera"/></button>
                        {!voiceRecording && !voiceBlob && <button type="button" className="icon-button" aria-label="Record voice note" title="Record voice note" onClick={() => void startVoiceRecording()}><span aria-hidden="true">🎙</span></button>}
                        <button type="button" className="icon-button" aria-label="Add emoji" title="Add emoji" onClick={() => setMessageDraft(value => `${value}🙂`)}>☺</button>
                        <button type="button" className="icon-button" aria-label="Attach image or video" title="Attach image or video" disabled={attachmentUploading} onClick={() => fileInputRef.current?.click()}>＋</button>
                        <input value={messageDraft} onChange={event => { setMessageDraft(event.target.value); sendTyping(Boolean(event.target.value)); }} placeholder="Write a message" maxLength={4000} aria-label="Write a message" />
                        <button className="button button-small" disabled={attachmentUploading || !messageDraft.trim()}>Send</button>
                      </form>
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
              <div className="card info-card"><strong>Campaign manager</strong><p className="muted small">Submit image or video ads for review. Approved campaigns are paced against their budget and schedule, with a three-impression-per-viewer daily limit. Charges are recorded in TRELQO campaign analytics; external payment processing is not configured.</p></div>
              <button className="button self-start" onClick={() => setCreateKind('ad')}>＋ Create campaign</button>
              {!campaigns.length && <EmptyState title="No campaigns yet" text="Create an ad campaign and submit it for moderation review." />}
              {campaigns.map(campaign => (
                <article className="card campaign-card" key={campaign.id}>
                  <div className="row"><div className="grow"><span className="eyebrow">CAMPAIGN · {campaign.audience}</span><h3>{campaign.title}</h3></div><span className={`status-pill status-${campaign.review_status}`}>{campaign.review_status}</span></div>
                  {campaign.media_url && (campaign.media_type === 'video' ? <video className="campaign-preview" src={campaign.media_url} controls muted playsInline preload="metadata" /> : <img className="campaign-preview" src={campaign.media_url} alt={campaign.title} />)}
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
            />
          ) : currentPath === '/services' ? (
            <ServicesSection
              db={db}
              userId={session.user.id}
              isAdmin={isAdmin}
              userCity={userCity}
              userCountry={userCountry}
              cityDetecting={cityDetecting}
              onDetectCity={() => void handleDetectCity()}
              onCityChange={handleCityChange}
              onCountryChange={handleCountryChange}
              savedServiceIds={savedServiceIds}
              onToggleSaveService={id => toggleCatalogSaved('service', id)}
              onOpenConversation={openMarketplaceOrderConversation}
              onNotify={setMessage}
              initialSearch={catalogSearch}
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
              notifications={notifications}
              followRequests={followRequests}
              onMarkRead={id => void markNotificationRead(id)}
              onMarkAllRead={() => void markAllNotificationsRead()}
              onRespondFollowRequest={(reqId, accept) => void respondFollowRequest(reqId, accept)}
              onOpenTarget={openNotificationTarget}
            />
          ) : currentPath === '/admin' ? (
            <AdminDashboard db={db} onNotify={setMessage} />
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
                      onFollow={() => void toggleFollow(post.owner)} onComment={(content, parentId) => addComment(post.id, content, parentId)} onDeletePost={() => void deletePost(post)} onDeleteComment={commentId => void deleteComment(post.id, commentId)} onProfile={openProfile} onOpenReel={openReel} onShare={() => shareReel(post)} onShowLikes={() => void showPostLikes(post.id)} onReport={() => void reportEntity('post', post.id, post.owner)} onHashtag={tag => searchForHashtag(tag, true)} {...postCardMenuProps(post)} />
                  ))}
                  {!posts.some(post => savedItems.has(`post:${post.id}`) && post.media_type !== 'video') && <EmptyState title="No saved posts" text="Save posts from the feed to view them here." />}
                </div>
              }
              reelsContent={
                <div className="stack">
                  {posts.filter(post => savedItems.has(`post:${post.id}`) && post.media_type === 'video').map(post => (
                    <PostCard key={post.id} post={post} comments={comments[post.id] ?? []} commentCount={commentCounts[post.id] ?? null} commentsLoaded={commentsLoaded.has(post.id)} commentsLoading={commentsLoading.has(post.id)} hasMoreComments={commentsHaveMore[post.id] ?? false} onLoadComments={() => void loadPostComments(post.id)} liked={likedPosts.has(post.id)} saved following={following.has(post.owner)} canFollow={post.owner !== session.user.id} isOwner={post.owner === session.user.id} currentUserId={session.user.id}
                      onLike={() => void toggleLike(post)} onSave={() => void toggleSaved('post', post.id)}
                      onFollow={() => void toggleFollow(post.owner)} onComment={(content, parentId) => addComment(post.id, content, parentId)} onDeletePost={() => void deletePost(post)} onDeleteComment={commentId => void deleteComment(post.id, commentId)} onProfile={openProfile} onOpenReel={openReel} onShare={() => shareReel(post)} onShowLikes={() => void showPostLikes(post.id)} onReport={() => void reportEntity('reel', post.id, post.owner)} onHashtag={tag => searchForHashtag(tag, true)} {...postCardMenuProps(post)} />
                  ))}
                  {!posts.some(post => savedItems.has(`post:${post.id}`) && post.media_type === 'video') && <EmptyState title="No saved reels" text="Save reels while watching to find them here." />}
                </div>
              }
            />
          ) : currentPath === '/drafts' ? (
            <section className="post-drafts-page">
              <div className="post-drafts-heading"><div><p className="eyebrow">YOUR CONTENT</p><h2>Post drafts</h2><p className="muted small">Continue editing a saved post whenever you’re ready.</p></div><button type="button" className="button" onClick={() => { setEditingPost(null); setPostDraftToEdit(null); setCreateKind('post'); }}>Create post</button></div>
              {postDraftsLoading ? <div className="post-drafts-grid" aria-label="Loading drafts">{[0,1,2].map(item => <div className="post-draft-skeleton" key={item}/>)}</div> : postDrafts.length ? <div className="post-drafts-grid">{postDrafts.map(draft => <article className="card post-draft-card" key={draft.id}>
                {draft.media[0] && (draft.media[0].media_type === 'video' ? <video className="post-draft-thumb" src={draft.media[0].url} poster={draft.media[0].thumbnail_url ?? undefined} muted playsInline preload="metadata"/> : <SignedImage className="post-draft-thumb" src={draft.media[0].url} alt="Draft preview"/>)}
                <div className="post-draft-copy"><span className="muted tiny">Updated {formatDate(draft.updated_at)}</span><p>{draft.content || 'Untitled post'}</p><small className="muted">{draft.media.length} media · {draft.visibility === 'private' ? 'Followers' : draft.visibility === 'only_me' ? 'Only me' : 'Public'}</small></div>
                <div className="post-draft-actions"><button type="button" className="button button-small" onClick={() => { setPostDraftToEdit(draft); setEditingPost(null); setCreateKind('post'); }}>Continue editing</button><button type="button" className="text-button danger" onClick={() => void deletePostDraft(draft)}>Delete</button></div>
              </article>)}</div> : <div className="card post-drafts-empty"><EmptyState title="No drafts yet" text="Your saved post drafts will appear here."/><button type="button" className="button button-small" onClick={() => { setPostDraftToEdit(null); setCreateKind('post'); }}>Create a post</button></div>}
            </section>
          ) : currentPath === '/communities' || currentPath === '/events' || currentPath === '/business' ? (
            <section className="stack">
              {currentPath === '/business' && <div className="card info-card"><strong>Your business presence</strong><p className="muted small">Create a business page to describe what you do and help customers find you.</p><button className="button button-small self-start" onClick={() => setCreateKind('business')}>Create business page</button></div>}
              <div className="listing-grid">
                {(currentPath === '/communities' ? communities
                  : currentPath === '/events' ? events
                    : businesses).map(listing => listingCard(listing))}
              </div>
              {!(currentPath === '/communities' ? communities
                : currentPath === '/events' ? events
                  : businesses).length &&
                <EmptyState title="Nothing here yet" text="Be the first to publish something in this section." />}
            </section>
          ) : (
            <section className="feed-layout">
              <div className="feed-column">
                {currentPath === '/' && <button className="card composer" onClick={() => setCreateKind('post')}>
                  <Avatar name={profile?.name ?? 'Member'} src={profile?.avatar_url} /><span className="muted">Share an update with your community…</span><span className="composer-plus">＋</span>
                </button>}
                {currentPath === '/' && <div className="card story-rail" aria-label="Stories and statuses">
                  <button type="button" className="story-add" onClick={() => setCreateKind('story')} aria-label="Add a story or status">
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
                {currentPath === '/explore' && <section className="explore-reels" aria-label="Explore reels">
                  <button type="button" className="explore-search-trigger" onClick={() => { setExploreSearchOpen(true); window.setTimeout(() => exploreSearchInputRef.current?.focus(), 0); }}><Icon name="search"/><span>{search || 'Search reels, people or topics'}</span></button>
                  <div className="explore-reel-grid">
                    {visibleFeedPosts.filter(post => post.media_type === 'video' && post.media_url).map(post => <button type="button" className="explore-reel-tile" key={post.id} onClick={() => openReel(post.id)} aria-label={`Watch reel by ${post.owner_name}: ${post.content || 'Video'}`}>
                      <video src={post.media_url ?? undefined} poster={post.thumbnail_url ?? undefined} muted playsInline preload="metadata"/>
                      <span className="explore-reel-meta"><strong>{post.owner_name}</strong><small>◉ {Number(post.view_count || 0).toLocaleString()}</small></span>
                    </button>)}
                    {!visibleFeedPosts.some(post => post.media_type === 'video' && post.media_url) && <p className="muted small explore-no-reels">{search.trim() ? 'No reels match your search.' : 'No reels to show yet.'}</p>}
                  </div>
                  {loadingMoreFeed && <p className="muted small center-copy">Loading more reels…</p>}
                  {feedPageError && <p className="status-message center-copy" role="status">{feedPageError} <button className="text-button" onClick={() => void loadMorePosts()}>Retry</button></p>}
                  {hasMoreFeed && !feedPageError && <div ref={feedSentinelRef} className="feed-sentinel" aria-hidden="true"/>}
                </section>}
                {currentPath === '/explore' && exploreSearchOpen && <section className="explore-search-screen" role="dialog" aria-modal="true" aria-label="Search Explore">
                  <form className="explore-search-top" onSubmit={event => { event.preventDefault(); setExploreSearchOpen(false); }}>
                    <label className="explore-search"><Icon name="search"/><input ref={exploreSearchInputRef} value={search} onChange={event => { setSearch(event.target.value); setExploreFeedMode('forYou'); }} onKeyDown={event => { if (event.key === 'Escape') setExploreSearchOpen(false); }} placeholder="Search" aria-label="Search accounts, reels and hashtags"/><button type="button" aria-label="Clear search" onClick={() => { setSearch(''); exploreSearchInputRef.current?.focus(); }} hidden={!search}>×</button></label>
                    <button type="button" className="explore-search-cancel" onClick={() => setExploreSearchOpen(false)}>Cancel</button>
                  </form>
                  <div className="explore-search-results" role="listbox" aria-label="Search results">
                    {search.trim().length < 2 ? <>
                      <h2>Discover</h2><p className="muted small">Search people, reel captions and hashtags.</p>
                      {posts.filter(post => post.media_type === 'video' && post.media_url).slice(0, 8).map(post => <button type="button" role="option" aria-selected="false" className="explore-search-reel-result" key={post.id} onClick={() => { setExploreSearchOpen(false); setSearch(''); openReel(post.id); }}><video src={post.media_url ?? undefined} poster={post.thumbnail_url ?? undefined} muted playsInline preload="metadata"/><span><strong>{post.owner_name}</strong><small>{post.content || 'Reel'}</small></span></button>)}
                    </> : <>
                      <p className="explore-search-section-label">Accounts</p>
                      {searchPeopleLoading && <p className="muted small">Searching accounts…</p>}
                      {searchPeopleError && <p className="status-message" role="status">Account search failed: {searchPeopleError}</p>}
                      {searchPeople.map(person => <button type="button" role="option" aria-selected="false" className="explore-search-person-result" key={person.id} onClick={() => { setExploreSearchOpen(false); setSearch(''); openProfile(person.id); }}><Avatar name={person.name} src={person.avatar_url}/><span><strong>{person.name}</strong><small>@{person.username}</small></span></button>)}
                      <p className="explore-search-section-label">Reels</p>
                      {posts.filter(post => post.media_type === 'video' && post.media_url && normalizeSearchText(`${post.content} ${post.owner_name}`).includes(normalizeSearchText(search))).slice(0, 20).map(post => <button type="button" role="option" aria-selected="false" className="explore-search-reel-result" key={post.id} onClick={() => { setExploreSearchOpen(false); setSearch(''); openReel(post.id); }}><video src={post.media_url ?? undefined} poster={post.thumbnail_url ?? undefined} muted playsInline preload="metadata"/><span><strong>{post.owner_name}</strong><small>{post.content || 'Reel'}</small></span></button>)}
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
                            onFollow={() => void toggleFollow(post.owner)} onComment={(content, parentId) => addComment(post.id, content, parentId)} onDeletePost={() => void deletePost(post)} onDeleteComment={commentId => void deleteComment(post.id, commentId)} onProfile={openProfile} onOpenReel={openReel} onShare={() => shareReel(post)} onShowLikes={() => void showPostLikes(post.id)} onReport={() => void reportEntity(post.media_type === 'video' ? 'reel' : 'post', post.id, post.owner)} onHashtag={tag => searchForHashtag(tag)} {...postCardMenuProps(post)} />
                          {ad && <SponsoredAdCard key={`post-ad-${index}-${ad.id}`} ad={ad} placement="feed" />}
                          {index === 1 && reelPosts.length > 0 && <section className="suggested-reels" aria-label="Suggested reels">
                            <div className="suggested-reels-heading"><strong>Suggested reels</strong><button type="button" onClick={() => navigate('/reels')}>See all</button></div>
                            <div className="suggested-reels-track">
                              {reelPosts.slice(0, 8).map(reel => <button type="button" className="suggested-reel-tile" key={reel.id} onClick={() => openReel(reel.id)} aria-label={`Watch reel by ${reel.owner_name}`}>
                                <video src={reel.media_url ?? undefined} poster={reel.thumbnail_url ?? undefined} muted playsInline preload="metadata" />
                                <span className="suggested-reel-play"><Icon name="play" /></span>
                              </button>)}
                            </div>
                            {reelPosts[0] && <div className="suggested-reels-creator"><button type="button" className="identity-button" onClick={() => openProfile(reelPosts[0].owner)}><Avatar name={reelPosts[0].owner_name} src={reelPosts[0].owner_avatar_url}/><span><strong>{reelPosts[0].owner_name}</strong><small>Suggested for you</small></span></button>{reelPosts[0].owner !== session.user.id && <button type="button" className="text-button" onClick={() => void toggleFollow(reelPosts[0].owner)}>{following.has(reelPosts[0].owner) ? 'Following' : 'Follow'}</button>}</div>}
                          </section>}
                        </Fragment>
                      );
                    })}
                    {!visibleFeedPosts.length && sponsoredAds.slice(0, 1).map(ad => <SponsoredAdCard key={`ad-${ad.id}`} ad={ad} placement="feed" />)}
                    {loadingMoreFeed && <p className="muted small center-copy">Loading more posts…</p>}
                    {feedPageError && <p className="muted small center-copy" role="status">{feedPageError} <button className="text-button" onClick={() => void loadMorePosts()}>Retry</button></p>}
                    {!hasMoreFeed ? <p className="muted small center-copy">You're all caught up.</p> : !feedPageError && <div ref={feedSentinelRef} className="feed-sentinel" aria-hidden="true" />}
                    {!visibleFeedPosts.length && !sponsoredAds.length &&
                      <EmptyState title={normalizedSearch ? 'No results found' : 'Your feed is ready'} text={normalizedSearch ? 'Try a different search.' : 'Create the first post or explore listings shared by the community.'} />}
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
                <div className="card quick-links"><h3>Grow on TRELQO</h3><button onClick={() => navigate('/services')}>Offer a service <span>→</span></button><button onClick={() => navigate('/jobs')}>Find opportunities <span>→</span></button><button onClick={() => navigate('/business')}>Build your business page <span>→</span></button></div>
                <p className="muted tiny">TRELQO · Connect. Discover. Grow.</p>
              </aside>}
            </section>
          )}
        </main>
      </div>

      {activeStory && <div className="modal-backdrop story-backdrop" role="presentation" onClick={() => setStoryViewerIndex(-1)}>
        <section className="modal card story-viewer" role="dialog" aria-modal="true" aria-label={`${activeStory.owner_name}'s story`} onClick={event => event.stopPropagation()}>
          <div className="row story-viewer-heading">
            <button type="button" className="identity-button story-owner-button" onClick={() => { setStoryViewerIndex(-1); openProfile(activeStory.owner); }}><Avatar name={activeStory.owner_name} src={activeStory.owner_avatar_url} /><strong>{activeStory.owner_name}</strong></button>
            <button type="button" className="icon-button" aria-label="Close story" onClick={() => setStoryViewerIndex(-1)}>×</button>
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
          <label className="field-label">Search by name or username<input autoFocus value={newMemberQuery} onChange={event => setNewMemberQuery(event.target.value)} placeholder="Type at least 2 characters" /></label>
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
          {!groupInviteMode && <label className="field-label">Group name<input value={newGroupTitle} onChange={event => setNewGroupTitle(event.target.value)} maxLength={80} placeholder="Name your group" /></label>}
          <label className="field-label">Find members<input autoFocus value={newMemberQuery} onChange={event => setNewMemberQuery(event.target.value)} placeholder="Name or username" /></label>
          <div className="dm-picker-results">
            {messagePeople.map(person => groupInviteMode
              ? <button className="dm-person-option" key={person.id} onClick={() => void manageGroupMember(person.id, 'add')}><Avatar name={person.name} src={person.avatar_url} /><span><strong>{person.name}</strong><small>@{person.username}</small></span><span className="muted">Add</span></button>
              : <label className="dm-person-option" key={person.id}><Avatar name={person.name} src={person.avatar_url} /><span><strong>{person.name}</strong><small>@{person.username}</small></span><input type="checkbox" checked={selectedGroupMembers.includes(person.id)} onChange={event => setSelectedGroupMembers(current => event.target.checked ? [...new Set([...current, person.id])] : current.filter(id => id !== person.id))} /></label>)}
            {newMemberQuery.trim().length >= 2 && !messagePeople.length && <p className="muted small">No matching members.</p>}
          </div>
          {!groupInviteMode && <button className="button self-start" disabled={messageBusy || !newGroupTitle.trim() || !selectedGroupMembers.length} onClick={() => void createGroupConversation()}>{messageBusy ? 'Creating…' : `Create group (${selectedGroupMembers.length})`}</button>}
        </section>
      </div>}
      {!!forwardMessageId && <div className="modal-backdrop" role="presentation" onClick={() => setForwardMessageId('')}>
        <section className="modal card dm-picker" role="dialog" aria-modal="true" aria-label="Forward message" onClick={event => event.stopPropagation()}>
          <div className="profile-section-heading"><h2>Forward message</h2><button className="text-button" onClick={() => setForwardMessageId('')}>Close</button></div>
          {conversations.filter(item => item.status === 'accepted').map(conversation => <button className="dm-person-option" key={conversation.id} onClick={() => { const source = messages.find(item => item.id === forwardMessageId); if (source) void forwardMessage(source, conversation.id); }}>
            <Avatar name={conversation.other_name} src={conversation.other_avatar_url} /><span><strong>{conversation.other_name}</strong><small>{conversation.is_group ? 'Group chat' : 'Direct message'}</small></span><span>Forward</span>
          </button>)}
          {!conversations.some(item => item.status === 'accepted') && <p className="muted">No accepted conversations to forward to.</p>}
        </section>
      </div>}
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
            <button type="button" className="button button-outline button-small" onClick={() => void shareOutsideDM(messageToShare)}>Other apps</button>
            <button type="button" className="button button-outline button-small" onClick={() => shareReelOnWhatsApp(messageToShare)}>WhatsApp</button>
            <button type="button" className="button button-outline button-small" onClick={() => copyReelLink(messageToShare)}>Copy link</button>
          </div>
          <label className="field-label">Search people you follow<input value={shareRecipientQuery} onChange={event => setShareRecipientQuery(event.target.value)} placeholder="Name or username" /></label>
          <div className="dm-picker-results">
            {shareRecipientsLoading && <p className="muted small">Loading followed accounts…</p>}
            {shareRecipients.map(person => <label className="dm-person-option" key={person.id}>
              <Avatar name={person.name} src={person.avatar_url} />
              <span><strong>{person.name}</strong><small>@{person.username}</small></span>
              <input type="checkbox" checked={shareRecipientIds.has(person.id)} onChange={event => setShareRecipientIds(current => {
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
      {createKind && <CreateDialog kind={createKind} busy={busy} message={message} sharedReel={storyReelPost} editingPost={editingPost} initialDraft={postDraftToEdit} initialStep={postEditorStep} onSavePostDraft={savePostDraft} onClearMessage={clearMessage} onClose={() => { setCreateKind(null); setStoryReelPost(null); setEditingPost(null); setPostDraftToEdit(null); setPostEditorStep(0); }} onSubmit={event => void submitCreate(event)} />}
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
          <form className="stack" onSubmit={event => void submitDeviceAccount(event)}>
            {accountMode === 'create' && <>
              <label className="field-label">Name<input value={accountName} onChange={event => setAccountName(event.target.value)} required maxLength={60} autoComplete="name" /></label>
              <label className="field-label">Username<input value={accountUsername} onChange={event => setAccountUsername(event.target.value.toLowerCase())} required minLength={3} maxLength={30} pattern="[a-zA-Z0-9_]+" autoCapitalize="none" autoComplete="username" /></label>
              <label className="field-label">Bio<textarea value={accountBio} onChange={event => setAccountBio(event.target.value)} maxLength={1000} rows={3} /></label>
              <label className="field-label">Profile picture<input type="file" accept="image/jpeg,image/png,image/webp,image/gif" onChange={event => setAccountAvatarFile(event.target.files?.[0] ?? null)} /><span className="muted tiny">JPG, PNG, WebP or GIF, up to 10 MB.</span></label>
            </>}
            <label className="field-label">Email<input type="email" value={accountEmail} onChange={event => setAccountEmail(event.target.value)} required autoComplete="email" /></label>
            <label className="field-label">Password<input type="password" value={accountPassword} onChange={event => setAccountPassword(event.target.value)} required minLength={8} autoComplete={accountMode === 'create' ? 'new-password' : 'current-password'} /></label>
            {message && <p role="status" className="status-message">{message}</p>}
            <button className="button" disabled={accountBusy}>{accountBusy ? 'Please wait…' : accountMode === 'create' ? 'Create and add account' : 'Log in and add account'}</button>
          </form>
          {accountMode === 'login' && <button type="button" className="button button-outline" disabled={accountBusy} onClick={() => void addGoogleAccount()}>Continue with Google</button>}
          <button type="button" className="text-button danger self-start" disabled={accountBusy} onClick={() => void removeDeviceAccount(session.user.id, true)}>Log out of all accounts</button>
        </section>
      </div>}
      {selectedProfilePost && <div className="modal-backdrop" role="presentation" onClick={() => setProfilePostId('')}>
        <section className="profile-post-dialog" role="dialog" aria-modal="true" aria-label="Post details" onClick={event => event.stopPropagation()}>
          <button className="profile-dialog-close" aria-label="Close post details" onClick={() => setProfilePostId('')}>×</button>
          <PostCard post={selectedProfilePost} comments={comments[selectedProfilePost.id] ?? []} commentCount={commentCounts[selectedProfilePost.id] ?? null} commentsLoaded={commentsLoaded.has(selectedProfilePost.id)} commentsLoading={commentsLoading.has(selectedProfilePost.id)} hasMoreComments={commentsHaveMore[selectedProfilePost.id] ?? false} onLoadComments={() => void loadPostComments(selectedProfilePost.id)} liked={likedPosts.has(selectedProfilePost.id)}
            saved={savedItems.has(`post:${selectedProfilePost.id}`)} following={following.has(selectedProfilePost.owner)} canFollow={selectedProfilePost.owner !== session.user.id} isOwner={selectedProfilePost.owner === session.user.id} currentUserId={session.user.id}
            onLike={() => void toggleLike(selectedProfilePost)} onSave={() => void toggleSaved('post', selectedProfilePost.id)}
            onFollow={() => void toggleFollow(selectedProfilePost.owner)} onComment={content => addComment(selectedProfilePost.id, content)} onDeletePost={() => void deletePost(selectedProfilePost)} onDeleteComment={commentId => void deleteComment(selectedProfilePost.id, commentId)} onProfile={openProfile} onOpenReel={openReel} onShare={() => shareReel(selectedProfilePost)} {...postCardMenuProps(selectedProfilePost)} />
          <div className="profile-detail-actions">
            <button className="button button-outline button-small" onClick={() => void toggleRepost(selectedProfilePost.id)}>
              {postReposts.some(item => item.post_id === selectedProfilePost.id && item.user_id === session.user.id) ? 'Remove repost' : 'Repost'}
            </button>
            <button className="button button-outline button-small" onClick={() => setMessageToShare(selectedProfilePost)}>Send in DM</button>
            {selectedProfilePost.media_type === 'video' && <button className="button button-outline button-small" onClick={() => { setProfilePostId(''); openReel(selectedProfilePost.id); }}>Watch in Reels</button>}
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
          <label className="connection-search"><Icon name="search"/><input type="search" value={connectionsSearch} placeholder="Search by name or username" aria-label={`Search ${connectionsKind}`} onChange={event => { const value = event.target.value; setConnectionsSearch(value); if (connectionsSearchTimer.current) clearTimeout(connectionsSearchTimer.current); connectionsSearchTimer.current = setTimeout(() => void showConnections(connectionsKind, viewedProfileId, value), 220); }} /></label>
          {connectionsLoading ? <p className="muted">Loading accounts…</p> : connectionsError ? <div className="connections-error"><p role="alert">{connectionsError}</p><button className="button button-outline button-small" onClick={() => void showConnections(connectionsKind, viewedProfileId, connectionsSearch)}>Retry</button></div> : connectionProfiles.length ? <div className="connections-list">
            {connectionProfiles.map(person => <div className="connection-row" key={person.id}>
              <button className="connection-person" onClick={() => { setConnectionsKind(null); openProfile(person.id); }}>
                <Avatar name={person.name} src={person.avatar_url} /><span><strong>{person.name} <VerifiedMark badge={person.verification_badge} /></strong><small>@{person.username}</small></span>
              </button>
              {viewingOwnProfile && connectionsKind === 'followers' && <button className="button button-outline button-small" onClick={() => void removeFollower(person.id)}>Remove</button>}
              {person.id !== session.user.id && <button className="button button-small" onClick={() => void toggleFollow(person.id)}>{following.has(person.id) ? 'Following' : 'Follow'}</button>}
            </div>)}
            {connectionsHasMore && <button type="button" className="button button-outline button-small self-start" disabled={connectionsLoading} onClick={() => void loadMoreConnections()}>{connectionsLoading ? 'Loading…' : 'Load more'}</button>}
          </div> : <p className="muted">{connectionsSearch.trim() ? `No ${connectionsKind} match “${connectionsSearch.trim()}”.` : `No ${connectionsKind} to show.`}</p>}
        </section>
      </div>}
      <nav className="mobile-nav" aria-label="Mobile navigation">
        {navigation.filter(item => ['/', '/explore'].includes(item.path)).map(item => <button key={item.path} className={currentPath === item.path ? 'mobile-nav-active' : ''} onClick={() => navigate(item.path)}><span className="mobile-nav-icon-wrap"><Icon name={navigationIcons[item.path]} /></span>{item.path === '/explore' ? 'Search' : item.label}</button>)}
        <button type="button" className="mobile-nav-create" onClick={() => setCreateKind('post')}><span className="mobile-nav-icon-wrap"><Icon name="plus" /></span>Create</button>
        {navigation.filter(item => ['/reels', '/communities', '/profile'].includes(item.path)).map(item => <button key={item.path} className={currentPath === item.path ? 'mobile-nav-active' : ''} onClick={() => navigate(item.path)}><span className="mobile-nav-icon-wrap"><Icon name={navigationIcons[item.path]} /></span>{item.path === '/communities' ? 'Community' : item.label}</button>)}
      </nav>
    </div>
  );
}

function Brand() {
  return <span className="brand-mark">TRELQO TECH<span>.</span></span>;
}

function EmptyState({ title, text }: { title: string; text: string }) {
  return <div className="card empty-state"><span className="empty-icon">✳</span><h2>{title}</h2><p className="muted">{text}</p></div>;
}
