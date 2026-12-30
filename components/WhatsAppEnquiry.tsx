'use client';

import { AppForm, FormInput, FormSelect, FormTextarea } from './FormControls';

import { FormEvent, useState } from 'react';
import { whatsappChatUrl } from '../lib/whatsapp';

type Props = {
  phone: string;
  title: string;
  city: string;
  price: string;
  delivery?: string;
};

export function WhatsAppEnquiry({ phone, title, city, price, delivery }: Props) {
  const [message, setMessage] = useState('Hi, I’m interested. Is this still available?');
  const [mapLink, setMapLink] = useState('');
  const [locationBusy, setLocationBusy] = useState(false);
  const [error, setError] = useState('');

  async function attachCurrentLocation() {
    setError('');
    if (!navigator.geolocation) {
      setError('Location is not supported by this browser.');
      return;
    }
    setLocationBusy(true);
    navigator.geolocation.getCurrentPosition(position => {
      const { latitude, longitude } = position.coords;
      setMapLink(`https://maps.google.com/?q=${latitude},${longitude}`);
      setLocationBusy(false);
    }, () => {
      setError('Location permission was denied or unavailable. You can still send the message without a location.');
      setLocationBusy(false);
    }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 60000 });
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError('');
    const parts = [
      `Hi, I’m contacting you about: ${title}`,
      `Listed price: ${price}`,
      ...(delivery ? [`Delivery charge: ${delivery}`] : []),
      `City: ${city}`,
      '',
      message.trim(),
      ...(mapLink ? ['', `My current map pin (shared with my permission): ${mapLink}`] : []),
    ];
    const url = whatsappChatUrl(phone, parts.join('\n'));
    if (!url) {
      setError('This listing does not have a valid WhatsApp number yet. Please contact the seller through Qlipzagram.');
      return;
    }
    window.open(url, '_blank', 'noopener,noreferrer');
  }

  return (
    <AppForm className="stack whatsapp-enquiry" onSubmit={submit}>
      <h3>Message the seller on WhatsApp</h3>
      <label className="field-label">Your message
        <FormTextarea value={message} onChange={event => setMessage(event.target.value)} required maxLength={800} rows={3} />
      </label>
      <div className="row whatsapp-location-row">
        <button type="button" className="button button-outline button-small" onClick={() => void attachCurrentLocation()} disabled={locationBusy}>
          {locationBusy ? 'Getting location…' : mapLink ? 'Refresh current location' : 'Attach current location'}
        </button>
        {mapLink && <span className="muted small">Map pin ready</span>}
      </div>
      <small className="muted">Your location is only added after you request it. WhatsApp opens with a map pin; tap Send there. To share continuous live location, use WhatsApp’s Share live location control.</small>
      {error && <p className="status-message" role="alert">{error}</p>}
      <button className="button self-start" type="submit">Continue to WhatsApp</button>
    </AppForm>
  );
}
