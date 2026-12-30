import type { SupabaseClient } from '@supabase/supabase-js';
import { sanitizeFileName } from './supabase';
import { createImageVariants } from './media-variants';
import { fetchLimits, tooBig } from './limits';

const MIME_BY_EXTENSION: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif',
  mp4: 'video/mp4', webm: 'video/webm', pdf: 'application/pdf',
};
const CATALOG_MIMES = new Set(Object.values(MIME_BY_EXTENSION));

export function catalogSaveErrorMessage(error: unknown, fallback: string): string {
  if (!error || typeof error !== 'object') return fallback;
  const details = error as { message?: unknown; details?: unknown; hint?: unknown; code?: unknown };
  const message = typeof details.message === 'string' ? details.message : '';
  const extra = [
    typeof details.details === 'string' && details.details !== message ? `Details: ${details.details}` : '',
    typeof details.hint === 'string' ? `Hint: ${details.hint}` : '',
    typeof details.code === 'string' ? `Code: ${details.code}` : '',
  ].filter(Boolean);
  return [message || fallback, ...extra].join(' · ');
}

export async function uploadCatalogMedia(
  db: SupabaseClient,
  files: FileList | readonly File[],
  folder: string,
  ownerId?: string,
): Promise<{ paths: string[]; urls: string[] }> {
  const paths: string[] = [];
  const urls: string[] = [];
  const bucket = db.storage.from('trelqo-catalog');
  const limits = await fetchLimits(db);

  for (const file of Array.from(files)) {
    const extension = file.name.split('.').pop()?.toLowerCase() ?? '';
    const contentType = file.type || MIME_BY_EXTENSION[extension] || '';
    if (!file.size) throw new Error(`"${file.name}" is empty.`);
    const limit = contentType.startsWith('video/') ? limits.video_mb
      : contentType.startsWith('image/') ? (folder === 'products' ? limits.product_image_mb : limits.image_mb) : undefined;
    if (tooBig(file, limit)) throw new Error(`"${file.name}" exceeds the ${limit} MB upload limit.`);
    if (!CATALOG_MIMES.has(contentType)) throw new Error(`"${file.name}" has an unsupported file type.`);

    const uploadFile = file.type ? file : new File([file], file.name, { type: contentType, lastModified: file.lastModified });
    const prefix = `${folder}/${ownerId ? `${ownerId}/` : ''}${crypto.randomUUID()}-${sanitizeFileName(file.name.replace(/\.[^.]+$/, ''))}`;
    try {
      if (contentType.startsWith('image/')) {
        const variants = await createImageVariants(uploadFile);
        if (!variants.length) {
          const path = `${prefix}.${extension || 'gif'}`;
          const { error } = await bucket.upload(path, uploadFile, { contentType, cacheControl: '31536000', upsert: false });
          if (error) throw error;
          paths.push(path);
          urls.push(bucket.getPublicUrl(path).data.publicUrl);
        } else {
          const uploadResults = await Promise.all(variants.map(async ({ width, file: variant }) => {
            const path = `${prefix}.w${width}.webp`;
            const { error } = await bucket.upload(path, variant, { contentType: 'image/webp', cacheControl: '31536000', upsert: false });
            if (error) return { error } as const;
            paths.push(path);
            return { path, url: bucket.getPublicUrl(path).data.publicUrl, width } as const;
          }));
          const failedUpload = uploadResults.find(result => 'error' in result);
          if (failedUpload && 'error' in failedUpload) throw failedUpload.error;
          const uploadedVariants = uploadResults.filter((result): result is Exclude<typeof result, { error: unknown }> => !('error' in result));
          urls.push(uploadedVariants.sort((left, right) => right.width - left.width)[0].url);
        }
      } else {
        const path = `${prefix}.${extension}`;
        const { error } = await bucket.upload(path, uploadFile, { contentType, cacheControl: '31536000', upsert: false });
        if (error) throw error;
        paths.push(path);
        urls.push(bucket.getPublicUrl(path).data.publicUrl);
      }
    } catch (error) {
      if (paths.length) await bucket.remove(paths);
      const reason = error instanceof Error ? error.message : String(error);
      const detail = reason.toLowerCase().includes('row-level security')
        ? 'Catalog storage denied this upload. Apply migration 029 and confirm you are signed in.'
        : `Catalog upload failed for "${file.name}": ${reason}`;
      throw new Error(detail);
    }
  }
  return { paths, urls };
}

export async function removeCatalogMedia(db: SupabaseClient, paths: string[]) {
  if (!paths.length) return;
  const { error } = await db.storage.from('trelqo-catalog').remove(paths);
  if (error) console.error('Could not clean up catalog uploads after a save failure:', error.message);
}
