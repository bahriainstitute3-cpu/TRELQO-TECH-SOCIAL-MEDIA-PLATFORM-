export const MAX_SECONDS = 180;
export const MIN_CLIP = 0.1;
export const MAX_FILE_BYTES = 50 * 1024 * 1024;

export type AssetKind = 'video' | 'image' | 'audio';
export type Asset = { id: string; kind: AssetKind; name: string; type: string; size: number; duration: number; width: number; height: number };
export type Clip = { id: string; assetId: string; in: number; out: number; volume: number };
export type Overlay = { id: string; type: 'text' | 'sticker'; text: string; x: number; y: number; size: number; color: string; start: number; end: number };
export type Voiceover = { id: string; assetId: string; start: number; duration: number; volume: number };
export type Project = {
  version: 1;
  mode: 'video' | 'photo';
  assets: Asset[];
  clips: Clip[];
  photoAssetId: string | null;
  overlays: Overlay[];
  filter: FilterName;
  brightness: number; contrast: number; saturation: number;
  fit: 'cover' | 'contain';
  rotate: 0 | 90 | 180 | 270;
  zoom: number; panX: number; panY: number;
  music: { assetId: string; volume: number } | null;
  originalVolume: number;
  voiceovers: Voiceover[];
  caption: string;
  visibility: 'public' | 'private' | 'only_me';
  allowDownload?: boolean;
};
export type FilterName = 'none' | 'mono' | 'sepia' | 'warm' | 'cool' | 'vivid';

export function emptyProject(): Project {
  return {
    version: 1, mode: 'video', assets: [], clips: [], photoAssetId: null, overlays: [],
    filter: 'none', brightness: 0, contrast: 1, saturation: 1, fit: 'contain', rotate: 0, zoom: 1, panX: 0, panY: 0,
    music: null, originalVolume: 1, voiceovers: [], caption: '', visibility: 'public',
  };
}

export const clipLength = (clip: Clip) => clip.out - clip.in;
export const totalDuration = (clips: Clip[]) => clips.reduce((sum, clip) => sum + clipLength(clip), 0);

export type Placed = { clip: Clip; start: number; end: number };
export function placeClips(clips: Clip[]): Placed[] {
  let at = 0;
  return clips.map(clip => {
    const placed = { clip, start: at, end: at + clipLength(clip) };
    at = placed.end;
    return placed;
  });
}

/** Maps a timeline time to the clip playing then and the time inside its source file. */
export function sourceAt(clips: Clip[], time: number): (Placed & { sourceTime: number }) | null {
  const placed = placeClips(clips);
  const hit = placed.find(item => time >= item.start && time < item.end) ?? (time >= 0 ? placed[placed.length - 1] : undefined);
  if (!hit) return null;
  return { ...hit, sourceTime: Math.min(hit.clip.out, hit.clip.in + Math.max(0, time - hit.start)) };
}

export function trimClip(clips: Clip[], id: string, inTime: number, outTime: number, sourceDuration: number): Clip[] {
  return clips.map(clip => {
    if (clip.id !== id) return clip;
    const start = Math.min(Math.max(0, inTime), sourceDuration - MIN_CLIP);
    const end = Math.max(start + MIN_CLIP, Math.min(sourceDuration, outTime));
    return { ...clip, in: start, out: end };
  });
}

export function splitAt(clips: Clip[], time: number, newId: () => string): Clip[] {
  const hit = sourceAt(clips, time);
  if (!hit || hit.sourceTime - hit.clip.in < MIN_CLIP || hit.clip.out - hit.sourceTime < MIN_CLIP) return clips;
  return clips.flatMap(clip => clip.id === hit.clip.id
    ? [{ ...clip, out: hit.sourceTime }, { ...clip, id: newId(), in: hit.sourceTime }]
    : [clip]);
}

/** Two neighbouring pieces can be rejoined into one clip only if they are continuous in the same file. */
export function canMerge(a: Clip | undefined, b: Clip | undefined) {
  return Boolean(a && b && a.assetId === b.assetId && Math.abs(a.out - b.in) < 0.001);
}

export function mergeWithNext(clips: Clip[], id: string): Clip[] {
  const index = clips.findIndex(clip => clip.id === id);
  if (index < 0 || !canMerge(clips[index], clips[index + 1])) return clips;
  return [...clips.slice(0, index), { ...clips[index], out: clips[index + 1].out }, ...clips.slice(index + 2)];
}

export function moveClip(clips: Clip[], id: string, delta: -1 | 1): Clip[] {
  const from = clips.findIndex(clip => clip.id === id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= clips.length) return clips;
  const next = [...clips];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** Keeps the exported file under the storage bucket limit (50 MB). */
export function videoBitrate(seconds: number) {
  const budgetBits = 40 * 1024 * 1024 * 8;
  return Math.round(Math.min(3_500_000, Math.max(600_000, budgetBits / Math.max(1, seconds) - 128_000)));
}
