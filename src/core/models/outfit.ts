import { LAYERED_CATEGORIES, type Category, type ClothingItem, type ItemId, type Layer } from './clothing';

export type OutfitId = string;

/**
 * Display/organization order of an outfit's pieces, top to bottom of a body:
 * hat, outer → mid → base layers, belt, bottoms, shoes, then accessories.
 */
export const OUTFIT_SLOTS = ['hat', 'outer', 'mid', 'base', 'belt', 'bottoms', 'shoes', 'accessories', 'other'] as const;
export type OutfitSlot = (typeof OUTFIT_SLOTS)[number];

export const SLOT_LABELS: Record<OutfitSlot, string> = {
  hat: 'Hat',
  outer: 'Outer layer',
  mid: 'Mid layer',
  base: 'Base layer',
  belt: 'Belt',
  bottoms: 'Bottoms',
  shoes: 'Shoes',
  accessories: 'Accessories',
  other: 'Other',
};

export interface Outfit {
  id: OutfitId;
  name: string;
  /** References to owned items, in the order the user arranged them. */
  itemIds: ItemId[];
  tags: string[];
  notes: string;
  /** How the pieces are arranged on the outfit's collage thumbnail. Absent/null = automatic arrangement. */
  layout?: OutfitLayout | null;
  createdAt: string;
  updatedAt: string;
}

export interface OutfitDraft {
  name: string;
  itemIds: ItemId[];
  tags: string[];
  notes: string;
  /** Omit to leave a stored layout unchanged on update; null resets to the automatic arrangement. */
  layout?: OutfitLayout | null;
}

/**
 * One piece placed on the collage board. The board has a 3:4 (width:height) aspect ratio.
 * `x`/`y` are the piece's center as fractions (0–1) of the board's width/height, `w` is the piece's width as a
 * fraction of the board's width (its box is square, the photo is contain-fitted inside), `z` is the stacking order.
 */
export interface LayoutPiece {
  itemId: ItemId;
  x: number;
  y: number;
  w: number;
  z: number;
}

export interface OutfitLayout {
  pieces: LayoutPiece[];
}

/** Board width ÷ height. */
export const BOARD_ASPECT = 3 / 4;
export const MIN_PIECE_WIDTH = 0.1;
export const MAX_PIECE_WIDTH = 1;

/**
 * Where an item belongs in an outfit. For layered garments (tops, outerwear, other) an explicit
 * layer wins; otherwise the category decides (outerwear → outer layer, tops → base layer).
 */
export function slotForItem(item: Pick<ClothingItem, 'category' | 'layer'>): OutfitSlot {
  if (item.layer && LAYERED_CATEGORIES.includes(item.category)) return item.layer satisfies Layer;
  const byCategory: Record<Category, OutfitSlot> = {
    hats: 'hat',
    belts: 'belt',
    tops: 'base',
    outerwear: 'outer',
    bottoms: 'bottoms',
    shoes: 'shoes',
    accessories: 'accessories',
    other: 'other',
  };
  return byCategory[item.category];
}

export interface SlotGroup<T> {
  slot: OutfitSlot;
  items: T[];
}

/** Groups items by slot in OUTFIT_SLOTS order, keeping the original order within a slot. Empty slots are omitted. */
export function groupBySlot<T extends Pick<ClothingItem, 'category' | 'layer'>>(items: readonly T[]): SlotGroup<T>[] {
  return OUTFIT_SLOTS.map((slot) => ({ slot, items: items.filter((i) => slotForItem(i) === slot) })).filter(
    (g) => g.items.length > 0,
  );
}

