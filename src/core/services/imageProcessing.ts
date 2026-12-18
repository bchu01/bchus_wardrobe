import type { ProcessedImage } from '../storage/wardrobeRepository';

export const THUMBNAIL_MAX_EDGE = 480;
const THUMBNAIL_QUALITY = 0.82;

export class ImageImportError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ImageImportError';
  }
}

/** Fits (width, height) inside a square of `maxEdge`, never upscaling. */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  if (width <= 0 || height <= 0) throw new ImageImportError('Image has no dimensions.');
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Turns an imported photo into what we store: the untouched original plus a small thumbnail.
 *
 * Decoding happens via createImageBitmap, which browsers do off the main thread and which
 * applies EXIF orientation. Thumbnail drawing is small and fast; moving it into a Worker
 * (OffscreenCanvas) is a possible later optimization if large imports feel slow.
 */
export async function processImportedImage(file: Blob): Promise<ProcessedImage> {
  if (!file.type.startsWith('image/') && file.type !== '') {
    throw new ImageImportError('That file is not an image.');
  }

  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (cause) {
    throw new ImageImportError('This photo could not be read. Try a JPEG or PNG image.', { cause });
  }

  try {
    const size = fitWithin(bitmap.width, bitmap.height, THUMBNAIL_MAX_EDGE);
    const canvas = document.createElement('canvas');
    canvas.width = size.width;
    canvas.height = size.height;
    const context = canvas.getContext('2d');
    if (!context) throw new ImageImportError('Your browser could not prepare the image.');
    context.imageSmoothingQuality = 'high';
    context.drawImage(bitmap, 0, 0, size.width, size.height);
    const thumbnail = await canvasToBlob(canvas, 'image/jpeg', THUMBNAIL_QUALITY);
    return { original: file, thumbnail, width: bitmap.width, height: bitmap.height };
  } finally {
    bitmap.close();
  }
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ImageImportError('Could not create a thumbnail.'))),
      type,
      quality,
    );
  });
}
