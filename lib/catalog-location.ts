export function normalizeLocationLabel(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value.trim().normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
}

export function matchesExactCatalogLocation(
  item: { city?: unknown; country?: unknown },
  selectedCity: string,
  selectedCountry: string,
): boolean {
  const city = normalizeLocationLabel(selectedCity);
  const country = normalizeLocationLabel(selectedCountry);
  return Boolean(city && country
    && normalizeLocationLabel(item.city) === city
    && normalizeLocationLabel(item.country) === country);
}
