import {
  CATEGORIES,
  LAYERS,
  MAX_ERASE_SIZE,
  MAX_ERASE_STROKE_POINTS,
  MAX_ERASE_STROKES,
  MAX_OUTLINE_POINTS,
  MIN_OUTLINE_POINTS,
  SEASONS,
  type ClothingItem,
  type CropRect,
  type EraseStroke,
  type OutlinePoint,
  type StoredImage,
} from '../models/clothing';
import type { LayoutPiece, Outfit, OutfitLayout } from '../models/outfit';
import { isDateKey, MAX_PLAN_NOTE_LENGTH, withPlanDefaults, type DayPlan } from '../models/plan';
import {
  cleanAiStyleAnalysis,
  isAiStyleAnalysis,
  isStyleFormality,
  MAX_INSPIRATION_PHOTOS,
  MAX_PROFILE_COLORS,
  MAX_PROFILE_STYLE_WORDS,
  normalizeStyleProfile,
  STYLE_PROFILE_KEY,
  type InspirationPhoto,
  type PaletteColor,
  type StyleProfile,
} from '../models/styleProfile';
import type { StylistFeedback } from '../stylist/types';
import { blobToBase64 } from '../utils/base64';
import type { WardrobeDatabase } from './database';

/**
 * Backup file format (JSON). Self-contained: photos are embedded as base64 so a single file
 * restores everything, including relationships between items, images and outfits.
 * Bump BACKUP_VERSION on any incompatible change and keep reading older versions.
 * Additive optional fields (e.g. `stylistFeedback`, `plans`) do not bump the version: older backups
 * without them stay valid and newer readers treat a missing field as empty.
 */
export const BACKUP_FORMAT = 'wardrobe-backup';
export const BACKUP_VERSION = 1;

interface EncodedBlob {
  type: string;
  base64: string;
}

interface BackupImage {
  id: string;
  width: number;
  height: number;
  createdAt: string;
  original: EncodedBlob;
  /** Optional: absent in backups made before background removal existed. */
  cutout?: EncodedBlob | null;
  /** Optional: absent in backups made before manual cropping existed. */
  crop?: CropRect | null;
  /** Optional: absent in backups made before traced (freehand) cropping existed. */
  outline?: OutlinePoint[] | null;
  cropped?: EncodedBlob | null;
  /** Optional: absent in backups made before the eraser existed. */
  erase?: EraseStroke[] | null;
  thumbnail: EncodedBlob;
}

/** An inspiration photo ("My style"), with its downscaled photo and thumbnail embedded. */
interface BackupInspiration {
  id: string;
  width: number;
  height: number;
  createdAt: string;
  colors: PaletteColor[];
  photo: EncodedBlob;
  thumbnail: EncodedBlob;
}

export interface BackupFile {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  exportedAt: string;
  items: ClothingItem[];
  images: BackupImage[];
  outfits: Outfit[];
  /** Optional: absent in backups made before the smart stylist stored feedback. */
  stylistFeedback?: StylistFeedback[];
  /**
   * Optional: absent in backups made before the week planner existed. Plans in backups made before styled looks
   * existed have no `itemIds`; they are read as null.
   */
  plans?: DayPlan[];
  /** Optional: absent in backups made before "My style" existed (read as no profile). */
  styleProfile?: StyleProfile | null;
  /** Optional: absent in backups made before "My style" existed (read as no photos). */
  inspiration?: BackupInspiration[];
}

export interface BackupSummary {
  items: number;
  outfits: number;
  exportedAt: string;
}

export class BackupValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BackupValidationError';
  }
}

// ---------- Export ----------

