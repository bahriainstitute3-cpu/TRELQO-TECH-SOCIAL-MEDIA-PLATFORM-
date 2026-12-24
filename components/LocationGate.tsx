'use client';

import { PAKISTAN_CITIES } from '../lib/types';
import { COUNTRIES, DEFAULT_COUNTRY } from '../lib/countries';
import { Button } from './Button';

type Props = {
  city: string;
  country: string;
  detecting: boolean;
  onCityChange: (city: string) => void;
  onCountryChange: (country: string) => void;
  onDetect: () => void;
  kind: 'marketplace' | 'services';
};

export function LocationGate({ city, country, detecting, onCityChange, onCountryChange, onDetect, kind }: Props) {
  return (
    <div className="card location-required stack">
      <span className="location-required-icon" aria-hidden="true">📍</span>
      <h2>Set your location first</h2>
      <p className="muted">Choose your city to see {kind === 'marketplace' ? 'in-stock products and delivery charges' : 'available local and online services'} for your area.</p>
      <div className="row location-required-actions">
        <label className="field-label">Country
          <select value={country || DEFAULT_COUNTRY} onChange={event => onCountryChange(event.target.value)}>
            {COUNTRIES.map(item => <option key={item.code} value={item.name}>{item.name}</option>)}
          </select>
        </label>
        <label className="field-label">Your city
          <input value={city} onChange={event => onCityChange(event.target.value)} placeholder="City or locality" maxLength={80} />
        </label>
        <Button type="button" variant="outline" loading={detecting} onClick={onDetect}>
          {detecting ? 'Detecting…' : 'Use my location'}
        </Button>
      </div>
      <small className="muted">Press “Use my location” and choose Allow in your browser prompt. If it was blocked earlier, open the site controls beside the address bar → Site settings → Location → Allow, then retry. You can always choose a country and enter a city manually. Only city and country are saved; exact coordinates are not stored.</small>
    </div>
  );
}
