/**
 * The updatable list of versatile wardrobe staples used by "Pieces to buy next".
 *
 * staples.json holds the data (which pieces count as staples, their colors, formality and the
 * words that mean you already own one). Everything that loads it goes through parseStaples, a
 * strict validator, so an edited file is rejected with a clear, path-like message instead of
 * producing odd suggestions. Colors must resolve in the style rules (names or aliases) and are
 * stored in their canonical form.
 */
import { CATEGORIES, SEASONS, type Category, type Season } from '../../models/clothing';
import type { Formality, StyleRules } from '../types';
import { DEFAULT_RULES, findColor } from './index';
import rawStaples from './staples.json';

export interface Staple {
  /** Stable id, lowercase, e.g. "white-sneakers". */
  id: string;
  /** Shown to the user, e.g. "White sneakers". */
  label: string;
  category: Category;
  /**
   * Canonical color names (resolved through the style rules). Any of them counts when checking
   * whether you already own the staple; the first is the color used when counting outfits.
   */
  colors: string[];
  formality: Formality;
  styles: string[];
  /** Empty = all seasons. */
  seasons: Season[];
  /** Words in an owned item's name/tags/notes that mean it already IS this kind of piece. */
  keywords: string[];
  /** One short sentence on why the piece is versatile. */
  why: string;
}

export interface StapleCatalog {
  /** Increase whenever the list changes. */
  version: number;
  /** ISO date of the last update. */
  updated: string;
  /**
   * Ranking weight (0–1) for add-on pieces (outerwear, belts, hats, accessories, other). They are
   * counted against outfits you can already make, which inflates their numbers compared with a new
   * top or pair of shoes; this weight keeps the ranking balanced. The shown count is not scaled.
   */
  addOnWeight: number;
  staples: Staple[];
}

export class InvalidStaplesError extends Error {
  readonly path: string;

  constructor(path: string, problem: string) {
    super(`Invalid staples at ${path}: ${problem}`);
    this.name = 'InvalidStaplesError';
    this.path = path;
  }
}

type Obj = Record<string, unknown>;

function fail(path: string, problem: string): never {
  throw new InvalidStaplesError(path, problem);
}

function obj(value: unknown, path: string): Obj {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) fail(path, 'expected an object');
  return value as Obj;
}

function arr(value: unknown, path: string): unknown[] {
  if (!Array.isArray(value)) fail(path, 'expected an array');
  return value;
}

function str(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim() === '') fail(path, 'expected a non-empty string');
  return value;
}

function word(value: unknown, path: string): string {
  const s = str(value, path);
  if (s !== s.trim().toLowerCase()) fail(path, `"${s}" must be lowercase without surrounding spaces`);
  return s;
}

function words(value: unknown, path: string, { nonEmpty = false } = {}): string[] {
  const list = arr(value, path).map((v, i) => word(v, `${path}[${i}]`));
  if (nonEmpty && list.length === 0) fail(path, 'must contain at least one entry');
  return list;
}

function num(value: unknown, path: string, min: number, max: number): number {
  if (typeof value !== 'number' || !Number.isFinite(value)) fail(path, 'expected a number');
  if (value < min || value > max) fail(path, `${value} is outside ${min}–${max}`);
  return value;
}

function int(value: unknown, path: string, min: number, max: number): number {
  const n = num(value, path, min, max);
  if (!Number.isInteger(n)) fail(path, `${n} must be a whole number`);
  return n;
}

function oneOf<T extends string>(value: unknown, options: readonly T[], path: string): T {
  const match = options.find((o) => o === value);
  if (match === undefined) fail(path, `expected one of ${options.join(', ')}`);
  return match;
}

const FIELDS = ['id', 'label', 'category', 'colors', 'formality', 'styles', 'seasons', 'keywords', 'why'] as const;

function parseStaple(value: unknown, path: string, rules: StyleRules): Staple {
  const o = obj(value, path);
  Object.keys(o).forEach((key) => {
    if (!(FIELDS as readonly string[]).includes(key)) fail(`${path}.${key}`, `unknown field "${key}" (expected ${FIELDS.join(', ')})`);
  });
  const id = word(o.id, `${path}.id`);
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id)) fail(`${path}.id`, `"${id}" must be lowercase words joined by hyphens`);
  const colors = words(o.colors, `${path}.colors`, { nonEmpty: true }).map((c, i) => {
    const profile = findColor(rules, c);
    if (!profile) fail(`${path}.colors[${i}]`, `unknown color "${c}" (add it to the style rules first)`);
    return profile.name;
  });
  const level = int(o.formality, `${path}.formality`, 0, 3);
  return {
    id,
    label: str(o.label, `${path}.label`).trim(),
    category: oneOf(o.category, CATEGORIES, `${path}.category`),
    colors: [...new Set(colors)],
    formality: level === 0 ? 0 : level === 1 ? 1 : level === 2 ? 2 : 3,
    styles: words(o.styles, `${path}.styles`),
    seasons: arr(o.seasons, `${path}.seasons`).map((v, i) => oneOf(v, SEASONS, `${path}.seasons[${i}]`)),
    keywords: words(o.keywords, `${path}.keywords`, { nonEmpty: true }),
    why: str(o.why, `${path}.why`).trim(),
  };
}

/**
 * Validates an unknown value (e.g. parsed JSON from an edited staples file) against the style rules
 * (for color names) and returns a fresh, well-typed StapleCatalog. Throws InvalidStaplesError
 * naming the first bad field.
 */
export function parseStaples(value: unknown, rules: StyleRules = DEFAULT_RULES): StapleCatalog {
  const o = obj(value, 'staples');
  const updated = str(o.updated, 'staples.updated');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(updated) || Number.isNaN(Date.parse(updated))) {
    fail('staples.updated', `"${updated}" must be an ISO date like 2026-12-24`);
  }
  const staples = arr(o.staples, 'staples.staples').map((v, i) => parseStaple(v, `staples.staples[${i}]`, rules));
  if (staples.length === 0) fail('staples.staples', 'must contain at least one staple');
  const seen = new Set<string>();
  staples.forEach((s, i) => {
    if (seen.has(s.id)) fail(`staples.staples[${i}].id`, `duplicate staple id "${s.id}"`);
    seen.add(s.id);
  });
  return {
    version: int(o.version, 'staples.version', 1, Number.MAX_SAFE_INTEGER),
    updated,
    addOnWeight: num(o.addOnWeight, 'staples.addOnWeight', 0, 1),
    staples,
  };
}

/** The bundled staples, validated at load time. */
export const DEFAULT_STAPLES: StapleCatalog = parseStaples(rawStaples);