export async function createBackup(db: WardrobeDatabase, now: () => Date = () => new Date()): Promise<BackupFile> {
  // Read everything in one transaction so the snapshot is consistent.
  const { items, images, outfits, stylistFeedback, plans, styleProfile, inspiration } = await db.transaction(
    'r',
    [db.items, db.images, db.outfits, db.stylistFeedback, db.plans, db.styleProfile, db.inspiration],
    async () => ({
      items: await db.items.toArray(),
      images: await db.images.toArray(),
      outfits: await db.outfits.toArray(),
      stylistFeedback: await db.stylistFeedback.toArray(),
      plans: await db.plans.toArray(),
      styleProfile: (await db.styleProfile.get(STYLE_PROFILE_KEY)) ?? null,
      inspiration: await db.inspiration.toArray(),
    }),
  );

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: now().toISOString(),
    items,
    images: await Promise.all(images.map(encodeImage)),
    outfits,
    stylistFeedback,
    plans: exportablePlans(plans.map(withPlanDefaults), outfits, items),
    styleProfile: styleProfile
      ? {
          favoriteColors: styleProfile.favoriteColors,
          avoidColors: styleProfile.avoidColors,
          styleWords: styleProfile.styleWords,
          formalityLean: styleProfile.formalityLean,
          // Optional AI album analysis; item ids deleted since the analysis are left out so the backup stays valid.
          ...(styleProfile.ai ? { ai: cleanAiStyleAnalysis(styleProfile.ai, { knownItemIds: new Set(items.map((i) => i.id)) }) } : {}),
          updatedAt: styleProfile.updatedAt,
        }
      : null,
    inspiration: await Promise.all(inspiration.map(encodeInspiration)),
  };
}

async function encodeInspiration(photo: InspirationPhoto): Promise<BackupInspiration> {
  return {
    id: photo.id,
    width: photo.width,
    height: photo.height,
    createdAt: photo.createdAt,
    colors: photo.colors.map(({ name, share }) => ({ name, share })),
    photo: await encodeBlob(photo.blob),
    thumbnail: await encodeBlob(photo.thumbnail),
  };
}

/**
 * Plans may point at outfits or items deleted since they were made. A backup only holds valid references, so those
 * plans lose their outfit / missing items (a styled look with no items left becomes null), keeping any note, or are
 * dropped when nothing else is left.
 */
function exportablePlans(plans: DayPlan[], outfits: Outfit[], items: ClothingItem[]): DayPlan[] {
  const outfitIds = new Set(outfits.map((o) => o.id));
  const itemIds = new Set(items.map((i) => i.id));
  return plans.flatMap((plan) => {
    const outfitId = plan.outfitId !== null && outfitIds.has(plan.outfitId) ? plan.outfitId : null;
    const kept = plan.itemIds?.filter((id) => itemIds.has(id)) ?? [];
    const lookIds = kept.length > 0 ? kept : null;
    if (outfitId === null && lookIds === null && !plan.note) return [];
    return [{ ...plan, outfitId, itemIds: lookIds }];
  });
}

export function backupFileName(date: Date): string {
  return `wardrobe-backup-${date.toISOString().slice(0, 10)}.json`;
}

async function encodeImage(image: StoredImage): Promise<BackupImage> {
  return {
    id: image.id,
    width: image.width,
    height: image.height,
    createdAt: image.createdAt,
    original: await encodeBlob(image.original),
    cutout: image.cutout ? await encodeBlob(image.cutout) : null,
    crop: image.crop ?? null,
    outline: image.outline ?? null,
    cropped: image.cropped ? await encodeBlob(image.cropped) : null,
    erase: image.erase ?? null,
    thumbnail: await encodeBlob(image.thumbnail),
  };
}

async function encodeBlob(blob: Blob): Promise<EncodedBlob> {
  return { type: blob.type, base64: await blobToBase64(blob) };
}

function decodeBlob(encoded: EncodedBlob, label: string): Blob {
  let binary: string;
  try {
    binary = atob(encoded.base64);
  } catch {
    throw new BackupValidationError(`The photo data for ${label} is damaged.`);
  }
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) bytes[i] = binary.charCodeAt(i);
  return new Blob([bytes], { type: encoded.type });
}

// ---------- Validation ----------

