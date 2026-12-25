'use client';

import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

const avatarUrlCache = new Map<string, { expiresAt: number; request: Promise<string | null> }>();

/** Small, shared avatar renderer for sections that live outside the main page component. */
export function StoredAvatar({ db, src, name, className }: {
  db: SupabaseClient;
  src: string | null;
  name: string;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [nearViewport, setNearViewport] = useState(false);
  const placeholderRef = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    setNearViewport(false);
    if (!placeholderRef.current || typeof IntersectionObserver === 'undefined') { setNearViewport(true); return; }
    const observer = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting) { setNearViewport(true); observer.disconnect(); }
    }, { rootMargin: '160px' });
    observer.observe(placeholderRef.current);
    return () => observer.disconnect();
  }, [src]);
  useEffect(() => {
    setUrl(null);
    if (!src) return;
    const match = src.match(/\/storage\/v1\/object\/(public|sign)\/avatars\/(.+?)(?:\?.*)?$/);
    if (!match) { setUrl(src); return; }
    if (match[1] === 'sign') { setUrl(src); return; }
    if (!nearViewport) return;
    const path = decodeURIComponent(match[2]);
    const key = `${path}:avatar-128`;
    let cached = avatarUrlCache.get(key);
    if (!cached || cached.expiresAt <= Date.now()) {
      const request = db.storage.from('avatars').createSignedUrl(path, 86400)
        .then(({ data, error }) => error ? null : data?.signedUrl ?? null);
      cached = { expiresAt: Date.now() + 23 * 60 * 60 * 1000, request };
      avatarUrlCache.set(key, cached);
      if (avatarUrlCache.size > 800) avatarUrlCache.delete(avatarUrlCache.keys().next().value!);
      void request.then(value => { if (!value && avatarUrlCache.get(key)?.request === request) avatarUrlCache.delete(key); });
    }
    let active = true;
    void cached.request.then(value => { if (active) setUrl(value); });
    return () => { active = false; };
  }, [db, src, nearViewport]);
  return url
    ? <img src={url} alt="" className={className} loading="lazy" decoding="async" />
    : <span ref={placeholderRef} className={className} aria-hidden="true">{name.trim().slice(0, 1).toUpperCase()}</span>;
}
