'use client';
import { useCallback, useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { LocationButton } from './LocationButton';
import { whatsappChatUrl } from '../../../lib/whatsapp';
import { removeCatalogMedia, uploadCatalogMedia } from '../../../lib/catalog-media';

type Row = Record<string, any>;
// [column, label, type or choices]
type Field = [string, string, (string | string[])?];
const config: Record<string, { heading: string; title: string; folder?: string; fields: Field[] }> = {
  products: { heading: 'My products', title: 'name', folder: 'products', fields: [['name', 'Title'], ['category', 'Category'], ['subcategory', 'Subcategory'], ['description', 'Description', 'area'], ['price', 'Price', 'number'], ['discount_price', 'Discount price', 'number'], ['stock_quantity', 'Stock quantity', 'number'], ['condition', 'Condition', ['new', 'used', 'refurbished']], ['availability_status', 'Availability', ['in_stock', 'out_of_stock', 'pre_order', 'discontinued']], ['delivery_charges', 'Delivery charges', 'number'], ['location', 'Location'], ['return_policy', 'Return policy'], ['whatsapp_phone', 'WhatsApp number (required)'], ['brand', 'Brand'], ['sku', 'SKU'], ['sizes', 'Sizes (comma separated)', 'list'], ['colors', 'Colors (comma separated)', 'list'], ['pickup_available', 'Pickup available', ['no', 'yes']]] },
  services_catalog: { heading: 'My services', title: 'title', folder: 'services', fields: [['title', 'Title'], ['category', 'Category'], ['description', 'Description', 'area'], ['price', 'Price', 'number'], ['pricing_type', 'Pricing type', ['fixed', 'hourly', 'daily', 'custom']], ['city', 'City'], ['location', 'Coverage area'], ['whatsapp_phone', 'WhatsApp number (required)'], ['delivery_method', 'Delivery', ['onsite', 'remote', 'both']], ['availability_status', 'Availability', ['available', 'busy', 'unavailable']], ['requirements', 'Requirements', 'area'], ['terms', 'Terms', 'area'], ['duration_minutes', 'Duration in minutes (15 or more)', 'number'], ['available_dates', 'Available days (comma separated)', 'list'], ['available_times', 'Working hours (comma separated)', 'list'], ['experience', 'Experience'], ['skills', 'Skills'], ['portfolio_url', 'Portfolio link']] },
  jobs: { heading: 'My jobs', title: 'title', fields: [['title', 'Job title'], ['company_name', 'Company name'], ['category', 'Category'], ['description', 'Description', 'area'], ['responsibilities', 'Responsibilities', 'area'], ['required_skills', 'Skills (comma separated)', 'list'], ['employment_type', 'Employment type', ['full_time', 'part_time', 'contract', 'internship', 'freelance']], ['work_mode', 'Workplace', ['remote', 'onsite', 'hybrid']], ['experience_level', 'Experience'], ['education_level', 'Education'], ['salary_min', 'Minimum salary', 'number'], ['salary_max', 'Maximum salary', 'number'], ['salary_currency', 'Currency'], ['city', 'City'], ['application_deadline', 'Deadline', 'date'], ['whatsapp_phone', 'WhatsApp number (required)'], ['status', 'Status', ['open', 'closed', 'draft']], ['vacancies', 'Vacancies', 'number'], ['location', 'Office address'], ['contact_email', 'Contact email (public)']] },
};
const SIZE = 10;
// Form sections: [heading, first field of the section]
const groups: Record<string, [string, string][]> = {
  products: [['Product details', 'name'], ['Price and stock', 'price'], ['Delivery and pickup', 'delivery_charges'], ['Options', 'brand']],
  services_catalog: [['Service details', 'title'], ['Pricing', 'price'], ['Where and when', 'city'], ['Terms', 'requirements'], ['Time and experience', 'duration_minutes']],
  jobs: [['Job details', 'title'], ['Role and requirements', 'responsibilities'], ['Salary and location', 'salary_min'], ['WhatsApp contact', 'whatsapp_phone'], ['Publishing', 'status']],
};
// The database rejects shorter or smaller values.
const minLength: Record<string, number> = { name: 2, title: 3, company_name: 2, description: 1, whatsapp_phone: 10 };

export function Listings({ db, table, uid, business, notify }: { db: SupabaseClient; table: string; uid: string; business: string; notify: (m: string) => void }) {
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const { heading, title, folder, fields } = config[table];
  const [rows, setRows] = useState<Row[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(0);
  const [search, setSearch] = useState('');
  const [review, setReview] = useState('');
  const [form, setForm] = useState<Row | null>(null);
  const [files, setFiles] = useState<File[]>([]);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    let q = db.from(table).select('*', { count: 'exact' }).eq('owner', uid);
    if (search) q = q.ilike(title, `%${search}%`);
    if (review) q = q.eq('review_status', review);
    const res = await q.order('created_at', { ascending: false }).range(page * SIZE, page * SIZE + SIZE - 1);
    setLoading(false);
    if (res.error) return notify(res.error.message);
    setRows(res.data); setCount(res.count ?? 0);
  }, [db, table, uid, title, search, review, page, notify]);
  useEffect(() => { void load(); }, [load]);

  function open(row: Row) { setForm(table === 'jobs' && !row.id ? { company_name: business } : { ...row }); setFiles([]); setError(''); notify(''); }

  async function save() {
    if (!form) return;
    const values: Row = {};
    for (const [key, label, type] of fields) {
      let v = form[key] ?? (Array.isArray(type) ? type[0] : '');
      if (type === 'number') {
        if (v === '') { if (key === 'price') return setError('Price is required.'); v = key === 'discount_price' || key.startsWith('salary_m') ? null : key === 'duration_minutes' ? 60 : key === 'vacancies' ? 1 : 0; }
        else v = Number(v);
      }
      if (type === 'list') v = String(v).split(',').map(s => s.trim()).filter(Boolean);
      if (minLength[key]) { v = String(v).trim(); if (v.length < minLength[key]) return setError(minLength[key] > 1 ? `${label} needs at least ${minLength[key]} characters.` : `${label} is required.`); }
      if (type === 'number' && v !== null && !(v >= (key === 'duration_minutes' ? 15 : key === 'vacancies' ? 1 : 0))) return setError(`${label} is too low.`);
      if (key === 'whatsapp_phone' && !whatsappChatUrl(v, '')) return setError('Enter a valid WhatsApp number, for example 03001234567.');
      values[key] = v;
    }
    if (values.discount_price > values.price) return setError('Discount price cannot be higher than the price.');
    if (values.salary_min !== null && values.salary_max !== null && values.salary_min > values.salary_max) return setError('Minimum salary cannot be higher than maximum salary.');
    setError(''); setBusy(true);
    let paths: string[] = [];
    try {
      if (folder) {
        const kept: string[] = form.images ?? [];
        if (kept.length + files.length > 6) throw new Error('Use at most 6 images.');
        if (files.some(f => !f.type.startsWith('image/') || f.size > 5 * 1024 * 1024)) throw new Error('Each image must be under 5 MB.');
        const up = await uploadCatalogMedia(db, files, folder, uid);
        paths = up.paths;
        values.images = [...kept, ...up.urls];
      }
      const res = form.id
        ? await db.from(table).update(values).eq('id', form.id).eq('owner', uid).select('id')
        : await db.from(table).insert({ ...values, owner: uid }).select('id');
      if (res.error) throw res.error;
      if (!res.data.length) throw new Error('You cannot change this listing.');
      setForm(null); notify('Saved. Changes may need admin approval.'); await load();
    } catch (e: any) {
      await removeCatalogMedia(db, paths);
      setError(e.message ?? 'Could not save.');
    }
    setBusy(false);
  }

  async function remove(id: string) {
    if (!window.confirm('Delete this listing permanently?')) return;
    const res = await db.from(table).delete().eq('id', id).eq('owner', uid).select('id');
    notify(res.error?.message ?? (res.data?.length ? 'Listing deleted.' : 'You cannot delete this listing.'));
    await load();
  }

  return <section>
    <div className="row"><h2>{heading} ({count})</h2><button className="main" onClick={() => open({})}>Add new</button></div>
    {form && <div className="editor">
      <h3>{form.id ? 'Edit listing' : 'New listing'}</h3>
      {groups[table].map(([name, first], g) => {
        const from = fields.findIndex(f => f[0] === first);
        const next = groups[table][g + 1];
        const to = next ? fields.findIndex(f => f[0] === next[1]) : fields.length;
        return <fieldset key={name}><legend>{name}</legend>
          {fields.slice(from, to).map(([key, label, type]) => <label key={key} className={type === 'area' ? 'wide' : ''}>{label}
            {Array.isArray(type) ? <select value={form[key] ?? type[0]} onChange={e => setForm({ ...form, [key]: e.target.value })}>{type.map(o => <option key={o} value={o}>{o.replaceAll('_', ' ')}</option>)}</select>
              : type === 'area' ? <textarea maxLength={4000} value={form[key] ?? ''} onChange={e => setForm({ ...form, [key]: e.target.value })} />
              : <input type={type === 'number' || type === 'date' ? type : 'text'} min={0} maxLength={key === 'company_name' ? 120 : 140 * (key === 'name' || key === 'title' ? 1 : 4)} value={form[key] ?? ''} onChange={e => setForm({ ...form, [key]: e.target.value })} />}
          </label>)}
        </fieldset>;
      })}
      <div><LocationButton onPlace={p => setForm(f => f && ({ ...f, location: p.address, ...(table !== 'products' && p.city ? { city: p.city } : {}) }))} /><small>The address is shown publicly on your listing.</small></div>
      {folder && <label>Images (up to 6)<input type="file" accept="image/*" multiple onChange={e => setFiles(Array.from(e.target.files ?? []))} /></label>}
      <div className="row">{(form.images ?? []).map((src: string) => <button key={src} onClick={() => setForm({ ...form, images: form.images.filter((s: string) => s !== src) })}><img src={src} alt="" width={64} /> Remove</button>)}</div>
      {files.length > 0 && <p>{files.length} new image(s) selected</p>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row"><button onClick={() => setForm(null)}>Cancel</button><button className="main" disabled={busy} onClick={save}>{busy ? 'Saving…' : 'Save listing'}</button></div>
    </div>}
    <input aria-label="Search" placeholder="Search by title" value={search} onChange={e => { setSearch(e.target.value); setPage(0); }} />
    <select aria-label="Approval filter" value={review} onChange={e => { setReview(e.target.value); setPage(0); }}><option value="">All approvals</option><option>approved</option><option>pending</option><option>rejected</option></select>
    {loading ? <p>Loading listings…</p> : !rows.length && <p className="empty">No listings found. Use “Add new” to create one.</p>}
    {rows.map(r => <div className="item" key={r.id}><span className="info">{r.images?.[0] ? <img src={r.images[0]} alt="" /> : <i />}<span><b>{r[title]}</b><small>{table === 'jobs' ? r.company_name : `Price ${r.price}`}</small><em className={r.review_status}>{r.review_status}</em> {r.rejection_reason}</span></span><span><button onClick={() => open(r)}>Edit</button> <button onClick={() => remove(r.id)}>Delete</button></span></div>)}
    <div className="row"><button disabled={!page} onClick={() => setPage(page - 1)}>Previous</button><span>Page {page + 1} of {Math.max(1, Math.ceil(count / SIZE))}</span><button disabled={(page + 1) * SIZE >= count} onClick={() => setPage(page + 1)}>Next</button></div>
  </section>;
}