/** Parses and fully validates a backup file's text. Throws BackupValidationError with a user-facing message. */
export function parseBackup(text: string): BackupFile {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    throw new BackupValidationError('This file is not a wardrobe backup (it is not valid JSON).');
  }
  if (!isRecord(data) || data.format !== BACKUP_FORMAT) {
    throw new BackupValidationError('This file is not a wardrobe backup.');
  }
  if (data.version !== BACKUP_VERSION) {
    throw new BackupValidationError(
      typeof data.version === 'number' && data.version > BACKUP_VERSION
        ? 'This backup was made by a newer version of the app. Update the app and try again.'
        : 'This backup version is not supported.',
    );
  }
  if (!Array.isArray(data.items) || !Array.isArray(data.images) || !Array.isArray(data.outfits)) {
    throw new BackupValidationError('This backup is incomplete.');
  }
  if (typeof data.exportedAt !== 'string') throw new BackupValidationError('This backup is incomplete.');
  if (data.stylistFeedback !== undefined && !Array.isArray(data.stylistFeedback)) {
    throw new BackupValidationError('This backup is incomplete.');
  }
  if (data.plans !== undefined && !Array.isArray(data.plans)) {
    throw new BackupValidationError('This backup is incomplete.');
  }
  if (data.inspiration !== undefined && !Array.isArray(data.inspiration)) {
    throw new BackupValidationError('This backup is incomplete.');
  }

  const images = data.images.map((v, i) => checkImage(v, i));
  const imageIds = new Set(images.map((i) => i.id));
  const items = data.items.map((v, i) => checkItem(v, i));
  const itemIds = new Set(items.map((i) => i.id));
  const outfits = data.outfits.map((v, i) => checkOutfit(v, i));
  const stylistFeedback = (data.stylistFeedback ?? []).map((v: unknown, i: number) => checkFeedback(v, i));
  const plans = (data.plans ?? []).map((v: unknown, i: number) => checkPlan(v, i));
  const styleProfile =
    data.styleProfile === undefined || data.styleProfile === null ? null : checkStyleProfile(data.styleProfile, itemIds);
  const inspiration = (data.inspiration ?? []).map((v: unknown, i: number) => checkInspiration(v, i));
  if (inspiration.length > MAX_INSPIRATION_PHOTOS) throw new BackupValidationError('This backup has too many inspiration photos.');

  assertUnique(items.map((i) => i.id), 'item');
  assertUnique(images.map((i) => i.id), 'photo');
  assertUnique(outfits.map((o) => o.id), 'outfit');
  assertUnique(stylistFeedback.map((f) => f.id), 'stylist feedback');
  assertUnique(plans.map((p) => p.date), 'planned day');
  assertUnique(inspiration.map((p) => p.id), 'inspiration photo');
  for (const item of items) {
    if (!imageIds.has(item.imageId)) throw new BackupValidationError(`The photo for “${item.name}” is missing from this backup.`);
  }
  for (const outfit of outfits) {
    if (outfit.itemIds.some((id) => !itemIds.has(id))) {
      throw new BackupValidationError(`The outfit “${outfit.name}” refers to clothing that is missing from this backup.`);
    }
  }

  stylistFeedback.forEach((entry, i) => {
    if (entry.itemIds.some((id) => !itemIds.has(id))) throw invalid(`stylist feedback ${i + 1}`);
  });
  const outfitIds = new Set(outfits.map((o) => o.id));
  plans.forEach((plan, i) => {
    if (plan.outfitId !== null && !outfitIds.has(plan.outfitId)) throw invalid(`planned day ${i + 1}`);
    if (plan.itemIds?.some((id) => !itemIds.has(id))) throw invalid(`planned day ${i + 1}`);
  });

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    exportedAt: data.exportedAt,
    items,
    images,
    outfits,
    stylistFeedback,
    plans,
    styleProfile,
    inspiration,
  };
}

export function summarizeBackup(backup: BackupFile): BackupSummary {
  return { items: backup.items.length, outfits: backup.outfits.length, exportedAt: backup.exportedAt };
}

