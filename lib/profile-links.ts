// Each entry in profiles.links is stored as "<url> <optional title>".
export type ProfileLink = { url: string; title: string };
export const PROFILE_LINK_TITLE_MAX = 40;

type LinkSource = { links?: string[] | null; website?: string | null; instagram_url?: string | null; linkedin_url?: string | null; youtube_url?: string | null; verification_badge?: string | null };

export const profileLinkLimit = (profile?: LinkSource | null) => (profile?.verification_badge ? 5 : 1);

export function toSafeUrl(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || /\s/.test(trimmed)) return null;
  try {
    const url = new URL(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
    return (url.protocol === 'http:' || url.protocol === 'https:') && url.hostname.includes('.') && !url.username && !url.password ? url.href : null;
  } catch {
    return null;
  }
}

export const serializeProfileLink = ({ url, title }: ProfileLink) => {
  const clean = title.replace(/\s+/g, ' ').trim().slice(0, PROFILE_LINK_TITLE_MAX);
  return clean ? `${url} ${clean}` : url;
};

/** All saved links, including ones kept in the older single-purpose columns. */
export function readProfileLinks(profile?: LinkSource | null): ProfileLink[] {
  if (!profile) return [];
  const legacy: ProfileLink[] = ([
    [profile.website, 'Website'], [profile.instagram_url, 'Instagram'],
    [profile.linkedin_url, 'LinkedIn'], [profile.youtube_url, 'YouTube'],
  ] as const).map(([url, title]) => ({ url: url ?? '', title }));
  const listed = (profile.links ?? []).map(entry => {
    const space = entry.indexOf(' ');
    return space < 0 ? { url: entry, title: '' } : { url: entry.slice(0, space), title: entry.slice(space + 1) };
  });
  return [...listed, ...legacy].flatMap(link => {
    const url = toSafeUrl(link.url);
    return url ? [{ url, title: link.title }] : [];
  });
}
