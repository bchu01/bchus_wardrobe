import { describe, expect, it } from 'vitest';
import {
  autoLayout,
  BOARD_ASPECT,
  copyName,
  groupBySlot,
  normalizeOutfitDraft,
  resolveLayout,
  slotForItem,
  type LayoutPiece,
} from '../src/core/models/outfit';
import { first, makeItem } from './fixtures';

describe('slotForItem', () => {
  it('uses the explicit layer when set', () => {
    expect(slotForItem({ category: 'tops', layer: 'mid' })).toBe('mid');
    expect(slotForItem({ category: 'outerwear', layer: 'mid' })).toBe('mid');
  });

  it('falls back to a category default', () => {
    expect(slotForItem({ category: 'tops', layer: null })).toBe('base');
    expect(slotForItem({ category: 'outerwear', layer: null })).toBe('outer');
    expect(slotForItem({ category: 'shoes', layer: null })).toBe('shoes');
    expect(slotForItem({ category: 'hats', layer: null })).toBe('hat');
    expect(slotForItem({ category: 'belts', layer: null })).toBe('belt');
  });

  it('ignores a layer on non-layered categories', () => {
    expect(slotForItem({ category: 'hats', layer: 'outer' })).toBe('hat');
    expect(slotForItem({ category: 'bottoms', layer: 'base' })).toBe('bottoms');
  });
});

describe('groupBySlot', () => {
  it('orders groups hat → outer → base → belt → bottoms → shoes and omits empty slots', () => {
    const shoes = makeItem({ category: 'shoes' });
    const tee = makeItem({ category: 'tops' });
    const coat = makeItem({ category: 'outerwear' });
    const jeans = makeItem({ category: 'bottoms' });
    const belt = makeItem({ category: 'belts' });
    const cap = makeItem({ category: 'hats' });
    const groups = groupBySlot([shoes, tee, belt, coat, jeans, cap]);
    expect(groups.map((g) => g.slot)).toEqual(['hat', 'outer', 'base', 'belt', 'bottoms', 'shoes']);
    expect(groups[2]?.items).toEqual([tee]);
  });
});

describe('normalizeOutfitDraft', () => {
  it('names untitled outfits and de-duplicates pieces and tags', () => {
    expect(normalizeOutfitDraft({ name: '  ', itemIds: ['a', 'b', 'a'], tags: [' Work', 'work'], notes: ' x ' })).toEqual({
      name: 'Untitled outfit',
      itemIds: ['a', 'b'],
      tags: ['work'],
      notes: 'x',
    });
  });
});

describe('normalizeOutfitDraft layout', () => {
  const base = { name: 'Look', itemIds: ['a', 'b'], tags: [], notes: '' };

  it('omits layout when the draft has none, and keeps null', () => {
    expect('layout' in normalizeOutfitDraft(base)).toBe(false);
    expect(normalizeOutfitDraft({ ...base, layout: null }).layout).toBeNull();
  });

  it('keeps valid pieces in the outfit, clamped, once per item', () => {
    const layout = {
      pieces: [
        { itemId: 'a', x: 1.4, y: -0.2, w: 0.01, z: 2.4 },
        { itemId: 'a', x: 0.1, y: 0.1, w: 0.5, z: 0 },
        { itemId: 'gone', x: 0.5, y: 0.5, w: 0.5, z: 0 },
        { itemId: 'b', x: Number.NaN, y: 0.5, w: 0.5, z: 0 },
      ],
    };
    expect(normalizeOutfitDraft({ ...base, layout }).layout).toEqual({
      pieces: [{ itemId: 'a', x: 1, y: 0, w: 0.1, z: 2 }],
    });
    expect(normalizeOutfitDraft({ ...base, itemIds: ['b'], layout }).layout).toBeNull();
  });
});

/** The piece's box in board-height fractions. */
const box = (p: LayoutPiece) => {
  const h = p.w * BOARD_ASPECT;
  return { left: p.x - p.w / 2, right: p.x + p.w / 2, top: p.y - h / 2, bottom: p.y + h / 2 };
};

function expectOnBoard(pieces: LayoutPiece[]) {
  for (const p of pieces) {
    const b = box(p);
    expect(b.left).toBeGreaterThanOrEqual(-1e-9);
    expect(b.right).toBeLessThanOrEqual(1 + 1e-9);
    expect(b.top).toBeGreaterThanOrEqual(-1e-9);
    expect(b.bottom).toBeLessThanOrEqual(1 + 1e-9);
    expect(Number.isInteger(p.z)).toBe(true);
  }
}