function checkItem(value: unknown, index: number): ClothingItem {
  const where = `item ${index + 1}`;
  if (!isRecord(value)) throw invalid(where);
  const { id, name, category, layer, colors, seasons, styles, tags, notes, imageId, createdAt, updatedAt } = value;
  if (
    !isString(id) ||
    !isString(name) ||
    !isOneOf(category, CATEGORIES) ||
    !(layer === null || isOneOf(layer, LAYERS)) ||
    !isStringArray(colors) ||
    !(isStringArray(seasons) && seasons.every((s) => isOneOf(s, SEASONS))) ||
    !isStringArray(styles) ||
    !isStringArray(tags) ||
    !isString(notes) ||
    !isString(imageId) ||
    !isString(createdAt) ||
    !isString(updatedAt)
  ) {
    throw invalid(where);
  }
  return {
    id,
    name,
    category,
    layer,
    colors,
    seasons: seasons as ClothingItem['seasons'],
    styles,
    tags,
    notes,
    imageId,
    createdAt,
    updatedAt,
  };
}

function checkImage(value: unknown, index: number): BackupImage {
  const where = `photo ${index + 1}`;
  if (!isRecord(value)) throw invalid(where);
  const { id, width, height, createdAt, original, cutout, crop, outline, cropped, erase, thumbnail } = value;
  if (
    !isString(id) ||
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !isString(createdAt) ||
    !isEncodedBlob(original) ||
    !(cutout === undefined || cutout === null || isEncodedBlob(cutout)) ||
    !(crop === undefined || crop === null || isCropRect(crop)) ||
    !(outline === undefined || outline === null || isOutline(outline)) ||
    !(cropped === undefined || cropped === null || isEncodedBlob(cropped)) ||
    !(erase === undefined || erase === null || isEraseList(erase)) ||
    !isEncodedBlob(thumbnail)
  ) {
    throw invalid(where);
  }
  return {
    id,
    width,
    height,
    createdAt,
    original,
    cutout: cutout ?? null,
    crop: crop ?? null,
    outline: outline ? outline.map(({ x, y }) => ({ x, y })) : null,
    cropped: cropped ?? null,
    erase: erase ? erase.map((stroke) => ({ points: stroke.points.map(({ x, y }) => ({ x, y })), size: stroke.size })) : null,
    thumbnail,
  };
}

function isCropRect(value: unknown): value is CropRect {
  if (!isRecord(value)) return false;
  const { x, y, width, height } = value;
  const inRange = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 1;
  return inRange(x) && inRange(y) && inRange(width) && inRange(height) && width > 0 && height > 0;
}

function isEraseList(value: unknown): value is EraseStroke[] {
  return (
    Array.isArray(value) &&
    value.length >= 1 &&
    value.length <= MAX_ERASE_STROKES &&
    value.every(
      (stroke: unknown) =>
        isRecord(stroke) &&
        typeof stroke.size === 'number' &&
        Number.isFinite(stroke.size) &&
        stroke.size > 0 &&
        stroke.size <= MAX_ERASE_SIZE &&
        Array.isArray(stroke.points) &&
        stroke.points.length >= 1 &&
        stroke.points.length <= MAX_ERASE_STROKE_POINTS &&
        stroke.points.every((point: unknown) => isRecord(point) && isFraction(point.x) && isFraction(point.y)),
    )
  );
}

function isOutline(value: unknown): value is OutlinePoint[] {
  return (
    Array.isArray(value) &&
    value.length >= MIN_OUTLINE_POINTS &&
    value.length <= MAX_OUTLINE_POINTS &&
    value.every((point: unknown) => isRecord(point) && isFraction(point.x) && isFraction(point.y))
  );
}

function checkOutfit(value: unknown, index: number): Outfit {
  const where = `outfit ${index + 1}`;
  if (!isRecord(value)) throw invalid(where);
  const { id, name, itemIds, tags, notes, layout, createdAt, updatedAt } = value;
  if (
    !isString(id) ||
    !isString(name) ||
    !isStringArray(itemIds) ||
    !isStringArray(tags) ||
    !isString(notes) ||
    !isString(createdAt) ||
    !isString(updatedAt)
  ) {
    throw invalid(where);
  }
  const outfit: Outfit = { id, name, itemIds, tags, notes, createdAt, updatedAt };
  // Backups made before collages could be arranged have no layout field.
  if (layout !== undefined) outfit.layout = checkLayout(layout, itemIds, where);
  return outfit;
}

