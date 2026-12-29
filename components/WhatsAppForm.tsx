'use client';

import { useState } from 'react';
import { AppForm, FormInput, FormTextarea } from './FormControls';
import { whatsappChatUrl } from '../lib/whatsapp-url';
import './WhatsAppForm.css';

type Props = {
  kind: 'service' | 'product' | 'job';
  phone: string;
  title: string;
  onNotify: (msg: string) => void;
};

export function WhatsAppForm({ kind, phone, title, onNotify }: Props) {
  const [location, setLocation] = useState('');
  const [locating, setLocating] = useState(false);

  if (!phone) return <p className="muted small">No WhatsApp number has been added yet.</p>;

  function addLocation() {
    if (!navigator.geolocation) { onNotify('Location is not supported in this browser.'); return; }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => { setLocation('https://maps.google.com/?q=' + coords.latitude + ',' + coords.longitude); setLocating(false); },
      () => { onNotify('Could not get your location. Allow location permission and try again.'); setLocating(false); },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  return (
    <AppForm className="stack wa-form" onSubmit={event => {
      event.preventDefault();
      const fd = new FormData(event.currentTarget);
      const value = (key: string) => String(fd.get(key) ?? '').trim();
      const message = [
        (kind === 'job' ? 'Job application: ' : kind === 'product' ? 'Product: ' : 'Service: ') + title,
        'Name: ' + value('name'),
        'Contact: ' + value('contact'),
        value('email') ? 'Email: ' + value('email') : '',
        (kind === 'job' ? 'Experience: ' : 'Details: ') + value('details'),
        location ? 'My location: ' + location : '',
      ].filter(Boolean).join('\n');
      const url = whatsappChatUrl(phone, message);
      if (url) window.open(url, '_blank', 'noopener,noreferrer');
      else onNotify('The WhatsApp number is not valid.');
    }}>
      <h3>{kind === 'job' ? 'Apply on WhatsApp' : 'Send your request'}</h3>
      <label className="field-label">Name<FormInput name="name" required minLength={2} maxLength={80} /></label>
      <label className="field-label">Contact number<FormInput name="contact" type="tel" required minLength={7} maxLength={20} /></label>
      {kind !== 'product' && <label className="field-label">Email<FormInput name="email" type="email" required maxLength={120} /></label>}
      <label className="field-label">{kind === 'job' ? 'Your experience and skills' : kind === 'product' ? 'Message' : 'What work do you need?'}<FormTextarea name="details" required rows={4} maxLength={1000} /></label>
      {kind === 'product' && <>
        <button type="button" className="button button-outline self-start" disabled={locating} onClick={addLocation}>{locating ? 'Getting location…' : location ? 'Location added ✓' : 'Add my live location'}</button>
        {location && <button type="button" className="text-button self-start" onClick={() => setLocation('')}>Remove location</button>}
      </>}
      <button className="button self-start">Send on WhatsApp</button>
    </AppForm>
  );
}
