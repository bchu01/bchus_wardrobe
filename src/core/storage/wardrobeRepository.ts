import { liveQuery, type Subscription } from 'dexie';
import {
  normalizeDraft,
  type ClothingItem,
  type ClothingItemDraft,
  type CropRect,
  type EraseStroke,
  type ImageId,
  type ItemId,
  type OutlinePoint,
  type StoredImage,
} from '../models/clothing';
import { createId } from '../utils/id';
import type { WardrobeDatabase } from './database';

export interface ProcessedImage {
  original: Blob;
  cutout: Blob | null;
  crop: CropRect | null;
  outline: OutlinePoint[] | null;
  cropped: Blob | null;
  /** Eraser strokes applied to the displayed image; optional so older callers need not set it. */
  erase?: EraseStroke[] | null;
  thumbnail: Blob;
  width: number;
  height: number;
}

/** Storage boundary for wardrobe items. UI code depends on this, not on Dexie. */
export interface WardrobeRepository {
  listItems(): Promise<ClothingItem[]>;
  getItem(id: ItemId): Promise<ClothingItem | undefined>;
  getImage(id: ImageId): Promise<StoredImage | undefined>;
  addItem(draft: ClothingItemDraft, image: ProcessedImage): Promise<ClothingItem>;
  /** Updates an item's metadata and, optionally, replaces its photo (the old image is deleted). */
  updateItem(id: ItemId, draft: ClothingItemDraft, newImage?: ProcessedImage): Promise<ClothingItem>;
  /** Deletes the item, its photo, and its place in any outfits. */
  deleteItem(id: ItemId): Promise<void>;
  /** Emits the full item list (newest first) now and whenever it changes. */
  observeItems(onChange: (items: ClothingItem[]) => void, onError: (error: unknown) => void): Subscription;
}

export class ItemNotFoundError extends Error {
  constructor(id: ItemId) {
    super(`Clothing item ${id} no longer exists.`);
    this.name = 'ItemNotFoundError';
  }
}

export class DexieWardrobeRepository implements WardrobeRepository {
  private readonly db: WardrobeDatabase;
  private readonly now: () => Date;

  constructor(db: WardrobeDatabase, now: () => Date = () => new Date()) {
    this.db = db;
    this.now = now;
  }

  listItems(): Promise<ClothingItem[]> {
    return this.db.items.orderBy('createdAt').reverse().toArray();
  }

  getItem(id: ItemId): Promise<ClothingItem | undefined> {
    return this.db.items.get(id);
  }

  getImage(id: ImageId): Promise<StoredImage | undefined> {
    return this.db.images.get(id);
  }

  async addItem(draft: ClothingItemDraft, image: ProcessedImage): Promise<ClothingItem> {
    const timestamp = this.now().toISOString();
    const storedImage: StoredImage = {
      id: createId(),
      original: image.original,
      cutout: image.cutout,
      crop: image.crop,
      outline: image.outline,
      cropped: image.cropped,
      erase: image.erase ?? null,
      thumbnail: image.thumbnail,
      width: image.width,
      height: image.height,
      createdAt: timestamp,
    };
    const item: ClothingItem = {
      ...normalizeDraft(draft),
      id: createId(),
      imageId: storedImage.id,
      createdAt: timestamp,
      updatedAt: timestamp,
    };

    // Item and image are written atomically: never an item without its photo or vice versa.
    await this.db.transaction('rw', this.db.items, this.db.images, async () => {
      await this.db.images.add(storedImage);
      await this.db.items.add(item);
    });
    return item;
  }

  async updateItem(id: ItemId, draft: ClothingItemDraft, newImage?: ProcessedImage): Promise<ClothingItem> {
    const timestamp = this.now().toISOString();
    return this.db.transaction('rw', this.db.items, this.db.images, async () => {
      const existing = await this.db.items.get(id);
      if (!existing) throw new ItemNotFoundError(id);

      let imageId = existing.imageId;
      if (newImage) {
        imageId = createId();
        await this.db.images.add({ id: imageId, ...newImage, createdAt: timestamp });
        await this.db.images.delete(existing.imageId);
      }

      const updated: ClothingItem = {
        ...existing,
        ...normalizeDraft(draft),
        imageId,
        updatedAt: timestamp,
      };
      await this.db.items.put(updated);
      return updated;
    });
  }

  async deleteItem(id: ItemId): Promise<void> {
    await this.db.transaction('rw', [this.db.items, this.db.images, this.db.outfits, this.db.stylistFeedback], async () => {
      const item = await this.db.items.get(id);
      if (!item) return;
      await this.db.items.delete(id);
      await this.db.images.delete(item.imageId);
      // Outfits only reference owned items: drop the deleted piece from any outfit that used it.
      // The outfit itself is kept (possibly empty) so the user decides whether to delete it.
      const timestamp = this.now().toISOString();
      await this.db.outfits
        .where('itemIds')
        .equals(id)
        .modify((outfit) => {
          outfit.itemIds = outfit.itemIds.filter((itemId) => itemId !== id);
          if (outfit.layout) {
            const pieces = outfit.layout.pieces.filter((piece) => piece.itemId !== id);
            outfit.layout = pieces.length > 0 ? { pieces } : null;
          }
          outfit.updatedAt = timestamp;
        });
      // Stylist feedback likewise only references owned items; entries left with no items are meaningless.
      await this.db.stylistFeedback
        .where('itemIds')
        .equals(id)
        .modify((entry) => {
          entry.itemIds = entry.itemIds.filter((itemId) => itemId !== id);
        });
      await this.db.stylistFeedback.filter((entry) => entry.itemIds.length === 0).delete();
    });
  }

  observeItems(onChange: (items: ClothingItem[]) => void, onError: (error: unknown) => void): Subscription {
    return liveQuery(() => this.listItems()).subscribe({ next: onChange, error: onError });
  }
}
