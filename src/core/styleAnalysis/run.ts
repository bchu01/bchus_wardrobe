/**
 * Runs one album analysis: picks the photos, sends them in chunks through a StyleAnalysisClient, validates every
 * reply and merges the chunks on device. Called only when the user confirms the consent sheet — never in the
 * background.
 */
import type { ClothingItem } from '../models/clothing';
import type { AiStyleAnalysis, InspirationPhoto } from '../models/styleProfile';
import { buildChunkText, STYLE_ANALYSIS_SYSTEM_PROMPT, type AnalysisVocabulary } from './prompt';
import { mergeChunkResults, normalizeChunkReply, type ChunkResult } from './reply';
import { StyleAnalysisError, type EncodedPhoto, type StyleAnalysisClient } from './types';

/** Most album photos sent in one run (newest first). */
export const MAX_ANALYSIS_PHOTOS = 40;
/** Most photos in one request. */
export const MAX_PHOTOS_PER_REQUEST = 20;

export interface PhotoSelection<T> {
  selected: T[];
  /** Photos left out because the album is larger than MAX_ANALYSIS_PHOTOS. */
  skipped: number;
}

/** The newest MAX_ANALYSIS_PHOTOS photos. */
export function selectAnalysisPhotos<T extends { createdAt: string }>(photos: readonly T[]): PhotoSelection<T> {
  const newestFirst = [...photos].sort((a, b) => (a.createdAt < b.createdAt ? 1 : a.createdAt > b.createdAt ? -1 : 0));
  const selected = newestFirst.slice(0, MAX_ANALYSIS_PHOTOS);
  return { selected, skipped: photos.length - selected.length };
}

/** Splits into the fewest chunks of at most `max`, as evenly as possible (25 → 13 + 12, not 20 + 5). */
export function chunkEvenly<T>(list: readonly T[], max: number): T[][] {
  if (list.length === 0) return [];
  const count = Math.ceil(list.length / max);
  const size = Math.ceil(list.length / count);
  const chunks: T[][] = [];
  for (let i = 0; i < list.length; i += size) chunks.push(list.slice(i, i + size));
  return chunks;
}

export type AnalysisProgress =
  | { phase: 'preparing'; chunk: number; chunks: number }
  | { phase: 'analysing'; chunk: number; chunks: number };

export interface RunStyleAnalysisOptions {
  photos: readonly InspirationPhoto[];
  wardrobe: readonly ClothingItem[];
  vocabulary: AnalysisVocabulary;
  client: StyleAnalysisClient;
  /** Re-encodes a stored album photo for sending (see encodePhotoForAnalysis). */
  encodePhoto: (blob: Blob) => Promise<EncodedPhoto>;
  /** Aborting stops the run before its next request; the request in flight finishes and its result is discarded. */
  signal?: AbortSignal;
  onProgress?: (progress: AnalysisProgress) => void;
  now?: () => Date;
}

export interface StyleAnalysisRun {
  analysis: AiStyleAnalysis;
  /** Album photos not sent because of MAX_ANALYSIS_PHOTOS. */
  skipped: number;
  /** Photos that couldn't be prepared and were left out. */
  unreadable: number;
}

export async function runStyleAnalysis(options: RunStyleAnalysisOptions): Promise<StyleAnalysisRun> {
  const { wardrobe, vocabulary, client, encodePhoto, signal, onProgress, now = () => new Date() } = options;
  const { selected, skipped } = selectAnalysisPhotos(options.photos);
  const chunks = chunkEvenly(selected, client.maxPhotosPerRequest ?? MAX_PHOTOS_PER_REQUEST);
  if (chunks.length === 0) throw new StyleAnalysisError('no-photos');
  const itemIds = new Set(wardrobe.map((item) => item.id));
  const stopIfCancelled = () => {
    if (signal?.aborted) throw new StyleAnalysisError('cancelled');
  };

  const results: ChunkResult[] = [];
  let unreadable = 0;
  for (const [index, chunk] of chunks.entries()) {
    stopIfCancelled();
    onProgress?.({ phase: 'preparing', chunk: index, chunks: chunks.length });
    const images: EncodedPhoto[] = [];
    for (const photo of chunk) {
      try {
        images.push(await encodePhoto(photo.blob));
      } catch (cause) {
        console.error('Preparing an inspiration photo for analysis failed', cause);
        unreadable += 1;
      }
    }
    if (images.length === 0) continue;

    stopIfCancelled();
    onProgress?.({ phase: 'analysing', chunk: index, chunks: chunks.length });
    const reply = await client.analyze({
      system: STYLE_ANALYSIS_SYSTEM_PROMPT,
      images,
      text: buildChunkText({ photoCount: images.length, chunk: index, chunks: chunks.length, wardrobe, vocabulary }),
    });
    results.push(normalizeChunkReply(reply, images.length, { vocabulary, itemIds }));
  }
  stopIfCancelled();
  if (results.length === 0) throw new StyleAnalysisError('no-photos');

  const merged = mergeChunkResults(results);
  return {
    analysis: { analyzedAt: now().toISOString(), model: client.model, ...merged },
    skipped,
    unreadable,
  };
}