function checkLayout(value: unknown, itemIds: readonly string[], where: string): OutfitLayout | null {
  if (value === null) return null;
  if (!isRecord(value) || !Array.isArray(value.pieces)) throw invalid(where);
  const inOutfit = new Set(itemIds);
  const pieces = value.pieces.map((piece: unknown): LayoutPiece => {
    if (!isRecord(piece)) throw invalid(where);
    const { itemId, x, y, w, z } = piece;
    if (
      !isString(itemId) ||
      !inOutfit.has(itemId) ||
      !isFraction(x) ||
      !isFraction(y) ||
      !isFraction(w) ||
      !(typeof z === 'number' && Number.isInteger(z))
    ) {
      throw invalid(where);
    }
    return { itemId, x, y, w, z };
  });
  assertUnique(pieces.map((p) => p.itemId), 'collage piece');
  return { pieces };
}

function checkFeedback(value: unknown, index: number): StylistFeedback {
  const where = `stylist feedback ${index + 1}`;
  if (!isRecord(value)) throw invalid(where);
  const { id, itemIds, rating, prompt, createdAt } = value;
  if (
    !isString(id) ||
    !isStringArray(itemIds) ||
    itemIds.length === 0 ||
    new Set(itemIds).size !== itemIds.length ||
    !(rating === 'up' || rating === 'down') ||
    !isString(prompt) ||
    !isString(createdAt)
  ) {
    throw invalid(where);
  }
  return { id, itemIds, rating, prompt, createdAt };
}

function checkPlan(value: unknown, index: number): DayPlan {
  const where = `planned day ${index + 1}`;
  if (!isRecord(value)) throw invalid(where);
  const { date, outfitId, itemIds: rawItemIds, note, updatedAt } = value;
  // Optional: absent in plans made before styled looks existed.
  const itemIds = rawItemIds === undefined ? null : rawItemIds;
  if (
    !isDateKey(date) ||
    !(outfitId === null || isString(outfitId)) ||
    !(
      itemIds === null ||
      (isStringArray(itemIds) && itemIds.length > 0 && new Set(itemIds).size === itemIds.length)
    ) ||
    (outfitId !== null && itemIds !== null) ||
    !isString(note) ||
    note.length > MAX_PLAN_NOTE_LENGTH ||
    (outfitId === null && itemIds === null && note.trim() === '') ||
    !isString(updatedAt)
  ) {
    throw invalid(where);
  }
  return { date, outfitId, itemIds, note, updatedAt };
}

function checkStyleProfile(value: unknown, itemIds: ReadonlySet<string>): StyleProfile {
  const where = 'style profile';
  if (!isRecord(value)) throw invalid(where);
  const { favoriteColors, avoidColors, styleWords, formalityLean, ai, updatedAt } = value;
  if (
    !isStringArray(favoriteColors) ||
    favoriteColors.length > MAX_PROFILE_COLORS ||
    !isStringArray(avoidColors) ||
    avoidColors.length > MAX_PROFILE_COLORS ||
    !isStringArray(styleWords) ||
    styleWords.length > MAX_PROFILE_STYLE_WORDS ||
    !(formalityLean === null || isStyleFormality(formalityLean)) ||
    // Optional: absent in backups made before the AI album analysis existed.
    !(ai === undefined || ai === null || isAiStyleAnalysis(ai)) ||
    !isString(updatedAt)
  ) {
    throw invalid(where);
  }
  if (ai) {
    const referenced = [...ai.formulas.flatMap((f) => f.ownedItemIds), ...ai.shoppingList.flatMap((s) => s.pairsWithItemIds)];
    if (referenced.some((id) => !itemIds.has(id))) throw invalid(where);
  }
  return normalizeStyleProfile(
    { favoriteColors, avoidColors, styleWords, formalityLean, ...(ai === undefined ? {} : { ai }) },
    updatedAt,
  );
}

