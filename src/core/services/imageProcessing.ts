import type { ProcessedImage } from '../storage/wardrobeRepository';
import { CUTOUT_FAILURE_MESSAGES, cutOutBackground } from './autoCrop';

export const THUMBNAIL_MAX_EDGE = 480;
/** Working/output size for background removal; keeps iPhone memory and time reasonable. */
export const CUTOUT_MAX_EDGE = 1600;
const THUMBNAIL_QUALITY = 0.82;

export class ImageImportError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ImageImportError';
  }
}

export interface ProcessOptions {
  /** Try to remove a plain background and crop to the garment (saved as a transparent PNG). */
  removeBackground: boolean;
}

export interface ProcessResult {
  image: ProcessedImage;
  /** Set when background removal was requested but not applied, explaining why. */
  cutoutNote: string | null;
}

/** Fits (width, height) inside a square of `maxEdge`, never upscaling. */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  if (width <= 0 || height <= 0) throw new ImageImportError('Image has no dimensions.');
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Turns a photo into what we store: the untouched original, an optional transparent PNG cutout
 * (background removed + cropped), and a small thumbnail made from the cutout when there is one.
 * Everything runs on-device; nothing is uploaded.
 */
export async function processImportedImage(file: Blob, options: ProcessOptions): Promise<ProcessResult> {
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
    let cutout: Blob | null = null;
    let cutoutNote: string | null = null;
    let thumbnailSource: CanvasImageSource = bitmap;
    let sourceSize = { width: bitmap.width, height: bitmap.height };

    if (options.removeBackground) {
      const work = fitWithin(bitmap.width, bitmap.height, CUTOUT_MAX_EDGE);
      const workCanvas = makeCanvas(work.width, work.height);
      const workContext = context2d(workCanvas, { willReadFrequently: true });
      workContext.drawImage(bitmap, 0, 0, work.width, work.height);
      const pixels = workContext.getImageData(0, 0, work.width, work.height);

      const result = cutOutBackground({ data: pixels.data, width: work.width, height: work.height });
      if (result.ok) {
        const cutCanvas = makeCanvas(result.image.width, result.image.height);
        const imageData = new ImageData(result.image.width, result.image.height);
        imageData.data.set(result.image.data);
        context2d(cutCanvas).putImageData(imageData, 0, 0);
        cutout = await canvasToBlob(cutCanvas, 'image/png');
        thumbnailSource = cutCanvas;
        sourceSize = { width: cutCanvas.width, height: cutCanvas.height };
      } else {
        cutoutNote = CUTOUT_FAILURE_MESSAGES[result.reason];
      }
    }

    const size = fitWithin(sourceSize.width, sourceSize.height, THUMBNAIL_MAX_EDGE);
    const thumbCanvas = makeCanvas(size.width, size.height);
    const thumbContext = context2d(thumbCanvas);
    thumbContext.imageSmoothingQuality = 'high';
    thumbContext.drawImage(thumbnailSource, 0, 0, size.width, size.height);
    // PNG keeps the cutout's transparency; plain photos stay compact JPEGs.
    const thumbnail = cutout
      ? await canvasToBlob(thumbCanvas, 'image/png')
      : await canvasToBlob(thumbCanvas, 'image/jpeg', THUMBNAIL_QUALITY);

    return {
      image: { original: file, cutout, thumbnail, width: bitmap.width, height: bitmap.height },
      cutoutNote,
    };
  } finally {
    bitmap.close();
  }
}

function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

function context2d(canvas: HTMLCanvasElement, settings?: CanvasRenderingContext2DSettings): CanvasRenderingContext2D {
  const context = canvas.getContext('2d', settings);
  if (!context) throw new ImageImportError('Your browser could not prepare the image.');
  return context;
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => (blob ? resolve(blob) : reject(new ImageImportError('Could not create the image.'))),
      type,
      quality,
    );
  });
}
