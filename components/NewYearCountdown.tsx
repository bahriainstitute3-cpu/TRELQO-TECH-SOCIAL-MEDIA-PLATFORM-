'use client';

import { AppForm, FormInput, FormSelect, FormTextarea } from './FormControls';

import { useEffect, useState, type CSSProperties, type FormEvent } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getCountdownParts } from '../lib/new-year-countdown';

export type CountdownTheme = 'midnight' | 'electric' | 'aurora' | 'gold';
export type CountdownSettings = {
  enabled: boolean;
  target_at: string;
  title: string;
  subtitle: string;
  theme: CountdownTheme;
  animations_enabled: boolean;
  show_seconds: boolean;
};

const DEFAULT_SETTINGS: CountdownSettings = {
  enabled: false,
  target_at: '2027-01-01T08:00:00.000Z',
  title: 'New Year 2027',
  subtitle: 'A new year. A new chapter.',
  theme: 'midnight',
  animations_enabled: true,
  show_seconds: true,
};

function CountdownView({ settings, forceShow = false, preview = false }: { settings: CountdownSettings; forceShow?: boolean; preview?: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  const visible = forceShow || settings.enabled;
  const parts = getCountdownParts(settings.target_at, now);

  useEffect(() => {
    if (!visible || parts.complete) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [visible, parts.complete, settings.show_seconds, settings.target_at]);

  if (!visible) return null;
  const groups = [
    ['Days', parts.days],
    ['Hours', parts.hours],
    ['Minutes', parts.minutes],
    ...(settings.show_seconds ? [['Seconds', parts.seconds] as [string, number]] : []),
  ] as [string, number][];

  return <section className={`new-year-countdown ${preview ? 'new-year-countdown-preview' : ''} countdown-theme-${settings.theme} ${settings.animations_enabled ? 'countdown-animated' : ''} ${parts.complete ? 'countdown-complete' : ''}`} aria-label={parts.complete ? 'Happy New Year 2027' : `${settings.title} countdown`}>
    {settings.animations_enabled && <div className="countdown-stars" aria-hidden="true">{Array.from({ length: 12 }, (_, index) => <i key={index} style={{ '--i': index } as CSSProperties}/>)}</div>}
    <div className="countdown-copy"><span className="countdown-eyebrow">Qlipzagram · NEW YEAR CELEBRATION</span><h2>{parts.complete ? 'HAPPY NEW YEAR 2027' : settings.title}</h2>{settings.subtitle && <p>{settings.subtitle}</p>}</div>
    {parts.complete ? <div className="countdown-celebration" role="status" aria-live="polite">{settings.animations_enabled && <span aria-hidden="true">✦　✧　🎉　✧　✦</span>}<strong>Here’s to what we create together.</strong></div> : <div className="countdown-units" aria-live="off">{groups.map(([label, value]) => <div className="countdown-unit" key={label}><strong>{String(value).padStart(2, '0')}</strong><span>{label}</span></div>)}</div>}
    <span className="countdown-orbit countdown-orbit-one" aria-hidden="true"/><span className="countdown-orbit countdown-orbit-two" aria-hidden="true"/>
  </section>;
}

export function NewYearCountdownBanner({ db }: { db: SupabaseClient }) {
  const [settings, setSettings] = useState<CountdownSettings | null>(null);
  useEffect(() => {
    let active = true;
    const refresh = async () => {
      const { data, error } = await db.rpc('get_new_year_countdown');
      if (active && !error) setSettings((data as CountdownSettings | null) ?? null);
    };
    const channel = db.channel('new-year-countdown')
      .on('broadcast', { event: 'countdown_updated' }, () => void refresh())
      .subscribe(status => { if (status === 'SUBSCRIBED') void refresh(); });
    return () => { active = false; void db.removeChannel(channel); };
  }, [db]);
  if (!settings?.enabled) return null;
  return <CountdownView settings={settings}/>;
}

function toLocalDateTime(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  const two = (number: number) => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}`;
}

export function NewYearCountdownAdmin({ db }: { db: SupabaseClient }) {
  const [settings, setSettings] = useState<CountdownSettings>(DEFAULT_SETTINGS);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    void db.rpc('admin_get_new_year_countdown').then(({ data, error: loadError }) => {
      if (!active) return;
      if (loadError) setError(`Countdown settings could not load: ${loadError.message}`);
      else {
        const saved = data as Partial<CountdownSettings> | null;
        if (saved) setSettings({ ...DEFAULT_SETTINGS, ...saved, target_at: toLocalDateTime(saved.target_at ?? DEFAULT_SETTINGS.target_at) });
      }
      setLoaded(true);
    });
    return () => { active = false; };
  }, [db]);

  function update<K extends keyof CountdownSettings>(key: K, value: CountdownSettings[K]) {
    setSettings(current => ({ ...current, [key]: value }));
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const target = new Date(settings.target_at);
    if (!settings.target_at || Number.isNaN(target.getTime())) { setError('Choose a valid target date and time.'); return; }
    setBusy(true); setError(''); setMessage('');
    const { data, error: saveError } = await db.rpc('admin_update_new_year_countdown', {
      p_enabled: settings.enabled,
      p_target_at: target.toISOString(),
      p_title: settings.title.trim(),
      p_subtitle: settings.subtitle.trim(),
      p_theme: settings.theme,
      p_animations_enabled: settings.animations_enabled,
      p_show_seconds: settings.show_seconds,
    });
    setBusy(false);
    if (saveError) setError(`Countdown could not be saved: ${saveError.message}`);
    else {
      const saved = data as CountdownSettings;
      setSettings({ ...saved, target_at: toLocalDateTime(saved.target_at) });
      setMessage(settings.enabled ? 'Countdown published. Connected users are being updated now.' : 'Countdown disabled for everyone.');
    }
  }

  return <section className="card stack new-year-admin">
    <header className="profile-section-heading"><div><p className="eyebrow">LIVE EVENT CONTROL</p><h2>New Year Countdown 2027</h2><p className="muted small">Changes are saved in Supabase and broadcast to connected Home feeds.</p></div></header>
    {loaded && <><p className="countdown-admin-preview-label">Preview</p><CountdownView settings={{ ...settings, target_at: settings.target_at ? new Date(settings.target_at).toISOString() : DEFAULT_SETTINGS.target_at, enabled: true }} forceShow preview/></>}
    {error && <p className="status-message" role="alert">{error}</p>}{message && <p className="status-message" role="status">{message}</p>}
    <AppForm className="new-year-admin-form" onSubmit={event => void save(event)}>
      <label className="new-year-toggle"><FormInput type="checkbox" checked={settings.enabled} onChange={event => update('enabled', event.target.checked)}/><span><strong>{settings.enabled ? 'Countdown is live' : 'Countdown is disabled'}</strong><small>Turning this off immediately hides it from Home for everyone.</small></span></label>
      <div className="form-grid two-col"><label className="field-label">Target date and time<FormInput type="datetime-local" value={settings.target_at} onChange={event => update('target_at', event.target.value)} required/></label><label className="field-label">Countdown theme<FormSelect value={settings.theme} onChange={event => update('theme', event.target.value as CountdownTheme)}><option value="midnight">Midnight navy</option><option value="electric">Electric blue</option><option value="aurora">Aurora</option><option value="gold">Elegant gold</option></FormSelect></label><label className="field-label">Event title<FormInput value={settings.title} onChange={event => update('title', event.target.value)} maxLength={100} required/></label><label className="field-label">Subtitle<FormInput value={settings.subtitle} onChange={event => update('subtitle', event.target.value)} maxLength={200}/></label></div>
      <div className="new-year-options"><label><FormInput type="checkbox" checked={settings.animations_enabled} onChange={event => update('animations_enabled', event.target.checked)}/> Enable subtle animation</label><label><FormInput type="checkbox" checked={settings.show_seconds} onChange={event => update('show_seconds', event.target.checked)}/> Show seconds</label></div>
      <div className="row end"><button className="button" disabled={busy || !loaded}>{busy ? 'Saving…' : settings.enabled ? 'Save and publish' : 'Save countdown settings'}</button></div>
    </AppForm>
  </section>;
}
