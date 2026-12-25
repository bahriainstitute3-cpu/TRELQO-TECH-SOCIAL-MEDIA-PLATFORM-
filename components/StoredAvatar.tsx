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
    if (!src) return;
    const match = src.match(/\/storage\/v1\/object\/(public|sign)\/avatars\/(.+?)(?:\?.*)?$/);
    if (!match) { setUrl(src); return; }
    if (!nearViewport) return;
    const path = decodeURIComponent(match[2]);
    let active = true;
    const paths = responsiveImageVariantPaths(path, true);
    void getCachedSignedStorageUrls(db, 'avatars', paths).then(urls => {
      if (!active) return;
      const value = urls.get(path);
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
  return url
    ? <img src={url} srcSet={srcSet} sizes="48px" alt="" className={className} loading="lazy" decoding="async" />
    : <span ref={placeholderRef} className={className} aria-hidden="true">{name.trim().slice(0, 1).toUpperCase()}</span>;
}
