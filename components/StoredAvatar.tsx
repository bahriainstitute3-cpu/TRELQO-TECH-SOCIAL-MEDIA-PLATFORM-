'use client';

import { useEffect, useRef, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { responsiveImageVariantPaths } from '../lib/media-variants';
import { getCachedSignedStorageUrls } from '../lib/signed-media';

/** Small, shared avatar renderer for sections that live outside the main page component. */
export function StoredAvatar({ db, src, name, className }: {
  db: SupabaseClient;
  src: string | null;
  name: string;
  className?: string;
}) {
  const [url, setUrl] = useState<string | null>(null);
  const [srcSet, setSrcSet] = useState<string | undefined>();
  const [imageFailed, setImageFailed] = useState(false);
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
    setSrcSet(undefined);
    setImageFailed(false);
    if (!src) return;
    let storage: { bucket: string; path: string; isAvatar: boolean } | null = null;
    try {
      const parsed = new URL(src, window.location.origin);
      const match = parsed.pathname.match(/\/storage\/v1\/object\/(?:public|sign|authenticated)\/([^/]+)\/(.+)$/);
      if (match) storage = { bucket: decodeURIComponent(match[1]), path: decodeURIComponent(match[2]), isAvatar: match[1] === 'avatars' };
    } catch { /* Keep non-storage URLs as direct image sources. */ }
    if (!storage) { setUrl(src); return; }
    if (!nearViewport) return;
    let active = true;
    const paths = responsiveImageVariantPaths(storage.path, storage.isAvatar);
    void getCachedSignedStorageUrls(db, storage.bucket, paths).then(urls => {
      if (!active) return;
      const value = urls.get(storage!.path);
      setUrl(value ?? null);
      if (value && paths.length > 1) {
        const candidates = paths.flatMap(variantPath => {
          const variantUrl = urls.get(variantPath);
          const width = Number(variantPath.match(/\.w(\d+)\.webp$/i)?.[1] ?? 0);
          return variantUrl && width ? [`${variantUrl} ${width}w`] : [];
        });
        setSrcSet(candidates.length > 1 ? candidates.join(', ') : undefined);
      }
    });
    return () => { active = false; };
  }, [db, src, nearViewport]);
  return url && !imageFailed
    ? <img src={url} srcSet={srcSet} sizes="48px" alt="" className={className} loading="lazy" decoding="async" onError={() => setImageFailed(true)} />
    : <span ref={placeholderRef} className={className} aria-hidden="true">{name.trim().slice(0, 1).toUpperCase()}</span>;
}
