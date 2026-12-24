/** Browser-only: re-encodes a stored album photo to a small JPEG for the online analysis. */
import { blobToBase64 } from '../utils/base64';
import type { EncodedPhoto } from './types';

/** Long edge of photos sent for analysis. */
export const ANALYSIS_PHOTO_EDGE = 1024;
const ANALYSIS_PHOTO_QUALITY = 0.8;

export async function encodePhotoForAnalysis(blob: Blob): Promise<EncodedPhoto> {
  const bitmap = await createImageBitmap(blob);
  try {
    const scale = Math.min(1, ANALYSIS_PHOTO_EDGE / Math.max(bitmap.width, bitmap.height));
    const width = Math.max(1, Math.round(bitmap.width * scale));
    const height = Math.max(1, Math.round(bitmap.height * scale));
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    if (!context) throw new Error('This device could not process the photo.');
    context.imageSmoothingQuality = 'high';
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, width, height);
    context.drawImage(bitmap, 0, 0, width, height);
    const jpeg = await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (result) => (result ? resolve(result) : reject(new Error('The photo could not be encoded.'))),
        'image/jpeg',
        ANALYSIS_PHOTO_QUALITY,
      );
    });
    return { mediaType: 'image/jpeg', data: await blobToBase64(jpeg) };
  } finally {
    bitmap.close();
  }
}
