import type { ProcessedImage } from '../storage/wardrobeRepository';
import {
  cropToPixels,
  normalizeCrop,
  normalizeOutline,
  outlineBounds,
  type CropRect,
  type OutlinePoint,
} from '../models/clothing';
import { CUTOUT_FAILURE_MESSAGES, cutOutBackground } from './autoCrop';
import { detectColors } from './colorDetection';

export const THUMBNAIL_MAX_EDGE = 480;
/** Working/output size for background removal; keeps iPhone memory and time reasonable. */
export const CUTOUT_MAX_EDGE = 1600;
const THUMBNAIL_QUALITY = 0.82;
/** Longest edge of the stored cropped JPEG (manual crop without background removal). */
export const CROPPED_MAX_EDGE = 2048;
const CROPPED_QUALITY = 0.9;
/** Long edge of the small copy used for color detection. */
export const COLOR_DETECTION_MAX_EDGE = 96;

export class ImageImportError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = 'ImageImportError';
  }
}

export interface ProcessOptions {
  /** Try to remove a plain background and crop to the garment (saved as a transparent PNG). */
  removeBackground: boolean;
  /** Manual crop to apply first (fractions of the photo). Omit or null for the whole photo. */
  crop?: CropRect | null;
  /**
   * Traced outline to cut out (fractions of the photo). When usable it wins over `crop`, background
   * removal is skipped, and the result is a transparent PNG stored as `cropped`.
   */
  outline?: OutlinePoint[] | null;
}

export interface ProcessResult {
  image: ProcessedImage;
  /** Set when background removal was requested but not applied, explaining why. */
  cutoutNote: string | null;
  /** Canonical color names detected in the displayed image (empty if none or detection failed). Not stored. */
  detectedColors: string[];
}

