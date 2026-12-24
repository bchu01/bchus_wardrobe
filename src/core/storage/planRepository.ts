import { liveQuery, type Subscription } from 'dexie';
import type { OutfitId } from '../models/outfit';
import { isDateKey, normalizePlanNote, type DateKey, type DayPlan } from '../models/plan';
import type { WardrobeDatabase } from './database';

export interface PlanInput {
  outfitId: OutfitId | null;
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

/**
 * Storage boundary for the week planner: at most one plan per local date.
 * Plans are NOT cleaned up when their outfit is deleted; `listPlans`/`observePlans` return `outfitId` as stored, so
 * readers must treat an outfit id that no longer resolves as "outfit was deleted".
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
   * Creates or replaces the plan for `date`. Rejects unknown outfit ids. A plan with no outfit and an empty note is
   * removed instead, and `null` is returned.
   */
  setPlan(date: DateKey, input: PlanInput): Promise<DayPlan | null>;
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
    return this.db.plans.where('date').between(from, to, true, true).toArray();
  }

  observePlans(
    from: DateKey,
    to: DateKey,
    onChange: (plans: DayPlan[]) => void,
    onError: (error: unknown) => void,
  ): Subscription {
    return liveQuery(() => this.listPlans(from, to)).subscribe({ next: onChange, error: onError });
  }

  setPlan(date: DateKey, input: PlanInput): Promise<DayPlan | null> {
    if (!isDateKey(date)) return Promise.reject(new InvalidPlanError(`Invalid date: ${date}`));
    const note = normalizePlanNote(input.note);
    const outfitId = input.outfitId;
    if (outfitId === null && note === '') return this.clearPlan(date).then(() => null);

    return this.db.transaction('rw', this.db.plans, this.db.outfits, async () => {
      if (outfitId !== null && !(await this.db.outfits.get(outfitId))) throw new UnknownOutfitError(outfitId);
      const plan: DayPlan = { date, outfitId, note, updatedAt: this.now().toISOString() };
      await this.db.plans.put(plan);
      return plan;
    });
  }

  async clearPlan(date: DateKey): Promise<void> {
    if (!isDateKey(date)) throw new InvalidPlanError(`Invalid date: ${date}`);
    await this.db.plans.delete(date);
  }
}
