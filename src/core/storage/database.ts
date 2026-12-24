import { Dexie, type EntityTable } from 'dexie';
import type { ClothingItem, StoredImage } from '../models/clothing';
import type { Outfit } from '../models/outfit';
import type { DayPlan } from '../models/plan';
import type { InspirationPhoto, StoredStyleProfile } from '../models/styleProfile';
import type { StylistFeedback } from '../stylist/types';

/**
 * A device-only setting (e.g. the user's own Anthropic API key). Never exported in backups and never
 * cleared by a restore: these belong to this device, not to the wardrobe.
 */
export interface DeviceSetting {
  name: string;
  value: string;
  updatedAt: string;
}

/**
 * IndexedDB schema. Every schema change MUST add a new `this.version(n)` block
 * (never edit an existing one) and, where data changes shape, an `.upgrade()`
 * migration. See tests/database.test.ts.
 */
export const DATABASE_NAME = 'wardrobe';

export class WardrobeDatabase extends Dexie {
  items!: EntityTable<ClothingItem, 'id'>;
  images!: EntityTable<StoredImage, 'id'>;
  outfits!: EntityTable<Outfit, 'id'>;
  stylistFeedback!: EntityTable<StylistFeedback, 'id'>;
  plans!: EntityTable<DayPlan, 'date'>;
  styleProfile!: EntityTable<StoredStyleProfile, 'key'>;
  inspiration!: EntityTable<InspirationPhoto, 'id'>;
  settings!: EntityTable<DeviceSetting, 'name'>;

  constructor(name: string = DATABASE_NAME) {
    super(name);

    // v1 — Phase 1 wardrobe inventory.
    // Only indexed fields are listed; other fields are stored but not indexed.
    this.version(1).stores({
      items: 'id, category, createdAt, updatedAt, *tags',
      images: 'id',
    });

    // v2 — outfits. `*itemIds` lets us find outfits containing an item (used when an item is deleted).
    this.version(2).stores({
      outfits: 'id, createdAt, updatedAt, *itemIds',
    });

    // v3 — smart stylist 👍/👎 feedback. `*itemIds` lets us clean up entries when an item is deleted.
    this.version(3).stores({
      stylistFeedback: 'id, createdAt, *itemIds',
    });

    // v4 — week planner. One row per local date ('YYYY-MM-DD'); `outfitId` may dangle after an outfit is deleted.
    this.version(4).stores({
      plans: 'date, outfitId, updatedAt',
    });

    // v5 — "My style": one style-profile row (key 'me') and inspiration photos analysed on device.
    this.version(5).stores({
      styleProfile: 'key',
      inspiration: 'id, createdAt',
    });

    // v6 — device-only settings keyed by name (the optional AI analysis API key). Not part of backups.
    this.version(6).stores({
      settings: 'name',
    });
  }
}
