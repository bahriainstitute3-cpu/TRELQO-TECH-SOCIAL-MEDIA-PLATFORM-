'use client';
import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { PROFILE_LINK_TITLE_MAX, toSafeUrl, type ProfileLink } from '../lib/profile-links';

const shortUrl = (url: string) => url.replace(/^https?:\/\/(www\.)?/i, '').replace(/\/$/, '');

const LinkIcon = () => <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" aria-hidden="true"><path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7" /><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7" /></svg>;

export function ProfileLinksView({ links }: { links: ProfileLink[] }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close);
    return () => window.removeEventListener('keydown', close);
  }, [open]);
  if (!links.length) return null;
  const first = links[0];
  const label = first.title || shortUrl(first.url);
  if (links.length === 1) return <a className="tt-link" href={first.url} target="_blank" rel="noopener noreferrer"><LinkIcon /><span>{label}</span></a>;
  return <>
    <button type="button" className="tt-link" aria-haspopup="dialog" onClick={() => setOpen(true)}><LinkIcon /><span>{label}</span><b>and {links.length - 1} more</b></button>
    {open && createPortal(<div className="tt-sheet-backdrop" onClick={() => setOpen(false)}>
      <div className="tt-sheet" role="dialog" aria-modal="true" aria-label="Links" onClick={event => event.stopPropagation()}>
        <header><strong>Links</strong><button type="button" aria-label="Close" autoFocus onClick={() => setOpen(false)}>✕</button></header>
        {links.map((link, index) => <a key={`${index}-${link.url}`} href={link.url} target="_blank" rel="noopener noreferrer">
          <i><LinkIcon /></i><span><strong>{link.title || shortUrl(link.url)}</strong><small>{shortUrl(link.url)}</small></span>
        </a>)}
      </div>
    </div>, document.body)}
  </>;
}

/** Fields are read by the surrounding profile form as link_url / link_title. */
export function ProfileLinksEditor({ initial, limit }: { initial: ProfileLink[]; limit: number }) {
  const [rows, setRows] = useState(() => (initial.length ? initial : [{ url: '', title: '' }]).map((link, key) => ({ ...link, key })));
  const update = (key: number, field: 'url' | 'title', value: string) => setRows(current => current.map(row => row.key === key ? { ...row, [field]: value } : row));
  const remove = (key: number) => setRows(current => current.length === 1 ? [{ url: '', title: '', key: key + 1 }] : current.filter(row => row.key !== key));
  return <fieldset className="tt-link-editor">
    <legend>Links ({rows.length}/{limit})</legend>
    <p className="muted small">{limit === 1 ? 'You can add 1 link. Verified accounts can add up to 5.' : `You can add up to ${limit} links.`}</p>
    {rows.length > limit && <p className="small tt-link-warning" role="alert">Remove {rows.length - limit} link(s) before saving.</p>}
    {rows.map((row, index) => <div className="tt-link-row" key={row.key}>
      <input className="app-form-control" name="link_title" aria-label={`Link ${index + 1} title`} placeholder="Title (e.g. My shop)" maxLength={PROFILE_LINK_TITLE_MAX} value={row.title} onChange={event => update(row.key, 'title', event.target.value)} />
      <input className="app-form-control" name="link_url" aria-label={`Link ${index + 1} URL`} placeholder="https://example.com" inputMode="url" autoCapitalize="none" value={row.url} aria-invalid={Boolean(row.url.trim()) && !toSafeUrl(row.url)} onChange={event => update(row.key, 'url', event.target.value)} />
      <button type="button" className="text-button danger" onClick={() => remove(row.key)}>Remove</button>
    </div>)}
    {rows.length < limit && <button type="button" className="button button-outline button-small" onClick={() => setRows(current => [...current, { url: '', title: '', key: Math.max(...current.map(row => row.key)) + 1 }])}>＋ Add link</button>}
  </fieldset>;
}
