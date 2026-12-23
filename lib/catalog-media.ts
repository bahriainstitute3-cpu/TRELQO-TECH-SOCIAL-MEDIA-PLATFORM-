import type { SupabaseClient } from '@supabase/supabase-js';
import { sanitizeFileName } from './supabase';

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', webm: 'video/webm', pdf: 'application/pdf',
};
const CATALOG_MIMES = new Set(Object.values(MIME_BY_EXTENSION));
const MAX_FILE_SIZE = 50 * 1024 * 1024;

export async function uploadCatalogMedia(
  db: SupabaseClient,
  files: FileList | readonly File[],
  folder: string,
): Promise<{ paths: string[]; urls: string[] }> {
  const paths: string[] = [];
  const urls: string[] = [];
  const bucket = db.storage.from('trelqo-catalog');

  for (const file of Array.from(files)) {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    const contentType = file.type || MIME_BY_EXTENSION[extension] || '';
    if (!file.size) throw new Error(`"${file.name}" is empty.`);
    if (file.size > MAX_FILE_SIZE) throw new Error(`"${file.name}" exceeds the 50 MB upload limit.`);
    if (!CATALOG_MIMES.has(contentType)) throw new Error(`"${file.name}" has an unsupported file type.`);

    const path = `${folder}/${crypto.randomUUID()}-${sanitizeFileName(file.name)}`;
    const { error } = await bucket.upload(path, file, {
      contentType,
      cacheControl: '3600',
      upsert: false,
    });
    if (error) {
      const detail = error.message.toLowerCase().includes('row-level security')
        ? 'Catalog storage denied this upload. Apply the latest catalog storage policies and confirm this signed-in account has admin access.'
        : `Catalog upload failed for "${file.name}": ${error.message}`;
      if (paths.length) await bucket.remove(paths);
      throw new Error(detail);
    }
    paths.push(path);
    urls.push(bucket.getPublicUrl(path).data.publicUrl);
  }
  return { paths, urls };
}

export async function removeCatalogMedia(db: SupabaseClient, paths: string[]) {
  if (!paths.length) return;
  const { error } = await db.storage.from('trelqo-catalog').remove(paths);
  if (error) console.error('Could not clean up catalog uploads after a save failure:', error.message);
}