/** Fits (width, height) inside a square of `maxEdge`, never upscaling. */
export function fitWithin(width: number, height: number, maxEdge: number): { width: number; height: number } {
  if (width <= 0 || height <= 0) throw new ImageImportError('Image has no dimensions.');
  const scale = Math.min(1, maxEdge / Math.max(width, height));
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

/**
 * Maps outline points (fractions of the whole photo) into pixel coordinates of an output canvas of
 * `size` that shows the photo `region` (pixels of a `photoWidth` x `photoHeight` photo).
 */
export function outlineToCanvasPoints(
  outline: readonly OutlinePoint[],
  photoWidth: number,
  photoHeight: number,
  region: Region,
  size: { width: number; height: number },
): OutlinePoint[] {
  const scaleX = size.width / region.width;
  const scaleY = size.height / region.height;
  return outline.map((p) => ({
    x: (p.x * photoWidth - region.x) * scaleX,
    y: (p.y * photoHeight - region.y) * scaleY,
  }));
}

/**
 * Turns a photo into what we store: the untouched original, an optional manual crop or traced
 * outline, an optional transparent PNG cutout (background removed + cropped), and a small thumbnail
 * of what is shown. A usable traced outline wins over the box crop and skips background removal:
 * everything outside it becomes transparent and it is stored as a PNG in `cropped`.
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
    const outline = normalizeOutline(options.outline);
    if (outline) return await processOutline(file, bitmap, outline);

    const crop = normalizeCrop(options.crop);
    // The region of the photo we work from: the manual crop, or the whole photo.
    const region = crop
      ? cropToPixels(crop, bitmap.width, bitmap.height)
      : { x: 0, y: 0, width: bitmap.width, height: bitmap.height };

    let cutout: Blob | null = null;
    let cropped: Blob | null = null;
    let cutoutNote: string | null = null;
    let thumbnailSource: CanvasImageSource = bitmap;
    let thumbnailRegion = region;

    if (options.removeBackground) {
      const work = fitWithin(region.width, region.height, CUTOUT_MAX_EDGE);
      const workCanvas = makeCanvas(work.width, work.height);
      const workContext = context2d(workCanvas, { willReadFrequently: true });
      drawRegion(workContext, bitmap, region, work);
      const pixels = workContext.getImageData(0, 0, work.width, work.height);

      const result = cutOutBackground({ data: pixels.data, width: work.width, height: work.height });
      if (result.ok) {
        const cutCanvas = makeCanvas(result.image.width, result.image.height);
        const imageData = new ImageData(result.image.width, result.image.height);
        imageData.data.set(result.image.data);
        context2d(cutCanvas).putImageData(imageData, 0, 0);
        cutout = await canvasToBlob(cutCanvas, 'image/png');
        thumbnailSource = cutCanvas;
        thumbnailRegion = { x: 0, y: 0, width: cutCanvas.width, height: cutCanvas.height };
      } else {
        cutoutNote = CUTOUT_FAILURE_MESSAGES[result.reason];
      }
    }

    if (crop && !cutout) {
      const size = fitWithin(region.width, region.height, CROPPED_MAX_EDGE);
      const cropCanvas = makeCanvas(size.width, size.height);
      const cropContext = context2d(cropCanvas);
      cropContext.imageSmoothingQuality = 'high';
      drawRegion(cropContext, bitmap, region, size);
      cropped = await canvasToBlob(cropCanvas, 'image/jpeg', CROPPED_QUALITY);
    }

    const size = fitWithin(thumbnailRegion.width, thumbnailRegion.height, THUMBNAIL_MAX_EDGE);
    const thumbCanvas = makeCanvas(size.width, size.height);
    const thumbContext = context2d(thumbCanvas);
    thumbContext.imageSmoothingQuality = 'high';
    drawRegion(thumbContext, thumbnailSource, thumbnailRegion, size);
    // PNG keeps the cutout's transparency; plain photos stay compact JPEGs.
    const thumbnail = cutout
      ? await canvasToBlob(thumbCanvas, 'image/png')
      : await canvasToBlob(thumbCanvas, 'image/jpeg', THUMBNAIL_QUALITY);

    return {
      image: { original: file, cutout, crop, outline: null, cropped, thumbnail, width: bitmap.width, height: bitmap.height },
      cutoutNote,
      detectedColors: safeDetectColors(thumbCanvas),
    };
  } finally {
    bitmap.close();
  }
}

/** Cuts the traced outline out of the photo: transparent outside, cropped to the outline's bounds. */
async function processOutline(file: Blob, bitmap: ImageBitmap, outline: OutlinePoint[]): Promise<ProcessResult> {
  const region = cropToPixels(outlineBounds(outline), bitmap.width, bitmap.height);
  const size = fitWithin(region.width, region.height, CROPPED_MAX_EDGE);
  const maskCanvas = makeCanvas(size.width, size.height);
  const maskContext = context2d(maskCanvas);
  maskContext.imageSmoothingQuality = 'high';

  const path = new Path2D();
  outlineToCanvasPoints(outline, bitmap.width, bitmap.height, region, size).forEach((p, i) => {
    if (i === 0) path.moveTo(p.x, p.y);
    else path.lineTo(p.x, p.y);
  });
  path.closePath();
  maskContext.clip(path);
  drawRegion(maskContext, bitmap, region, size);
  const cropped = await canvasToBlob(maskCanvas, 'image/png');

  const thumbSize = fitWithin(size.width, size.height, THUMBNAIL_MAX_EDGE);
  const thumbCanvas = makeCanvas(thumbSize.width, thumbSize.height);
  const thumbContext = context2d(thumbCanvas);
  thumbContext.imageSmoothingQuality = 'high';
  drawRegion(thumbContext, maskCanvas, { x: 0, y: 0, width: size.width, height: size.height }, thumbSize);
  // PNG keeps the transparency outside the outline.
  const thumbnail = await canvasToBlob(thumbCanvas, 'image/png');

  return {
    image: {
      original: file,
      cutout: null,
      crop: null,
      outline,
      cropped,
      thumbnail,
      width: bitmap.width,
      height: bitmap.height,
    },
    cutoutNote: null,
    detectedColors: safeDetectColors(thumbCanvas),
  };
}

/**
 * Detects colors in the displayed image (the thumbnail canvas already shows exactly that: cutout,
 * traced outline, crop or whole photo). Detection is a convenience, so failures never fail the import.
 */
function safeDetectColors(source: HTMLCanvasElement): string[] {
  try {
    return colorsFromSource(source, source.width, source.height);
  } catch (error) {
    console.warn('Color detection failed', error);
    return [];
  }
}

function colorsFromSource(source: CanvasImageSource, width: number, height: number): string[] {
  const size = fitWithin(width, height, COLOR_DETECTION_MAX_EDGE);
  const canvas = makeCanvas(size.width, size.height);
  const context = context2d(canvas, { willReadFrequently: true });
  drawRegion(context, source, { x: 0, y: 0, width, height }, size);
  const pixels = context.getImageData(0, 0, size.width, size.height);
  return detectColors({ data: pixels.data, width: size.width, height: size.height }).map((c) => c.name);
}

/** Detects the colors of an already stored image (e.g. its display blob). Throws if it can't be read. */
export async function detectColorsFromBlob(blob: Blob): Promise<string[]> {
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
  } catch (cause) {
    throw new ImageImportError('This photo could not be read.', { cause });
  }
  try {
    return colorsFromSource(bitmap, bitmap.width, bitmap.height);
  } finally {
    bitmap.close();
  }
}

export interface Region {
  x: number;
  y: number;
  width: number;
  height: number;
}

function drawRegion(
  context: CanvasRenderingContext2D,
  source: CanvasImageSource,
  region: Region,
  size: { width: number; height: number },
) {
  context.drawImage(source, region.x, region.y, region.width, region.height, 0, 0, size.width, size.height);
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
