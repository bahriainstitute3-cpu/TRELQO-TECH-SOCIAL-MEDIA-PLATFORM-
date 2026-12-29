'use client';

import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { JobRecord, ProductRecord, ServiceCatalogRecord } from '../lib/types';
import { responsiveImageSizes, responsiveImageSrcSet } from '../lib/media-variants';

type SavedTab = 'posts' | 'reels' | 'products' | 'services' | 'jobs';

type Props = {
  db: SupabaseClient;
  savedProductIds: Set<string>;
  savedServiceIds: Set<string>;
  savedJobIds: Set<string>;
  onToggleSaveProduct: (id: string) => Promise<void>;
  onToggleSaveService: (id: string) => Promise<void>;
  onToggleSaveJob: (id: string) => Promise<void>;
  onNavigate: (path: string) => void;
  postsContent: React.ReactNode;
  reelsContent: React.ReactNode;
};

export function SavedSection({
  db,
  savedProductIds,
  savedServiceIds,
  savedJobIds,
  onToggleSaveProduct,
  onToggleSaveService,
  onToggleSaveJob,
  onNavigate,
  postsContent,
  reelsContent,
}: Props) {
  const [tab, setTab] = useState<SavedTab>('posts');
  const [products, setProducts] = useState<ProductRecord[]>([]);
  const [services, setServices] = useState<ServiceCatalogRecord[]>([]);
  const [jobs, setJobs] = useState<JobRecord[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState('');

  useEffect(() => {
    const pIds = [...savedProductIds];
    const sIds = [...savedServiceIds];
    const jIds = [...savedJobIds];
    let active = true;
    setLoading(true);
    setLoadError('');
    void Promise.all([
      pIds.length ? db.from('products').select('*').eq('review_status', 'approved').in('id', pIds) : Promise.resolve({ data: [], error: null }),
      sIds.length ? db.from('services_catalog').select('*').eq('review_status', 'approved').in('id', sIds) : Promise.resolve({ data: [], error: null }),
      jIds.length ? db.from('jobs').select('*').eq('review_status', 'approved').in('id', jIds) : Promise.resolve({ data: [], error: null }),
    ]).then(([p, s, j]) => {
      if (!active) return;
      const error = p.error ?? s.error ?? j.error;
      if (error) {
        setLoadError(`Saved listings could not be loaded: ${error.message}`);
        return;
      }
      setProducts((p.data ?? []) as ProductRecord[]);
      setServices((s.data ?? []) as ServiceCatalogRecord[]);
      setJobs((j.data ?? []) as JobRecord[]);
    }).catch(error => {
      if (active) setLoadError(`Saved listings could not be loaded: ${error instanceof Error ? error.message : 'Please try again.'}`);
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [db, savedProductIds, savedServiceIds, savedJobIds]);

  return (
    <section className="saved-library">
      <header className="saved-library-heading"><div><p className="eyebrow">YOUR LIBRARY</p><h2>Saved</h2><p className="muted small">Keep posts, reels and opportunities close at hand.</p></div><div className="saved-library-count"><strong>{savedProductIds.size + savedServiceIds.size + savedJobIds.size}</strong><span>saved listings</span></div></header>
      <div className="saved-tabbar" role="tablist" aria-label="Saved categories">
        {([
          ['posts', 'Posts'],
          ['reels', 'Reels'],
          ['products', `Products (${savedProductIds.size})`],
          ['services', `Services (${savedServiceIds.size})`],
          ['jobs', `Jobs (${savedJobIds.size})`],
        ] as [SavedTab, string][]).map(([key, label]) => (
          <button key={key} role="tab" aria-selected={tab === key} className={tab === key ? 'active' : ''} onClick={() => setTab(key)}>
            {label}
          </button>
        ))}
      </div>

      {loading && <div className="saved-loading" role="status"><span className="saved-loading-bar"/><span>Loading your saved listings…</span></div>}
      {loadError && <p className="status-message" role="alert">{loadError}</p>}

      {tab === 'posts' && postsContent}
      {tab === 'reels' && reelsContent}

      {tab === 'products' && (!products.length ? (
        <div className="card empty-state"><span className="empty-icon">▦</span><h2>No saved products</h2><button type="button" className="button button-outline button-small" onClick={() => onNavigate('/marketplace')}>Browse Marketplace</button></div>
      ) : (
        <div className="catalog-grid">
          {products.map(p => (
            <article className="card product-card" key={p.id}>
              <div className="catalog-media">{p.images[0] ? <img src={p.images[0]} srcSet={responsiveImageSrcSet(p.images[0])} sizes={responsiveImageSizes()} alt={p.name} loading="lazy" decoding="async" /> : <span>No image</span>}</div>
              <div className="catalog-body">
                <h3>{p.name}</h3>
                <span className="price-now">Rs {Number(p.discount_price ?? p.price).toLocaleString()}</span>
                <div className="catalog-actions">
                  <button type="button" className="button button-outline button-small grow" onClick={() => onNavigate('/marketplace')}>View</button>
                  <button type="button" className="text-button danger" onClick={() => void onToggleSaveProduct(p.id)}>Unsave</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ))}

      {tab === 'services' && (!services.length ? (
        <div className="card empty-state"><span className="empty-icon">✳</span><h2>No saved services</h2><button type="button" className="button button-outline button-small" onClick={() => onNavigate('/services')}>Browse Services</button></div>
      ) : (
        <div className="catalog-grid">
          {services.map(s => (
            <article className="card service-card" key={s.id}>
              <div className="catalog-body">
                <span className="eyebrow">{s.category}</span>
                <h3>{s.title}</h3>
                <span className="price-now">Rs {Number(s.price).toLocaleString()}</span>
                <div className="catalog-actions">
                  <button type="button" className="button button-outline button-small grow" onClick={() => onNavigate('/services')}>Book</button>
                  <button type="button" className="text-button danger" onClick={() => void onToggleSaveService(s.id)}>Unsave</button>
                </div>
              </div>
            </article>
          ))}
        </div>
      ))}

      {tab === 'jobs' && (!jobs.length ? (
        <div className="card empty-state"><span className="empty-icon">▣</span><h2>No saved jobs</h2><button type="button" className="button button-outline button-small" onClick={() => onNavigate('/jobs')}>Browse Jobs</button></div>
      ) : (
        <div className="listing-grid">
          {jobs.map(j => (
            <article className="card job-card" key={j.id}>
              <span className="eyebrow">{j.company_name} · {j.work_mode}</span>
              <h3>{j.title}</h3>
              <span className="muted small">{j.city}</span>
              <div className="catalog-actions">
                <button type="button" className="button button-outline button-small grow" onClick={() => onNavigate('/jobs')}>Open Jobs</button>
                <button type="button" className="text-button danger" onClick={() => void onToggleSaveJob(j.id)}>Unsave</button>
              </div>
            </article>
          ))}
        </div>
      ))}
    </section>
  );
}
