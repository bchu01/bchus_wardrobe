/**
 * Hands files to the user. On iPhone the share sheet is the route to "Save Image" (Photos)
 * and "Save to Files"; elsewhere we fall back to a download (single file only).
 */
export type DeliveryResult = 'shared' | 'cancelled' | 'downloaded' | 'unsupported';

export function canShareFiles(files: File[]): boolean {
  return typeof navigator !== 'undefined' && Boolean(navigator.canShare?.({ files }));
}

export async function deliverFiles(files: File[], title?: string): Promise<DeliveryResult> {
  if (canShareFiles(files)) {
    try {
      await navigator.share(title ? { files, title } : { files });
      return 'shared';
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') return 'cancelled';
      console.warn('Share failed, falling back to download', error);
    }
  }
  const [only] = files;
  if (files.length !== 1 || !only) return 'unsupported';
  const url = URL.createObjectURL(only);
  const link = document.createElement('a');
  link.href = url;
  link.download = only.name;
  document.body.append(link);
  link.click();
  link.remove();
  // Give the browser time to start the download before releasing the blob.
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}

/** "Navy Oxford shirt" + image/jpeg → "navy-oxford-shirt.jpg". */
export function photoFileName(name: string, type: string, suffix = ''): string {
  const base =
    name
      .toLowerCase()
      .normalize('NFKD')
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'clothing';
  const ext = type === 'image/png' ? 'png' : type === 'image/heic' ? 'heic' : type === 'image/webp' ? 'webp' : 'jpg';
  return `${base}${suffix}.${ext}`;
}
