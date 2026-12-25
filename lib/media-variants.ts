export const IMAGE_VARIANT_WIDTHS = [320, 720, 1080] as const;
export const AVATAR_VARIANT_WIDTHS = [64, 128, 256] as const;

export type ResponsiveImageVariant = { width: number; file: File };

/** Create bounded WebP variants in the browser without enlarging small images. */
export async function createImageVariants(
  file: File,
  requestedWidths: readonly number[] = IMAGE_VARIANT_WIDTHS,
): Promise<ResponsiveImageVariant[]> {
  if (!file.type.startsWith('image/') || file.type === 'image/gif') return [];
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
    throw new Error('Choose a JPEG, PNG, WebP, or GIF image.');
  }

  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    if (!bitmap.width || !bitmap.height || bitmap.width > 12000 || bitmap.height > 12000) {
      throw new Error('Image dimensions must be between 1 and 12,000 pixels.');
    }
    const sourceWidth = bitmap.width;
    const widths = [...new Set(requestedWidths.map(width => Math.min(width, sourceWidth)))];
    const variants: ResponsiveImageVariant[] = [];
    for (const width of widths) {
      const scale = Math.min(1, width / sourceWidth);
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext('2d');
      if (!context) return [];
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/webp', 0.86));
      if (!blob) return [];
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'image';
      variants.push({
        width: canvas.width,
        file: new File([blob], `${baseName}.w${canvas.width}.webp`, {
          type: 'image/webp',
          lastModified: file.lastModified,
        }),
      });
    }
    return variants.some(variant => variant.file.size < file.size) ? variants : [];
  } finally {
    bitmap?.close();
  }
}

/** Return sibling URLs only for a path marked as one of our generated variants. */
function isAvatarVariantPath(path: string) {
  return /(?:^|\/)profile\/avatar-[^/]+$/i.test(path);
}

export function responsiveImageVariantUrls(src: string, avatar = isAvatarVariantPath(src)): string[] {
  const match = src.match(/^(.*)\.w(\d+)\.webp(\?[^#]*)?(#.*)?$/i);
  if (!match) return [];
  const base = match[1];
  const maxWidth = Number(match[2]);
  const query = match[3] ?? '';
  const hash = match[4] ?? '';
  const availableWidths = avatar
    ? AVATAR_VARIANT_WIDTHS
    : IMAGE_VARIANT_WIDTHS;
  const widths = [...new Set([...availableWidths.filter(width => width < maxWidth), maxWidth])];
  return widths.map(width => `${base}.w${width}.webp${query}${hash}`);
}

/** Storage object paths for generated variants; legacy paths return only themselves. */
export function responsiveImageVariantPaths(path: string, avatar = isAvatarVariantPath(path)): string[] {
  const match = path.match(/^(.*)\.w(\d+)\.webp$/i);
  if (!match) return [path];
  const width = Number(match[2]);
  const availableWidths = avatar
    ? AVATAR_VARIANT_WIDTHS
    : IMAGE_VARIANT_WIDTHS;
  return [...new Set([...availableWidths.filter(candidate => candidate < width), width])]
    .map(candidate => `${match[1]}.w${candidate}.webp`);
}

/** Build srcset only for URLs produced by createImageVariants; legacy URLs pass through unchanged. */
export function responsiveImageSrcSet(src: string): string | undefined {
  const variants = responsiveImageVariantUrls(src);
  if (!variants.length) return undefined;
  return variants.map(url => `${url} ${Number(url.match(/\.w(\d+)\.webp/i)?.[1] ?? 0)}w`).join(', ');
}

export function responsiveImageSizes() {
  return '(max-width: 720px) 100vw, (max-width: 1200px) 50vw, 720px';
}
