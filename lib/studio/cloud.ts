import type { SupabaseClient } from '@supabase/supabase-js';
import type { Blobs, Exported } from './media';
import type { Project } from './timeline';

export const DRAFT_BUCKET = 'studio-drafts';
export type Target = 'post' | 'reel' | 'story';
export type Upload = (bucket: 'posts' | 'videos', path: string, file: File, onProgress: (percent: number) => void) => Promise<void>;
export type DraftRow = { id: string; owner: string; title: string; project: Project; updated_at: string };

export async function listDrafts(db: SupabaseClient, owner: string): Promise<DraftRow[]> {
  const { data, error } = await db.from('studio_drafts').select('id,owner,title,project,updated_at').eq('owner', owner).order('updated_at', { ascending: false }).limit(30);
  if (error) throw error;
  return (data ?? []) as DraftRow[];
}

const assetPath = (owner: string, draftId: string, assetId: string) => `${owner}/${draftId}/${assetId}`;

/** Asset ids never change their content, so files already uploaded are skipped. */
export async function saveDraft(db: SupabaseClient, owner: string, draftId: string, project: Project, blobs: Blobs, uploaded: Set<string>, onStatus: (text: string) => void) {
  const used = new Set<string>([
    ...project.clips.map(clip => clip.assetId),
    ...project.voiceovers.map(voice => voice.assetId),
    ...(project.music ? [project.music.assetId] : []),
    ...(project.photoAssetId ? [project.photoAssetId] : []),
  ]);
  const assets = project.assets.filter(asset => used.has(asset.id));
  for (const [index, asset] of assets.entries()) {
    const key = `${draftId}/${asset.id}`;
    const blob = blobs.get(asset.id);
    if (!blob) throw new Error(`${asset.name} is missing. Add it again.`);
    if (uploaded.has(key)) continue;
    onStatus(`Saving media ${index + 1}/${assets.length}…`);
    const { error } = await db.storage.from(DRAFT_BUCKET).upload(assetPath(owner, draftId, asset.id), blob, { contentType: asset.type, upsert: true });
    if (error) throw error;
    uploaded.add(key);
  }
  const { error } = await db.from('studio_drafts').upsert({
    id: draftId, owner, title: project.caption.slice(0, 80) || 'Untitled draft',
    project: { ...project, assets }, updated_at: new Date().toISOString(),
  }, { onConflict: 'id' });
  if (error) throw error;
}

export async function loadDraftMedia(db: SupabaseClient, draft: DraftRow): Promise<Blobs> {
  const blobs: Blobs = new Map();
  for (const asset of draft.project.assets) {
    const { data, error } = await db.storage.from(DRAFT_BUCKET).download(assetPath(draft.owner, draft.id, asset.id));
    if (error || !data) throw new Error(`Could not load ${asset.name} from this draft.`);
    blobs.set(asset.id, new Blob([data], { type: asset.type }));
  }
  return blobs;
}

export async function deleteDraft(db: SupabaseClient, draft: Pick<DraftRow, 'id' | 'owner' | 'project'>) {
  const paths = draft.project.assets.map(asset => assetPath(draft.owner, draft.id, asset.id));
  if (paths.length) {
    const { error } = await db.storage.from(DRAFT_BUCKET).remove(paths);
    if (error) throw error;
  }
  const { error } = await db.from('studio_drafts').delete().eq('id', draft.id).eq('owner', draft.owner);
  if (error) throw error;
}

const alreadyThere = (error: unknown) => /already exists|duplicate|\b409\b/i.test(error instanceof Error ? error.message : String((error as { message?: string })?.message ?? error));

/**
 * Publishes through the same tables as the existing composer. `publishId` stays
 * the same across retries: paths are reused and a second insert of the same row
 * is rejected by the primary key, so a retry cannot create a duplicate post or
 * a duplicate coin award.
 */
export async function publish(options: {
  db: SupabaseClient; owner: string; publishId: string; target: Target; project: Project; file: Exported;
  upload: Upload; onProgress: (percent: number) => void;
}): Promise<{ table: 'posts' | 'stories'; row: Record<string, unknown> }> {
  const { db, owner, publishId, target, project, file, upload, onProgress } = options;
  const isVideo = file.type.startsWith('video/');
  if (target === 'reel' && !isVideo) throw new Error('A Reel needs a video.');
  const bucket = isVideo ? 'videos' as const : 'posts' as const;
  const folder = target === 'story' ? 'stories' : isVideo ? 'video' : 'image';
  const put = async (to: 'posts' | 'videos', path: string, blob: Blob, type: string, progress: (percent: number) => void) => {
    try {
      await upload(to, path, new File([blob], path.split('/').pop()!, { type }), progress);
    } catch (error) {
      if (!alreadyThere(error)) throw error;
    }
    return db.storage.from(to).getPublicUrl(path).data.publicUrl;
  };
  const mediaUrl = await put(bucket, `${owner}/${folder}/${publishId}.${file.extension}`, file.blob, file.type, onProgress);
  const thumbnailUrl = file.thumbnail && target !== 'story'
    ? await put('posts', `${owner}/thumbnails/${publishId}.jpg`, file.thumbnail, 'image/jpeg', () => undefined)
    : null;

  const table = target === 'story' ? 'stories' as const : 'posts' as const;
  const values: Record<string, unknown> = target === 'story'
    ? { id: publishId, owner, caption: project.caption.slice(0, 500), media_url: mediaUrl, media_type: isVideo ? 'video' : 'image', audio_url: null }
    : {
      id: publishId, owner, content: project.caption.trim(), media_url: mediaUrl, media_urls: [mediaUrl], thumbnail_url: thumbnailUrl,
      media_type: isVideo ? 'video' : 'image', visibility: project.visibility, allow_download: project.allowDownload !== false,
      allow_comments: true, allow_sharing: true, allow_repost: true, hide_like_count: false, location: '', alt_text: '',
    };
  const inserted = await db.from(table).insert(values).select('*').single();
  if (!inserted.error) return { table, row: inserted.data };
  if (inserted.error.code !== '23505') throw inserted.error;
  const existing = await db.from(table).select('*').eq('id', publishId).eq('owner', owner).single();
  if (existing.error) throw existing.error;
  return { table, row: existing.data };
}
