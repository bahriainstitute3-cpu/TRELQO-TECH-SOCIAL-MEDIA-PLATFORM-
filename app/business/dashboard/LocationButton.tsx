'use client';
import { useState } from 'react';

export type Place = { address: string; city: string; state: string; country: string; map_link: string };

export function LocationButton({ onPlace }: { onPlace: (place: Place) => void }) {
  const [note, setNote] = useState('');
  function detect() {
    if (!navigator.geolocation) return setNote('This browser cannot share location.');
    setNote('Finding your location…');
    navigator.geolocation.getCurrentPosition(async ({ coords }) => {
      const { latitude, longitude, accuracy } = coords;
      const place: Place = { address: `${latitude.toFixed(6)}, ${longitude.toFixed(6)}`, city: '', state: '', country: '', map_link: `https://maps.google.com/?q=${latitude},${longitude}` };
      try {
        const res = await fetch(`https://nominatim.openstreetmap.org/reverse?format=jsonv2&accept-language=en&lat=${latitude}&lon=${longitude}`);
        if (!res.ok) throw new Error();
        const json = await res.json();
        const a = json.address ?? {};
        Object.assign(place, { address: json.display_name ?? place.address, city: a.city ?? a.town ?? a.village ?? '', state: a.state ?? '', country: a.country ?? '' });
        setNote(`Location added (accurate to about ${Math.round(accuracy)} m). Please check the address. © OpenStreetMap contributors`);
      } catch { setNote('Address lookup failed, so only the map position was added.'); }
      onPlace(place);
    }, error => setNote(error.code === 1 ? 'Allow location access in your browser, then try again.' : 'Could not get your location. Try again.'), { enableHighAccuracy: true, timeout: 15000 });
  }
  return <div><button type="button" className="main" onClick={detect}>Use my live location</button>{note && <p role="status">{note}</p>}</div>;
}
