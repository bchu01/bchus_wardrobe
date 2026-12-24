import { liveQuery, type Subscription } from 'dexie';
import type { ItemId } from '../models/clothing';
import type { OutfitId } from '../models/outfit';
import {
  isDateKey,
  normalizePlanNote,
  uniqueItemIds,
  withPlanDefaults,
  type DateKey,
  type DayPlan,
} from '../models/plan';
import type { WardrobeDatabase } from './database';

/**
 * What to plan for a day: a saved outfit OR a styled look (`itemIds`), never both, and/or a note.
 * `itemIds` may be omitted (same as null); when given it must be non-empty. Duplicates are removed.
 */
export interface PlanInput {
  outfitId: OutfitId | null;
  itemIds?: ItemId[] | null;
  note: string;
}

export class InvalidPlanError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'InvalidPlanError';
  }
}

export class UnknownOutfitError extends Error {
  readonly outfitId: OutfitId;
  constructor(outfitId: OutfitId) {
    super(`The planned outfit does not exist: ${outfitId}`);
    this.name = 'UnknownOutfitError';
    this.outfitId = outfitId;
  }
}

export class UnknownPlanItemsError extends Error {
  readonly missingIds: ItemId[];
  constructor(missingIds: ItemId[]) {
    super(`The planned look refers to items that are not in the wardrobe: ${missingIds.join(', ')}`);
    this.name = 'UnknownPlanItemsError';
    this.missingIds = missingIds;
  }
}

/** A validated input: either the plan to store, or `null` meaning "nothing planned, delete the day". */
type PreparedPlan = { date: DateKey; plan: DayPlan | null };

/**
 * Storage boundary for the week planner: at most one plan per local date.
 * Plans are NOT cleaned up when their outfit or items are deleted; `listPlans`/`observePlans` return `outfitId` and
 * `itemIds` as stored, so readers must treat ids that no longer resolve as deleted.
 */
export interface PlanRepository {
  /** Plans with `from <= date <= to` (inclusive date keys), oldest first. */
  listPlans(from: DateKey, to: DateKey): Promise<DayPlan[]>;
  observePlans(
    from: DateKey,
    to: DateKey,
    onChange: (plans: DayPlan[]) => void,
    onError: (error: unknown) => void,
  ): Subscription;
  /**
   * Creates or replaces the plan for `date`. Rejects unknown outfit/item ids (UnknownOutfitError /
   * UnknownPlanItemsError) and an outfit together with a styled look (InvalidPlanError). A plan with no outfit, no
   * styled look and an empty note is removed instead, and `null` is returned.
   */
  setPlan(date: DateKey, input: PlanInput): Promise<DayPlan | null>;
  /** Applies `setPlan` to several days atomically: if any entry is invalid, nothing is written. Dates must be unique. */
  setPlans(entries: readonly { date: DateKey; input: PlanInput }[]): Promise<void>;
  clearPlan(date: DateKey): Promise<void>;
}

export class DexiePlanRepository implements PlanRepository {
  private readonly db: WardrobeDatabase;
  private readonly now: () => Date;

  constructor(db: WardrobeDatabase, now: () => Date = () => new Date()) {
    this.db = db;
    this.now = now;
  }

  listPlans(from: DateKey, to: DateKey): Promise<DayPlan[]> {
    if (!isDateKey(from) || !isDateKey(to)) return Promise.reject(new InvalidPlanError('Invalid date range.'));
    if (from > to) return Promise.resolve([]);
    return this.db.plans
      .where('date')
      .between(from, to, true, true)
      .toArray()
      .then((plans) => plans.map(withPlanDefaults));
  }

  observePlans(
    from: DateKey,
    to: DateKey,
    onChange: (plans: DayPlan[]) => void,
    onError: (error: unknown) => void,
  ): Subscription {
    return liveQuery(() => this.listPlans(from, to)).subscribe({ next: onChange, error: onError });
  }

  async setPlan(date: DateKey, input: PlanInput): Promise<DayPlan | null> {
    const prepared = this.prepare(date, input);
    await this.db.transaction('rw', [this.db.plans, this.db.outfits, this.db.items], () => this.write(prepared));
    return prepared.plan;
  }

  async setPlans(entries: readonly { date: DateKey; input: PlanInput }[]): Promise<void> {
    const prepared = entries.map(({ date, input }) => this.prepare(date, input));
    if (new Set(prepared.map((p) => p.date)).size !== prepared.length) {
      throw new InvalidPlanError('Each day can only be planned once.');
    }
    await this.db.transaction('rw', [this.db.plans, this.db.outfits, this.db.items], async () => {
      for (const entry of prepared) await this.write(entry);
    });
  }

  /** Synchronous validation and normalization. Throws InvalidPlanError. */
  private prepare(date: DateKey, input: PlanInput): PreparedPlan {
    if (!isDateKey(date)) throw new InvalidPlanError(`Invalid date: ${date}`);
    const note = normalizePlanNote(input.note);
    const outfitId = input.outfitId;
    const rawItemIds = input.itemIds ?? null;
    const itemIds = rawItemIds === null ? null : uniqueItemIds(rawItemIds);
    if (itemIds !== null && itemIds.length === 0) throw new InvalidPlanError('A styled look needs at least one item.');
    if (outfitId !== null && itemIds !== null) {
      throw new InvalidPlanError('A day can have a saved outfit or a styled look, not both.');
    }
    if (outfitId === null && itemIds === null && note === '') return { date, plan: null };
    return { date, plan: { date, outfitId, itemIds, note, updatedAt: this.now().toISOString() } };
  }

  /** Checks references and writes one prepared plan. Must run inside a rw transaction on plans, outfits and items. */
  private async write({ date, plan }: PreparedPlan): Promise<void> {
    if (plan === null) {
      await this.db.plans.delete(date);
      return;
    }
    if (plan.outfitId !== null && !(await this.db.outfits.get(plan.outfitId))) {
      throw new UnknownOutfitError(plan.outfitId);
    }
    if (plan.itemIds !== null) {
      const ids = plan.itemIds;
      const found = await this.db.items.bulkGet(ids);
      const missing = ids.filter((_, i) => !found[i]);
      if (missing.length > 0) throw new UnknownPlanItemsError(missing);
    }
    await this.db.plans.put(plan);
  }

  async clearPlan(date: DateKey): Promise<void> {
    if (!isDateKey(date)) throw new InvalidPlanError(`Invalid date: ${date}`);
    await this.db.plans.delete(date);
  }
}
