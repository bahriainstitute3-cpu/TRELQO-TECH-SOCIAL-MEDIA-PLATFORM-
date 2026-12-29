'use client';
import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

type Details = { category: string; profession: string; education: string; interests: string; show_profession: boolean; show_education: boolean; show_interests: boolean };
const blank: Details = { category: '', profession: '', education: '', interests: '', show_profession: false, show_education: false, show_interests: false };
const fields = [['profession', 'Work', 120], ['education', 'Education', 300], ['interests', 'Interests (comma separated)', 300]] as const;

type Basic = { avatar_url: string | null; cover_url: string | null; name: string; username: string; bio: string; location: string; website: string; instagram_url: string; linkedin_url: string; youtube_url: string; links?: string[] };

export function ProfileCompletion({ db, userId, own, profile, onEdit }: { db: SupabaseClient | null; userId: string; own: boolean; profile: Basic; onEdit: (field: string) => void }) {
  const [data, setData] = useState<Details | null>(null);
  useEffect(() => {
    if (!db || !own) { setData(null); return; }
    let live = true;
    const load = () => { void db.from('profile_details').select('*').eq('user_id', userId).maybeSingle().then(({ data: saved, error }) => {
      if (live && !error) setData({ ...blank, ...(saved as Partial<Details> | null) });
    }); };
    setData(null); load();
    const refresh = (event: Event) => { if ((event as CustomEvent<{ userId?: string }>).detail?.userId === userId) load(); };
    window.addEventListener('trelqo:profile-details-saved', refresh);
    return () => { live = false; window.removeEventListener('trelqo:profile-details-saved', refresh); };
  }, [db, userId, own]);
  if (!own || !data) return null;
  const done = [Boolean(profile.avatar_url), Boolean(profile.cover_url), Boolean(profile.name?.trim()), Boolean(profile.username?.trim()), Boolean(profile.bio?.trim()), Boolean(profile.location?.trim()), Boolean(profile.website?.trim() || profile.links?.length), Boolean(data.interests.trim()), Boolean(data.education.trim()), Boolean(data.profession.trim()), Boolean([profile.instagram_url, profile.linkedin_url, profile.youtube_url, ...(profile.links ?? [])].some(value => value?.trim()))];
  const weights = [12, 8, 10, 10, 12, 8, 8, 8, 8, 8, 8];
  const percent = done.reduce((sum, isDone, index) => sum + (isDone ? weights[index] : 0), 0);
  if (percent >= 100) return null;
  return <section className="profile-completion" aria-label="Profile completion">
    <div className="profile-completion-copy"><strong>Profile completion</strong><span>{percent}%</span></div>
    <div className="profile-progress" role="progressbar" aria-label="Profile completion" aria-valuenow={percent} aria-valuemin={0} aria-valuemax={100}><i style={{ width: `${percent}%` }} /></div>
    <p>Add a few more details to complete your profile.</p>
    <button type="button" className="button button-small profile-primary-action" onClick={() => onEdit('name')}>Complete profile</button>
  </section>;
}

export function ProfileDetailsEditor({ db, userId }: { db: SupabaseClient | null; userId: string }) {
  const [data, setData] = useState<Details>(blank);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState('');
  useEffect(() => {
    if (!db) return;
    let live = true;
    void db.from('profile_details').select('*').eq('user_id', userId).maybeSingle().then(({ data: saved, error }) => {
      if (!live) return;
      if (error) setNote('Profile details could not be loaded.');
      else setData({ ...blank, ...(saved as Partial<Details> | null) });
    });
    return () => { live = false; };
  }, [db, userId]);
  const setField = <K extends keyof Details>(key: K, value: Details[K]) => setData(current => ({ ...current, [key]: value }));
  async function save() {
    if (!db) return;
    setBusy(true); setNote('');
    const { error } = await db.from('profile_details').upsert({ ...data, user_id: userId });
    setBusy(false);
    if (error) { setNote(error.message); return; }
    setNote('About details saved.');
    window.dispatchEvent(new CustomEvent('trelqo:profile-details-saved', { detail: { userId } }));
  }
  return <section className="profile-details-editor">
    <div><h3>About</h3><p className="muted small">Add personal details to your profile.</p></div>
    <label className="field-label">Category<FormSelectAbout value={data.category} onChange={value => setField('category', value)} /></label>
    {fields.map(([key, label, max]) => <div key={key}>
      <label className="field-label">{label}<input className="app-form-control" maxLength={max} value={data[key]} onChange={event => setField(key, event.target.value)} /></label>
      <label className="profile-about-check"><input type="checkbox" checked={data[`show_${key}`]} onChange={event => setField(`show_${key}`, event.target.checked)} /> Show publicly</label>
    </div>)}
    <div className="row"><button type="button" className="button button-outline button-small" disabled={busy || !db} onClick={() => void save()}>{busy ? 'Saving…' : 'Save About details'}</button>{note && <small role="status">{note}</small>}</div>
  </section>;
}

function FormSelectAbout({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <select className="app-form-control" value={value} onChange={event => onChange(event.target.value)}>
    <option value="">Not shown</option><option>Personal</option><option>Creator</option><option>Business</option>
  </select>;
}