describe('autoLayout', () => {
  it('returns nothing for no items', () => {
    expect(autoLayout([])).toEqual([]);
  });

  it('centers and enlarges a single piece', () => {
    const tee = makeItem({ category: 'tops' });
    const [only, ...rest] = autoLayout([tee]);
    expect(rest).toEqual([]);
    if (!only) throw new Error('expected a piece');
    expect(only.itemId).toBe(tee.id);
    expect(only.x).toBeCloseTo(0.5);
    expect(only.y).toBeCloseTo(0.5);
    expect(only.w).toBeGreaterThan(0.6);
    expectOnBoard([only]);
  });

  it('arranges a full outfit head to toe with accessories to the side', () => {
    const cap = makeItem({ category: 'hats' });
    const coat = makeItem({ category: 'outerwear' });
    const tee = makeItem({ category: 'tops' });
    const belt = makeItem({ category: 'belts' });
    const jeans = makeItem({ category: 'bottoms' });
    const boots = makeItem({ category: 'shoes' });
    const watch = makeItem({ category: 'accessories' });
    const pieces = autoLayout([boots, jeans, watch, tee, belt, coat, cap]);
    const at = (id: string) => {
      const p = pieces.find((x) => x.itemId === id);
      if (!p) throw new Error(`missing ${id}`);
      return p;
    };

    expect(pieces).toHaveLength(7);
    expectOnBoard(pieces);
    expect(at(cap.id).y).toBeLessThan(at(tee.id).y);
    expect(at(tee.id).y).toBeLessThan(at(belt.id).y);
    expect(at(belt.id).y).toBeLessThan(at(jeans.id).y);
    expect(at(jeans.id).y).toBeLessThan(at(boots.id).y);
    expect(at(watch.id).x).toBeGreaterThan(at(tee.id).x);
    // Belt over bottoms, base layer in front of the coat.
    expect(at(belt.id).z).toBeGreaterThan(at(jeans.id).z);
    expect(at(tee.id).z).toBeGreaterThan(at(coat.id).z);
    expect(new Set(pieces.map((p) => p.z)).size).toBe(7);
  });

  it('fans out several items in one slot', () => {
    const shoes = [makeItem({ category: 'shoes' }), makeItem({ category: 'shoes' }), makeItem({ category: 'shoes' })];
    const pieces = autoLayout(shoes);
    expect(new Set(pieces.map((p) => p.x.toFixed(3))).size).toBe(3);
    expectOnBoard(pieces);

    const many = Array.from({ length: 8 }, () => makeItem({ category: 'accessories' }));
    expectOnBoard(autoLayout([makeItem({ category: 'tops' }), ...many]));
  });
});

describe('resolveLayout', () => {
  const tee = makeItem({ category: 'tops' });
  const jeans = makeItem({ category: 'bottoms' });
  const boots = makeItem({ category: 'shoes' });

  it('uses the automatic layout when nothing is saved', () => {
    expect(resolveLayout([tee.id, jeans.id], [tee, jeans], undefined)).toEqual(autoLayout([tee, jeans]));
    expect(resolveLayout([tee.id, jeans.id], [tee, jeans], null)).toEqual(autoLayout([tee, jeans]));
  });

  it('keeps saved positions, adds new pieces on top and drops removed or missing ones', () => {
    const saved = {
      pieces: [
        { itemId: tee.id, x: 0.2, y: 0.3, w: 0.4, z: 5 },
        { itemId: 'removed', x: 0.5, y: 0.5, w: 0.5, z: 9 },
      ],
    };
    const pieces = resolveLayout([tee.id, boots.id, 'deleted-item'], [tee, jeans, boots], saved);

    expect(pieces.map((p) => p.itemId)).toEqual([tee.id, boots.id]);
    expect(first(pieces)).toEqual({ itemId: tee.id, x: 0.2, y: 0.3, w: 0.4, z: 5 });
    expect(pieces[1]?.z).toBe(6);
  });

  it('clamps out-of-range saved values', () => {
    const saved = { pieces: [{ itemId: tee.id, x: -1, y: 3, w: 9, z: 0 }] };
    expect(resolveLayout([tee.id], [tee], saved)).toEqual([{ itemId: tee.id, x: 0, y: 1, w: 1, z: 0 }]);
  });
});

describe('copyName', () => {
  it('produces unique copy names', () => {
    expect(copyName('Dinner', ['Dinner'])).toBe('Dinner (copy)');
    expect(copyName('Dinner', ['Dinner', 'Dinner (copy)'])).toBe('Dinner (copy 2)');
    expect(copyName('Dinner (copy)', ['Dinner', 'Dinner (copy)'])).toBe('Dinner (copy 2)');
  });
});
