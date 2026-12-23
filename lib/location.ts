import { COUNTRIES, DEFAULT_COUNTRY } from './countries.ts';

const CITY_STORAGE_KEY = 'trelqo-selected-city';
const COUNTRY_STORAGE_KEY = 'trelqo-selected-country';

export type UserLocation = { city: string; country: string };

export function describeGeolocationError(error: Pick<GeolocationPositionError, 'code'>): string {
  if (error.code === 1) return 'Location permission is blocked. In Chrome, open the site controls beside the address bar → Site settings → Location → Allow, then retry. You can also enter your city manually.';
  if (error.code === 2) return 'Your device could not determine a location. Turn on device location services, check your connection, and retry; manual city entry is available.';
  if (error.code === 3) return 'Location lookup timed out. Check your connection and retry, or enter your city manually.';
  return 'Could not read your location. Check browser and device location settings, then retry or enter your city manually.';
}

export function readStoredCity(): string {
  try {
    return localStorage.getItem(CITY_STORAGE_KEY) ?? '';
  } catch {
    return '';
  }
}

export function writeStoredCity(city: string) {
  try {
    if (city) localStorage.setItem(CITY_STORAGE_KEY, city);
    else localStorage.removeItem(CITY_STORAGE_KEY);
  } catch {
    // ignore storage errors
  }
}

export function readStoredCountry(): string {
  try {
    return localStorage.getItem(COUNTRY_STORAGE_KEY) || DEFAULT_COUNTRY;
  } catch {
    return DEFAULT_COUNTRY;
  }
}

export function writeStoredLocation(location: UserLocation) {
  writeStoredCity(location.city);
  try {
    localStorage.setItem(COUNTRY_STORAGE_KEY, location.country);
  } catch {
    // ignore storage errors
  }
}

/**
 * Consent-based city detection. Coordinates stay strictly in browser memory for
 * the reverse-geocoding lookup and are NEVER persisted or exposed publicly.
 */
export async function detectUserLocation(): Promise<UserLocation> {
  if (typeof navigator === 'undefined' || !navigator.geolocation) {
    throw new Error('This browser does not provide location access. Use HTTPS or localhost in a supported browser, or enter your city manually.');
  }

  const position = await new Promise<GeolocationPosition>((resolve, reject) => {
    navigator.geolocation.getCurrentPosition(resolve, reject, {
      enableHighAccuracy: false,
      timeout: 20000,
      maximumAge: 60000,
    });
  }).catch(error => {
    if (error && typeof error === 'object' && 'code' in error) {
      throw new Error(describeGeolocationError(error as GeolocationPositionError));
    }
    throw new Error('Could not read your location. Check browser and device location settings, then retry or enter your city manually.');
  });

  const { latitude, longitude } = position.coords;

  // Resolve a city and country name from the user's consented location.
  const controller = new AbortController();
  const timeout = window.setTimeout(() => controller.abort(), 12000);
  let response: Response;
  try {
    response = await fetch(
      `https://api.bigdatacloud.net/data/reverse-geocode-client?latitude=${encodeURIComponent(latitude)}&longitude=${encodeURIComponent(longitude)}&localityLanguage=en`,
      { headers: { Accept: 'application/json' }, signal: controller.signal },
    );
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Location was found, but city lookup timed out. Please retry or enter your city manually.');
    throw new Error('Location was found, but city lookup could not connect. Check your internet connection and retry, or enter your city manually.');
  } finally {
    window.clearTimeout(timeout);
  }
  if (!response.ok) {
    throw new Error(`Location was found, but city lookup failed (${response.status}). Please retry or enter your city manually.`);
  }
  const data = (await response.json()) as {
    city?: string;
    locality?: string;
    principalSubdivision?: string;
    countryName?: string;
    countryCode?: string;
  };
  const resolved = (data.city || data.locality || data.principalSubdivision || '').trim();
  if (!resolved) {
    throw new Error('City could not be determined. Please select your city manually.');
  }
  const countryCode = (data.countryCode ?? '').toUpperCase();
  const country = COUNTRIES.find(item => item.code === countryCode)?.name
    ?? ((data.countryName ?? '').trim() || DEFAULT_COUNTRY);
  return { city: resolved, country };
}

export async function detectUserCity(): Promise<string> {
  return (await detectUserLocation()).city;
}

export function sortByCityFirst<T extends { city: string }>(items: T[], userCity: string): T[] {
  const target = userCity.trim().toLowerCase();
  if (!target) return items;
  return [...items].sort((left, right) => {
    const lMatch = left.city.trim().toLowerCase() === target ? 1 : 0;
    const rMatch = right.city.trim().toLowerCase() === target ? 1 : 0;
    return rMatch - lMatch;
  });
}
