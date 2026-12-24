/**
 * Turns an inspiration photo the user picked (a saved pin, a Pinterest screenshot, any outfit
 * picture) into what we store: a downscaled JPEG, a thumbnail and its color palette.
 * Runs entirely on this device; the original file is not kept and nothing is uploaded.
 */
import { INSPIRATION_MAX_EDGE, type PaletteColor } from '../models/styleProfile';
import { analyzeInspirationPixels } from './inspirationPalette';

const PHOTO_QUALITY = 0.85;
const THUMBNAIL_EDGE = 360;
const THUMBNAIL_QUALITY = 0.8;
const ANALYSIS_EDGE = 160;

export class InspirationImportError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'InspirationImportError';
  }
}

export interface PreparedInspiration {
  blob: Blob;
  thumbnail: Blob;
  width: number;
  height: number;
  colors: PaletteColor[];
}

export async function prepareInspirationPhoto(file: Blob): Promise<PreparedInspiration> {
  if (file.type !== '' && !file.type.startsWith('image/')) throw new InspirationImportError('That file is not an image.');
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
  } catch (cause) {
    throw new InspirationImportError('This photo could not be read. Try a JPEG or PNG image.', { cause });
  }
  try {
    const size = fit(bitmap.width, bitmap.height, INSPIRATION_MAX_EDGE);
    const photo = draw(bitmap, size);
    const blob = await toJpeg(photo, PHOTO_QUALITY);
    const thumbnail = await toJpeg(draw(photo, fit(size.width, size.height, THUMBNAIL_EDGE)), THUMBNAIL_QUALITY);

    const small = fit(size.width, size.height, ANALYSIS_EDGE);
    const analysis = draw(photo, small, true);
    const context = analysis.getContext('2d', { willReadFrequently: true });
    if (!context) throw new InspirationImportError('This device could not process the photo.');
    const pixels = context.getImageData(0, 0, small.width, small.height);
    const colors = analyzeInspirationPixels({ data: pixels.data, width: small.width, height: small.height });
    return { blob, thumbnail, width: size.width, height: size.height, colors };
  } finally {
    bitmap.close();
  }
}

function fit(width: number, height: number, maxEdge: number): { width: number; height: number } {
  if (width <= 0 || height <= 0) throw new InspirationImportError('This photo has no size.');
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function draw(
  source: CanvasImageSource & { width: number; height: number },
  size: { width: number; height: number },
  readBack = false,
): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  const context = canvas.getContext('2d', readBack ? { willReadFrequently: true } : undefined);
  if (!context) throw new InspirationImportError('This device could not process the photo.');
  context.imageSmoothingQuality = 'high';
  // JPEG has no transparency: paint white first so transparent PNGs don't turn black.
  context.fillStyle = '#ffffff';
  context.fillRect(0, 0, size.width, size.height);
  context.drawImage(source, 0, 0, source.width, source.height, 0, 0, size.width, size.height);
  return canvas;
}

function toJpeg(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new InspirationImportError('This photo could not be saved.'))),
      'image/jpeg',
      quality,
    );
  });
}
