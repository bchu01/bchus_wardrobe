import { liveQuery, type Subscription } from 'dexie';
import { copyName, normalizeLayout, normalizeOutfitDraft, type Outfit, type OutfitDraft, type OutfitId } from '../models/outfit';
import { createId } from '../utils/id';
import type { WardrobeDatabase } from './database';

export class OutfitNotFoundError extends Error {
  constructor(id: OutfitId) {
    super(`Outfit ${id} no longer exists.`);
    this.name = 'OutfitNotFoundError';
  }
}

export class UnknownItemsError extends Error {
  constructor(readonly missingIds: string[]) {
    super(`Outfit references items that are not in the wardrobe: ${missingIds.join(', ')}`);
    this.name = 'UnknownItemsError';
  }
}

/** Storage boundary for outfits. Outfits only ever reference items that exist in the wardrobe. */
export interface OutfitRepository {
  listOutfits(): Promise<Outfit[]>;
  getOutfit(id: OutfitId): Promise<Outfit | undefined>;
  createOutfit(draft: OutfitDraft): Promise<Outfit>;
  updateOutfit(id: OutfitId, draft: OutfitDraft): Promise<Outfit>;
  duplicateOutfit(id: OutfitId): Promise<Outfit>;
  deleteOutfit(id: OutfitId): Promise<void>;
  /** Emits all outfits (most recently updated first) now and whenever they change. */
  observeOutfits(onChange: (outfits: Outfit[]) => void, onError: (error: unknown) => void): Subscription;
}

export class DexieOutfitRepository implements OutfitRepository {
  private readonly db: WardrobeDatabase;
  private readonly now: () => Date;

  constructor(db: WardrobeDatabase, now: () => Date = () => new Date()) {
    this.db = db;
    this.now = now;
  }

  listOutfits(): Promise<Outfit[]> {
    return this.db.outfits.orderBy('updatedAt').reverse().toArray();
  }

  getOutfit(id: OutfitId): Promise<Outfit | undefined> {
    return this.db.outfits.get(id);
  }

  createOutfit(draft: OutfitDraft): Promise<Outfit> {
    return this.db.transaction('rw', this.db.outfits, this.db.items, async () => {
      const normalized = normalizeOutfitDraft(draft);
      await this.assertItemsExist(normalized.itemIds);
      const timestamp = this.now().toISOString();
      const outfit: Outfit = { ...normalized, id: createId(), createdAt: timestamp, updatedAt: timestamp };
      await this.db.outfits.add(outfit);
      return outfit;
    });
  }

  updateOutfit(id: OutfitId, draft: OutfitDraft): Promise<Outfit> {
    return this.db.transaction('rw', this.db.outfits, this.db.items, async () => {
      const existing = await this.db.outfits.get(id);
      if (!existing) throw new OutfitNotFoundError(id);
      const normalized = normalizeOutfitDraft(draft);
      await this.assertItemsExist(normalized.itemIds);
      const updated: Outfit = { ...existing, ...normalized, updatedAt: this.now().toISOString() };
      // A draft without a layout keeps the stored one, minus any pieces no longer in the outfit.
      if (draft.layout === undefined && existing.layout) updated.layout = normalizeLayout(existing.layout, normalized.itemIds);
      await this.db.outfits.put(updated);
      return updated;
    });
  }

  duplicateOutfit(id: OutfitId): Promise<Outfit> {
    return this.db.transaction('rw', this.db.outfits, async () => {
      const source = await this.db.outfits.get(id);
      if (!source) throw new OutfitNotFoundError(id);
      const names = (await this.db.outfits.toArray()).map((o) => o.name);
      const timestamp = this.now().toISOString();
      const copy: Outfit = {
        ...source,
        id: createId(),
        name: copyName(source.name, names),
        itemIds: [...source.itemIds],
        tags: [...source.tags],
        ...(source.layout ? { layout: { pieces: source.layout.pieces.map((p) => ({ ...p })) } } : {}),
        createdAt: timestamp,
        updatedAt: timestamp,
      };
      await this.db.outfits.add(copy);
      return copy;
    });
  }

  async deleteOutfit(id: OutfitId): Promise<void> {
    await this.db.outfits.delete(id);
  }

  observeOutfits(onChange: (outfits: Outfit[]) => void, onError: (error: unknown) => void): Subscription {
    return liveQuery(() => this.listOutfits()).subscribe({ next: onChange, error: onError });
  }

  private async assertItemsExist(itemIds: readonly string[]): Promise<void> {
    const found = await this.db.items.bulkGet([...itemIds]);
    const missing = itemIds.filter((_, i) => !found[i]);
    if (missing.length > 0) throw new UnknownItemsError(missing);
  }
}
