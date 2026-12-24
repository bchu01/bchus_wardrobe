import { liveQuery, type Subscription } from 'dexie';
import {
  isAiStyleAnalysis,
  isStyleFormality,
  MAX_INSPIRATION_PHOTOS,
  normalizeStyleProfile,
  STYLE_PROFILE_KEY,
  type InspirationId,
  type InspirationPhoto,
  type NormalizeProfileOptions,
  type PaletteColor,
  type StoredStyleProfile,
  type StyleProfile,
} from '../models/styleProfile';
import { createId } from '../utils/id';
import type { WardrobeDatabase } from './database';

export type StyleProfileInput = Omit<StyleProfile, 'updatedAt'>;

export interface InspirationInput {
  blob: Blob;
  thumbnail: Blob;
  width: number;
  height: number;
  colors: PaletteColor[];
}

export class InvalidStyleProfileError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidStyleProfileError';
  }
}

export class InspirationLimitError extends Error {
  constructor() {
    super(`You can keep up to ${MAX_INSPIRATION_PHOTOS} inspiration photos. Delete some to add more.`);
    this.name = 'InspirationLimitError';
  }
}

/** Storage boundary for "My style": the single style profile and inspiration photos. */
export interface StyleProfileRepository {
  getProfile(): Promise<StyleProfile | null>;
  observeProfile(onChange: (profile: StyleProfile | null) => void, onError: (error: unknown) => void): Subscription;
  /**
   * Normalises (see normalizeStyleProfile) and replaces the profile. `ai` replaces the stored AI analysis when given
   * (null removes it); when omitted, the stored analysis is kept, so retaking the survey never loses it.
   */
  saveProfile(input: StyleProfileInput): Promise<StyleProfile>;
  /** Newest first. */
  listInspiration(): Promise<InspirationPhoto[]>;
  observeInspiration(onChange: (photos: InspirationPhoto[]) => void, onError: (error: unknown) => void): Subscription;
  /** Rejects with InspirationLimitError beyond MAX_INSPIRATION_PHOTOS. */
  addInspiration(input: InspirationInput): Promise<InspirationPhoto>;
  deleteInspiration(id: InspirationId): Promise<void>;
  /** Removes the profile and every inspiration photo. */
  resetStyle(): Promise<void>;
}

export class DexieStyleProfileRepository implements StyleProfileRepository {
  private readonly db: WardrobeDatabase;
  private readonly now: () => Date;
  private readonly options: NormalizeProfileOptions;

  /** `options` lists the known colors / style word ids; unknown values are dropped on save. */
  constructor(db: WardrobeDatabase, options: NormalizeProfileOptions = {}, now: () => Date = () => new Date()) {
    this.db = db;
    this.options = options;
    this.now = now;
  }

  async getProfile(): Promise<StyleProfile | null> {
    const row = await this.db.styleProfile.get(STYLE_PROFILE_KEY);
    return row ? toProfile(row) : null;
  }

  observeProfile(onChange: (profile: StyleProfile | null) => void, onError: (error: unknown) => void): Subscription {
    return liveQuery(() => this.getProfile()).subscribe({ next: onChange, error: onError });
  }

  async saveProfile(input: StyleProfileInput): Promise<StyleProfile> {
    if (
      !Array.isArray(input.favoriteColors) ||
      !Array.isArray(input.avoidColors) ||
      !Array.isArray(input.styleWords) ||
      !(input.formalityLean === null || isStyleFormality(input.formalityLean)) ||
      !(input.ai === undefined || input.ai === null || isAiStyleAnalysis(input.ai))
    ) {
      throw new InvalidStyleProfileError('The style profile is not valid.');
    }
    return this.db.transaction('rw', this.db.styleProfile, async () => {
      const ai = input.ai === undefined ? (await this.db.styleProfile.get(STYLE_PROFILE_KEY))?.ai : input.ai;
      const profile = normalizeStyleProfile(
        { ...input, ...(ai === undefined ? {} : { ai }) },
        this.now().toISOString(),
        this.options,
      );
      await this.db.styleProfile.put({ ...profile, key: STYLE_PROFILE_KEY });
      return profile;
    });
  }

  listInspiration(): Promise<InspirationPhoto[]> {
    return this.db.inspiration.orderBy('createdAt').reverse().toArray();
  }

  observeInspiration(onChange: (photos: InspirationPhoto[]) => void, onError: (error: unknown) => void): Subscription {
    return liveQuery(() => this.listInspiration()).subscribe({ next: onChange, error: onError });
  }

  addInspiration(input: InspirationInput): Promise<InspirationPhoto> {
    if (!(input.width > 0) || !(input.height > 0)) {
      return Promise.reject(new InvalidStyleProfileError('The inspiration photo has no size.'));
    }
    const photo: InspirationPhoto = {
      id: createId(),
      blob: input.blob,
      thumbnail: input.thumbnail,
      width: input.width,
      height: input.height,
      colors: input.colors
        .filter((c) => typeof c.name === 'string' && c.name.length > 0 && c.share > 0)
        .map((c) => ({ name: c.name, share: Math.min(1, c.share) })),
      createdAt: this.now().toISOString(),
    };
    return this.db.transaction('rw', this.db.inspiration, async () => {
      if ((await this.db.inspiration.count()) >= MAX_INSPIRATION_PHOTOS) throw new InspirationLimitError();
      await this.db.inspiration.add(photo);
      return photo;
    });
  }

  async deleteInspiration(id: InspirationId): Promise<void> {
    await this.db.inspiration.delete(id);
  }

  async resetStyle(): Promise<void> {
    await this.db.transaction('rw', this.db.styleProfile, this.db.inspiration, async () => {
      await this.db.styleProfile.clear();
      await this.db.inspiration.clear();
    });
  }
}

function toProfile(row: StoredStyleProfile): StyleProfile {
  return {
    favoriteColors: row.favoriteColors,
    avoidColors: row.avoidColors,
    styleWords: row.styleWords,
    formalityLean: row.formalityLean,
    // Records saved before the AI analysis existed have no `ai` field; keep it absent rather than inventing one.
    ...(row.ai === undefined ? {} : { ai: row.ai }),
    updatedAt: row.updatedAt,
  };
}
