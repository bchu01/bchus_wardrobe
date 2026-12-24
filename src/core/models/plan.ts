import type { ItemId } from './clothing';
import type { OutfitId } from './outfit';

/** A local calendar date, 'YYYY-MM-DD'. Always derived from local (not UTC) date parts. */
export type DateKey = string;

/**
 * What is planned for one day: a saved outfit OR a styled look (a set of wardrobe item ids that is not a saved
 * outfit), never both, and/or a short note. One record per day; `date` is the primary key.
 */
export interface DayPlan {
  date: DateKey;
  /**
   * The planned outfit. May point at an outfit that has since been deleted (outfit deletion does not touch plans);
   * readers must handle a missing outfit, e.g. by offering to clear the plan.
   */
  outfitId: OutfitId | null;
  /**
   * A styled look: unique wardrobe item ids, never empty when set. Like `outfitId`, items may be deleted after the
   * plan is made (item deletion does not touch plans); readers must skip ids that no longer resolve. Absent in
   * records stored before styled looks existed: read those through `withPlanDefaults`.
   */
  itemIds: ItemId[] | null;
  note: string;
  updatedAt: string;
}

/** A plan as it may be stored by older versions of the app (before styled looks). */
export type StoredDayPlan = Omit<DayPlan, 'itemIds'> & { itemIds?: ItemId[] | null };

/** Fills fields missing from older stored plans. */
export function withPlanDefaults(plan: StoredDayPlan): DayPlan {
  return { ...plan, itemIds: plan.itemIds ?? null };
}

/** Removes duplicate item ids, keeping first-seen order. */
export function uniqueItemIds(itemIds: readonly ItemId[]): ItemId[] {
  return [...new Set(itemIds)];
}

export const MAX_PLAN_NOTE_LENGTH = 120;

const DATE_KEY_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/;

const pad = (n: number, width = 2) => String(n).padStart(width, '0');

/** The local calendar date of `date` as 'YYYY-MM-DD'. */
export function toLocalDateKey(date: Date): DateKey {
  return `${pad(date.getFullYear(), 4)}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** True for a well-formed key naming a real calendar date (rejects '2026-02-30'). */
export function isDateKey(value: unknown): value is DateKey {
  if (typeof value !== 'string') return false;
  const match = DATE_KEY_PATTERN.exec(value);
  if (!match) return false;
  const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
  const date = new Date(year, month - 1, day);
  return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day;
}

/** Local midnight of a date key. Throws on a malformed key. */
export function fromDateKey(key: DateKey): Date {
  const match = DATE_KEY_PATTERN.exec(key);
  if (!match || !isDateKey(key)) throw new RangeError(`Not a valid date key: ${key}`);
  return new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
}

/** `date` moved by whole calendar days in local time (safe across DST changes). Returns a new Date at local midnight. */
export function addDays(date: Date, days: number): Date {
  return new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);
}

/** Same as addDays, on date keys. */
export function addDaysToKey(key: DateKey, days: number): DateKey {
  return toLocalDateKey(addDays(fromDateKey(key), days));
}

/**
 * The 7 date keys of the week containing `anchor`, starting on `weekStartsOn` (0 = Sunday … 6 = Saturday; default
 * Monday).
 */
export function weekDays(anchor: Date, weekStartsOn = 1): DateKey[] {
  const offset = (anchor.getDay() - weekStartsOn + 7) % 7;
  const start = addDays(anchor, -offset);
  return Array.from({ length: 7 }, (_, i) => toLocalDateKey(addDays(start, i)));
}

// Fixed English names: the app's UI is English, and this keeps labels deterministic in tests.
const WEEKDAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'] as const;
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'] as const;

const weekdayName = (date: Date) => WEEKDAYS[date.getDay()] ?? '';
const monthName = (date: Date) => MONTHS[date.getMonth()] ?? '';

/** "Today", "Tomorrow", "Yesterday", otherwise "Mon 28". */
export function dayLabel(key: DateKey, todayKey: DateKey): string {
  if (key === todayKey) return 'Today';
  if (key === addDaysToKey(todayKey, 1)) return 'Tomorrow';
  if (key === addDaysToKey(todayKey, -1)) return 'Yesterday';
  const date = fromDateKey(key);
  return `${weekdayName(date).slice(0, 3)} ${date.getDate()}`;
}

/** "Tuesday, Dec 29" — for accessible labels. */
export function fullDayLabel(key: DateKey): string {
  const date = fromDateKey(key);
  return `${weekdayName(date)}, ${monthName(date)} ${date.getDate()}`;
}

/** "Monday" */
export function longWeekday(key: DateKey): string {
  return weekdayName(fromDateKey(key));
}

/** "Mon" */
export function shortWeekday(key: DateKey): string {
  return weekdayName(fromDateKey(key)).slice(0, 3);
}

/** "Dec 28" */
export function monthDay(key: DateKey): string {
  const date = fromDateKey(key);
  return `${monthName(date)} ${date.getDate()}`;
}

/** "Dec 28 – Jan 3" ("Dec 1 – 7" within one month). */
export function weekRangeLabel(days: readonly DateKey[]): string {
  const firstKey = days[0];
  const lastKey = days[days.length - 1];
  if (firstKey === undefined || lastKey === undefined) return '';
  const start = fromDateKey(firstKey);
  const end = fromDateKey(lastKey);
  const endText = start.getMonth() === end.getMonth() ? String(end.getDate()) : monthDay(lastKey);
  return `${monthDay(firstKey)} – ${endText}`;
}

/** Trims and caps a plan note. */
export function normalizePlanNote(note: string): string {
  return note.trim().slice(0, MAX_PLAN_NOTE_LENGTH);
}
