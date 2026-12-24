import { describe, expect, it } from 'vitest';
import {
  addDays,
  addDaysToKey,
  dayLabel,
  fromDateKey,
  fullDayLabel,
  isDateKey,
  longWeekday,
  normalizePlanNote,
  toLocalDateKey,
  uniqueItemIds,
  weekDays,
  weekRangeLabel,
  withPlanDefaults,
  MAX_PLAN_NOTE_LENGTH,
} from '../src/core/models/plan';

describe('date keys', () => {
  it('uses the local calendar date, not UTC', () => {
    // 23:30 local on Dec 31 is still Dec 31 locally, whatever the UTC date is.
    expect(toLocalDateKey(new Date(2026, 11, 31, 23, 30))).toBe('2026-12-31');
    expect(toLocalDateKey(new Date(2027, 0, 1, 0, 15))).toBe('2027-01-01');
    expect(toLocalDateKey(new Date(987, 2, 5))).toBe('0987-03-05');
  });

  it('round-trips through fromDateKey at local midnight', () => {
    const date = fromDateKey('2026-03-08');
    expect([date.getFullYear(), date.getMonth(), date.getDate(), date.getHours()]).toEqual([2026, 2, 8, 0]);
    expect(toLocalDateKey(date)).toBe('2026-03-08');
  });

  it('validates real calendar dates', () => {
    expect(isDateKey('2028-02-29')).toBe(true);
    expect(isDateKey('2026-02-29')).toBe(false);
    expect(isDateKey('2026-13-01')).toBe(false);
    expect(isDateKey('2026-1-01')).toBe(false);
    expect(isDateKey('2026-01-01T00:00')).toBe(false);
    expect(isDateKey(20260101)).toBe(false);
    expect(() => fromDateKey('nope')).toThrow(RangeError);
  });

  it('adds calendar days across month, year and DST boundaries', () => {
    expect(toLocalDateKey(addDays(new Date(2026, 11, 30, 18), 3))).toBe('2027-01-02');
    expect(addDaysToKey('2026-03-01', -1)).toBe('2026-02-28');
    // Spring-forward / fall-back weeks in common time zones: always exactly one calendar day per step.
    let key = '2026-03-01';
    for (let i = 0; i < 70; i += 1) key = addDaysToKey(key, 1);
    expect(key).toBe('2026-05-10');
    for (let i = 0; i < 70; i += 1) key = addDaysToKey(key, -1);
    expect(key).toBe('2026-03-01');
    key = '2026-10-20';
    for (let i = 0; i < 20; i += 1) key = addDaysToKey(key, 1);
    expect(key).toBe('2026-11-09');
  });
});

describe('weekDays', () => {
  it('returns Monday–Sunday by default', () => {
    // Thursday Dec 24 2026.
    expect(weekDays(new Date(2026, 11, 24, 21))).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
      '2026-12-26',
      '2026-12-27',
    ]);
  });

  it('handles the week start day itself and the last day of the week', () => {
    expect(weekDays(new Date(2026, 11, 21))[0]).toBe('2026-12-21');
    expect(weekDays(new Date(2026, 11, 27, 23, 59))[0]).toBe('2026-12-21');
  });

  it('spans a year boundary', () => {
    expect(weekDays(new Date(2027, 0, 1))).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
      '2027-01-02',
      '2027-01-03',
    ]);
  });

  it('supports Sunday-start weeks', () => {
    const days = weekDays(new Date(2026, 11, 24), 0);
    expect(days[0]).toBe('2026-12-20');
    expect(days[6]).toBe('2026-12-26');
  });
});

describe('labels', () => {
  it('names relative days, otherwise weekday + date', () => {
    expect(dayLabel('2026-12-24', '2026-12-24')).toBe('Today');
    expect(dayLabel('2026-12-25', '2026-12-24')).toBe('Tomorrow');
    expect(dayLabel('2026-12-23', '2026-12-24')).toBe('Yesterday');
    expect(dayLabel('2026-12-28', '2026-12-24')).toBe('Mon 28');
    expect(dayLabel('2027-01-01', '2026-12-31')).toBe('Tomorrow');
  });

  it('formats full day names and week ranges', () => {
    expect(fullDayLabel('2026-12-29')).toBe('Tuesday, Dec 29');
    expect(weekRangeLabel(weekDays(new Date(2027, 0, 1)))).toBe('Dec 28 – Jan 3');
    expect(weekRangeLabel(weekDays(new Date(2026, 11, 2)))).toBe('Nov 30 – Dec 6');
    expect(weekRangeLabel(weekDays(new Date(2026, 11, 9)))).toBe('Dec 7 – 13');
    expect(weekRangeLabel([])).toBe('');
  });
});

describe('normalizePlanNote', () => {
  it('trims and caps notes', () => {
    expect(normalizePlanNote('  Dinner with Sam  ')).toBe('Dinner with Sam');
    expect(normalizePlanNote('x'.repeat(500))).toHaveLength(MAX_PLAN_NOTE_LENGTH);
  });
});

describe('styled look helpers', () => {
  it('dedupes item ids keeping order', () => {
    expect(uniqueItemIds(['a', 'b', 'a', 'c', 'b'])).toEqual(['a', 'b', 'c']);
  });

  it('defaults itemIds to null for older plans and keeps existing ones', () => {
    const base = { date: '2026-12-24', outfitId: null, note: 'x', updatedAt: '2026-12-24T00:00:00Z' };
    expect(withPlanDefaults(base).itemIds).toBeNull();
    expect(withPlanDefaults({ ...base, itemIds: ['a'] }).itemIds).toEqual(['a']);
  });

  it('names the full weekday', () => {
    expect(longWeekday('2026-12-28')).toBe('Monday');
  });
});
