'use client';
import { useEffect, useState } from 'react';
import { SEO } from '../lib/seo';

// /reels/<id>, /profile/<id>, /post/<id> ya bare harfon wale links ko sahi page par bhejta hai.
function targetFor(location: Location): string | null {
  const [section = '', id] = location.pathname.toLowerCase().split('/').filter(Boolean);
  const params = new URLSearchParams(location.search);
  if (section === 'post' && id) params.set('post', id);
  else if (section === 'profile' && id) { params.set('view', '/profile'); params.set('user', id); }
  else if (section === 'reels' && id) { params.set('view', '/reels'); params.set('reel', id); }
  else if (section && !id && SEO[`/${section}`]) params.set('view', `/${section}`);
  else return null;
  return `/?${params.toString()}`;
}

export function NotFoundView() {
  const [checking, setChecking] = useState(true);
  useEffect(() => {
    const target = targetFor(window.location);
    if (target) window.location.replace(target);
    else setChecking(false);
  }, []);
  if (checking) return <main className="setup-page"><div className="auth-card"><p className="muted">Loading…</p></div></main>;
  return <main className="setup-page">
    <div className="auth-card">
      <span className="brand-mark">Qlipzagram<span>.</span></span>
      <p className="eyebrow">ERROR 404</p>
      <h1>Page not found</h1>
      <p className="muted">This link is broken or the page has been removed.</p>
      <a className="button" href="/">Go to Home</a>
    </div>
  </main>;
}