/** Trims, de-duplicates and names a draft before saving. A layout keeps only (valid) pieces that are in the outfit. */
export function normalizeOutfitDraft(draft: OutfitDraft): OutfitDraft {
  const itemIds = [...new Set(draft.itemIds)];
  const normalized: OutfitDraft = {
    name: draft.name.trim() || 'Untitled outfit',
    itemIds,
    tags: [...new Set(draft.tags.map((t) => t.trim().toLowerCase()).filter(Boolean))],
    notes: draft.notes.trim(),
  };
  if (draft.layout !== undefined) normalized.layout = draft.layout ? normalizeLayout(draft.layout, itemIds) : null;
  return normalized;
}

/**
 * Keeps the first valid entry per item that is still in `itemIds`, clamped into range.
 * Returns null when nothing usable is left (the collage then uses the automatic arrangement).
 */
export function normalizeLayout(layout: OutfitLayout, itemIds: readonly ItemId[]): OutfitLayout | null {
  const wanted = new Set(itemIds);
  const seen = new Set<ItemId>();
  const pieces: LayoutPiece[] = [];
  for (const piece of layout.pieces) {
    if (!wanted.has(piece.itemId) || seen.has(piece.itemId) || !isFinitePiece(piece)) continue;
    seen.add(piece.itemId);
    pieces.push(clampPiece(piece));
  }
  return pieces.length > 0 ? { pieces } : null;
}

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

function isFinitePiece(piece: LayoutPiece): boolean {
  return [piece.x, piece.y, piece.w, piece.z].every((n) => typeof n === 'number' && Number.isFinite(n));
}

/** Forces a piece's numbers into range: center on the board, sensible width, integer stacking order. */
export function clampPiece(piece: LayoutPiece): LayoutPiece {
  return {
    itemId: piece.itemId,
    x: clamp(piece.x, 0, 1),
    y: clamp(piece.y, 0, 1),
    w: clamp(piece.w, MIN_PIECE_WIDTH, MAX_PIECE_WIDTH),
    z: Math.round(piece.z),
  };
}

type LayoutItem = Pick<ClothingItem, 'id' | 'category' | 'layer'>;

/** Board height in board-width units (the board is 3:4). */
const BOARD_HEIGHT = 1 / BOARD_ASPECT;

/** Stacking: bottoms under tops, belt over both, hat and accessories above everything. */
const SLOT_STACK: Record<OutfitSlot, number> = {
  shoes: 0,
  bottoms: 1,
  outer: 2,
  mid: 3,
  base: 4,
  belt: 5,
  hat: 6,
  accessories: 7,
  other: 8,
};

interface Placement {
  itemId: ItemId;
  slot: OutfitSlot;
  /** Center and size in board-width units (y grows downwards). */
  cx: number;
  cy: number;
  size: number;
}

/** Centers `count` boxes around `center`, `step` apart. */
const spread = (center: number, count: number, step: number, index: number) =>
  center + (index - (count - 1) / 2) * step;

/**
 * A head-to-toe flat-lay arrangement: hat at the top, upper-body layers overlapping in the upper half, belt at the
 * waist, bottoms in the lower half, shoes at the bottom, accessories in a side column. The result is then scaled and
 * centered so any subset (even a single piece) fills the board.
 */