function checkInspiration(value: unknown, index: number): BackupInspiration {
  const where = `inspiration photo ${index + 1}`;
  if (!isRecord(value)) throw invalid(where);
  const { id, width, height, createdAt, colors, photo, thumbnail } = value;
  if (
    !isString(id) ||
    !isPositiveNumber(width) ||
    !isPositiveNumber(height) ||
    !isString(createdAt) ||
    !Array.isArray(colors) ||
    !colors.every((c: unknown) => isRecord(c) && isString(c.name) && c.name.length > 0 && isFraction(c.share)) ||
    !isEncodedBlob(photo) ||
    !isEncodedBlob(thumbnail)
  ) {
    throw invalid(where);
  }
  return {
    id,
    width,
    height,
    createdAt,
    colors: (colors as PaletteColor[]).map(({ name, share }) => ({ name, share })),
    photo,
    thumbnail,
  };
}

function isPositiveNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

const invalid = (where: string) => new BackupValidationError(`This backup is damaged (${where} is not valid).`);

function assertUnique(ids: string[], label: string) {
  if (new Set(ids).size !== ids.length) throw new BackupValidationError(`This backup is damaged (duplicate ${label} ids).`);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
function isFraction(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 1;
}
function isString(value: unknown): value is string {
  return typeof value === 'string';
}
function isStringArray(value: unknown): value is string[] {
  return Array.isArray(value) && value.every(isString);
}
function isOneOf<T extends string>(value: unknown, options: readonly T[]): value is T {
  return typeof value === 'string' && (options as readonly string[]).includes(value);
}
function isEncodedBlob(value: unknown): value is EncodedBlob {
  return isRecord(value) && isString(value.type) && isString(value.base64);
}

// ---------- Restore ----------

/**
 * Replaces ALL wardrobe data with the backup's contents in a single transaction:
 * if anything fails, nothing on the device changes.
 */
export async function restoreBackup(db: WardrobeDatabase, backup: BackupFile): Promise<BackupSummary> {
  // Decode before opening the transaction so a damaged photo aborts without touching the database.
  const images: StoredImage[] = backup.images.map((image) => ({
    id: image.id,
    width: image.width,
    height: image.height,
    createdAt: image.createdAt,
    original: decodeBlob(image.original, `photo ${image.id}`),
    cutout: image.cutout ? decodeBlob(image.cutout, `photo ${image.id}`) : null,
    crop: image.crop ?? null,
    outline: image.outline ?? null,
    cropped: image.cropped ? decodeBlob(image.cropped, `photo ${image.id}`) : null,
    erase: image.erase ?? null,
    thumbnail: decodeBlob(image.thumbnail, `photo ${image.id}`),
  }));

  const inspiration: InspirationPhoto[] = (backup.inspiration ?? []).map((photo) => ({
    id: photo.id,
    width: photo.width,
    height: photo.height,
    createdAt: photo.createdAt,
    colors: photo.colors,
    blob: decodeBlob(photo.photo, `inspiration photo ${photo.id}`),
    thumbnail: decodeBlob(photo.thumbnail, `inspiration photo ${photo.id}`),
  }));

  const tables = [db.items, db.images, db.outfits, db.stylistFeedback, db.plans, db.styleProfile, db.inspiration];
  await db.transaction('rw', tables, async () => {
    await Promise.all([
      db.items.clear(),
      db.images.clear(),
      db.outfits.clear(),
      db.stylistFeedback.clear(),
      db.plans.clear(),
      db.styleProfile.clear(),
      db.inspiration.clear(),
    ]);
    await db.images.bulkAdd(images);
    await db.items.bulkAdd(backup.items);
    await db.outfits.bulkAdd(backup.outfits);
    // Older backups have no feedback: restore as empty.
    await db.stylistFeedback.bulkAdd(backup.stylistFeedback ?? []);
    // Older backups have no plans: restore as empty.
    await db.plans.bulkAdd(backup.plans ?? []);
    // Older backups have no style profile or inspiration photos: restore as none.
    if (backup.styleProfile) await db.styleProfile.put({ ...backup.styleProfile, key: STYLE_PROFILE_KEY });
    await db.inspiration.bulkAdd(inspiration);
  });
  return summarizeBackup(backup);
}