export function autoLayout(items: readonly LayoutItem[]): LayoutPiece[] {
  if (items.length === 0) return [];
  const groups = groupBySlot(items);
  const bySlot = (slots: OutfitSlot[]) => groups.filter((g) => slots.includes(g.slot)).flatMap((g) => g.items);
  const side = bySlot(['accessories', 'other']);
  const columnX = side.length > 0 ? 0.42 : 0.5;
  const placements: Placement[] = [];
  const place = (item: LayoutItem, cx: number, cy: number, size: number) =>
    placements.push({ itemId: item.id, slot: slotForItem(item), cx, cy, size });

  bySlot(['hat']).forEach((item, i, all) => place(item, spread(columnX, all.length, 0.24, i), 0.14, 0.24));

  // Upper-body layers: outer behind, base in front, fanned out so each one stays visible.
  const tops = bySlot(['outer', 'mid', 'base']);
  const topSize = tops.length === 1 ? 0.52 : 0.46;
  tops.forEach((item, i) =>
    place(item, spread(columnX, tops.length, 0.16, i), 0.46 + (i - (tops.length - 1) / 2) * 0.04, topSize),
  );

  bySlot(['belt']).forEach((item, i) => place(item, columnX, 0.72 + i * 0.07, 0.3));

  const bottoms = bySlot(['bottoms']);
  bottoms.forEach((item, i) => place(item, spread(columnX, bottoms.length, 0.16, i), 0.95, 0.46));

  const shoes = bySlot(['shoes']);
  shoes.forEach((item, i) => place(item, spread(columnX, shoes.length, 0.24, i), 1.24, 0.24));

  // Side column, top to bottom, shrinking when there are many accessories.
  const sideSize = Math.min(0.22, 1.1 / Math.max(side.length, 1));
  side.forEach((item, i) => place(item, columnX + 0.42, 0.25 + (i + 0.5) * sideSize * 1.05, sideSize));

  return fitToBoard(placements);
}

/** Scales (up to 2×) and centers the arrangement so it fills ~92% of the board. */
function fitToBoard(placements: Placement[]): LayoutPiece[] {
  const left = Math.min(...placements.map((p) => p.cx - p.size / 2));
  const right = Math.max(...placements.map((p) => p.cx + p.size / 2));
  const top = Math.min(...placements.map((p) => p.cy - p.size / 2));
  const bottom = Math.max(...placements.map((p) => p.cy + p.size / 2));
  const scale = Math.min(2, (0.92 * 1) / (right - left), (0.92 * BOARD_HEIGHT) / (bottom - top));
  const midX = (left + right) / 2;
  const midY = (top + bottom) / 2;
  const stacked = [...placements].sort((a, b) => SLOT_STACK[a.slot] - SLOT_STACK[b.slot]);
  return placements.map((p) =>
    clampPiece({
      itemId: p.itemId,
      x: 0.5 + (p.cx - midX) * scale,
      y: (BOARD_HEIGHT / 2 + (p.cy - midY) * scale) / BOARD_HEIGHT,
      w: p.size * scale,
      z: stacked.indexOf(p),
    }),
  );
}

/**
 * The arrangement to draw for an outfit: saved positions for pieces still in it (in `itemIds` order, skipping ids
 * missing from `items`), automatic positions for pieces added since, stacked on top. Removed pieces are dropped.
 */
export function resolveLayout(
  itemIds: readonly ItemId[],
  items: readonly LayoutItem[],
  layout: OutfitLayout | null | undefined,
): LayoutPiece[] {
  const byId = new Map(items.map((item) => [item.id, item]));
  const present = [...new Set(itemIds)].flatMap((id) => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
  const saved = new Map(
    (layout
      ? (normalizeLayout(
          layout,
          present.map((i) => i.id),
        )?.pieces ?? [])
      : []
    ).map((p) => [p.itemId, p]),
  );
  if (saved.size === 0) return autoLayout(present);
  const auto = new Map(autoLayout(present).map((p) => [p.itemId, p]));
  let nextZ = Math.max(...[...saved.values()].map((p) => p.z)) + 1;
  return present.flatMap((item) => {
    const kept = saved.get(item.id);
    if (kept) return [kept];
    const fresh = auto.get(item.id);
    return fresh ? [{ ...fresh, z: nextZ++ }] : [];
  });
}

/** "Navy look" → "Navy look (copy)", "Navy look (copy)" → "Navy look (copy 2)". */
export function copyName(name: string, existingNames: readonly string[]): string {
  const base = name.replace(/ \(copy(?: \d+)?\)$/, '');
  const taken = new Set(existingNames);
  let candidate = `${base} (copy)`;
  for (let n = 2; taken.has(candidate); n += 1) candidate = `${base} (copy ${n})`;
  return candidate;
}
