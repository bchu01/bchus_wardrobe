/**
 * The default, offline stylist: parses the prompt with the rules, samples many candidate outfits
 * from the user's REAL wardrobe (weighted towards items that fit the request), scores each with
 * scoreOutfit and returns the best distinct ones. It never invents items — every id returned is
 * checked against the wardrobe — and is deterministic for a given random source.
 */
import { CATEGORY_LABELS, type Category, type ClothingItem, type ItemId } from '../models/clothing';
import { OUTFIT_SLOTS, slotForItem, type OutfitSlot } from '../models/outfit';
import type { RandomSource } from '../services/outfitGenerator';
import { parsePrompt } from './parsePrompt';
import {
  albumKeywordsMatched,
  climateFor,
  fitsSeasons,
  formalityDistance,
  itemMatches,
  keywordFit,
  leatherMatch,
  listWords,
  occasionFor,
  prepareScoring,
  scoreOutfit,
  setKey,
  styleWordsFor,
  type Climate,
  type PreparedScoring,
} from './scoring';
import type { StyleConstraints, StyleRules, StylistContext, StylistProvider, StylistRequest, StylistResult, Suggestion } from './types';

/** Candidate outfits sampled per request (more for bigger wardrobes, capped to stay fast). */
const MIN_CANDIDATES = 60;
const MAX_CANDIDATES = 150;
const MAX_COUNT = 5;
const MAX_REASONS = 3;

const CHANCE = {
  mid: { cold: 0.5, normal: 0.25, warm: 0.05 },
  outer: { cold: 0.8, normal: 0.3, warm: 0.05 },
  belt: { plain: 0.35, dressy: 0.7 },
  matchingBelt: 0.8,
  hat: { plain: 0.15, preferred: 0.6 },
  accessories: { plain: 0.25, preferred: 0.6 },
} as const;

/** Pick weight multipliers for pieces in the user's avoided / favorite ("My style") colors. */
const PROFILE_AVOID_PICK_FACTOR = 0.2;
const PROFILE_LIKE_PICK_FACTOR = 1.4;

/** Pick weight multiplier by formality distance outside the requested range. */
const FORMALITY_PICK_FACTOR = [1, 0.35, 0.05, 0.02] as const;

export function createRulesStylist(rules: StyleRules): StylistProvider {
  return {
    id: 'rules',
    label: 'Offline stylist',
    suggest: (request, context, random = Math.random) => Promise.resolve(suggestOutfits(rules, request, context, random)),
  };
}

/** Synchronous core of the rules stylist (exported for tests and non-async callers). */
export function suggestOutfits(
  rules: StyleRules,
  request: StylistRequest,
  context: StylistContext,
  random: RandomSource = Math.random,
): StylistResult {
  const constraints = parsePrompt(request.prompt, rules);
  const wardrobe = context.wardrobe;
  if (wardrobe.length === 0) {
    return {
      ok: false,
      reason: 'empty-wardrobe',
      constraints,
      message: 'Your wardrobe is empty. Add a few pieces and I can start styling them.',
    };
  }

  const notes: string[] = [];
  const byId = new Map(wardrobe.map((item) => [item.id, item]));
  const requestedFixed = [...new Set([...request.anchorItemIds, ...request.lockedItemIds])];
  const fixed = requestedFixed.flatMap((id) => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
  if (fixed.length < requestedFixed.length) notes.push('Some chosen pieces are no longer in your wardrobe, so I left them out.');
  const fixedIds = new Set(fixed.map((i) => i.id));
  const excluded = new Set(request.excludeItemIds.filter((id) => !fixedIds.has(id)));
  const avoidColors = new Set(constraints.avoidColors);
  const excludedCategories = new Set(constraints.excludeCategories);
  const prepared = prepareScoring(context, rules);

  // Everything the request allows, before season filtering.
  const allowed = wardrobe.filter(
    (item) =>
      !fixedIds.has(item.id) &&
      !excluded.has(item.id) &&
      !excludedCategories.has(item.category) &&
      !prepared.info(item).colors.some((c) => avoidColors.has(c)),
  );

  // Season filter, relaxed per needed category when it would leave nothing of that category.
  const occasion = occasionFor(rules, constraints);
  let pool = allowed;
  if (constraints.seasons.length > 0) {
    const seasonal = allowed.filter((i) => fitsSeasons(i, constraints.seasons));
    const needed = new Set<Category>(['tops', 'bottoms', 'shoes', ...constraints.anchorCategories, ...(occasion?.requireCategories ?? [])]);
    const relaxed = [...needed].filter(
      (category) => !seasonal.some((i) => i.category === category) && allowed.some((i) => i.category === category),
    );
    pool = allowed.filter((i) => fitsSeasons(i, constraints.seasons) || relaxed.includes(i.category));
    if (relaxed.length > 0) {
      notes.push(
        `None of your ${listWords(relaxed.map((c) => CATEGORY_LABELS[c].toLowerCase()))} are marked for ${listWords(constraints.seasons)}, so I relaxed the season filter for ${relaxed.length === 1 ? 'that category' : 'those categories'}.`,
      );
    }
  }

  const replacing = request.lockedItemIds.length > 0 && request.excludeItemIds.length > 0;
  const generator = replacing
    ? replaceGenerator(request, byId, fixed, pool, allowed)
    : lookGenerator(rules, constraints, context, prepared, fixed, pool, notes);
  if (!generator.ok) return { ok: false, reason: 'nothing-matches', constraints, message: generator.message };

  // Sample, de-duplicate and score.
  const attempts = Math.min(MAX_CANDIDATES, Math.max(MIN_CANDIDATES, Math.round(pool.length / 2)));
  const scored = new Map<string, Scored>();
  for (let attempt = 0; attempt < attempts; attempt += 1) {
    const items = generator.build(random);
    if (items.length === 0) continue;
    const key = setKey(items.map((i) => i.id));
    if (scored.has(key)) continue;
    const result = scoreOutfit(items, constraints, rules, context, prepared);
    scored.set(key, { items, score: result.score, reasons: result.reasons });
  }

  // Stable sort: ties keep sampling order, so results are reproducible with a seeded random.
  const ranked = [...scored.values()].sort((a, b) => b.score - a.score);
  const count = Math.min(MAX_COUNT, Math.max(1, Math.round(request.count)));
  const chosen = pickDistinct(ranked, count, fixedIds);

  const anchorNames = request.anchorItemIds.flatMap((id) => {
    const item = byId.get(id);
    return item ? [item.name.toLowerCase()] : [];
  });
  const suggestions: Suggestion[] = chosen
    .map((c) => ({
      itemIds: sortBySlot(c.items).map((i) => i.id),
      score: c.score,
      reasons:
        anchorNames.length > 0 && !replacing
          ? [`Built around your ${listWords(anchorNames)}`, ...c.reasons].slice(0, MAX_REASONS)
          : c.reasons,
    }))
    // Defensive: never return an id that isn't in the wardrobe.
    .filter((s) => s.itemIds.length > 0 && s.itemIds.every((id) => byId.has(id)));

  if (suggestions.length === 0) {
    return {
      ok: false,
      reason: 'nothing-matches',
      constraints,
      message: 'I couldn’t put a look together from those pieces. Try a broader request.',
    };
  }

  if (!replacing && !wardrobe.some((i) => i.category === 'shoes')) notes.push('No shoes in your wardrobe yet.');
  if (suggestions.length < count) {
    notes.push(suggestions.length === 1 ? 'Only one look fits this request.' : `Only ${suggestions.length} different looks fit this request.`);
  }
  if (constraints.unmatched.length > 0) notes.push(`Ignored: ${constraints.unmatched.join(', ')}`);
  if (occasion?.tip) notes.push(occasion.tip);
  for (const rule of styleWordsFor(rules, constraints)) if (rule.tip) notes.push(rule.tip);

  return { ok: true, constraints, suggestions, notes };
}

// ---------------------------------------------------------------- Generators ----

interface Scored {
  items: ClothingItem[];
  score: number;
  reasons: string[];
}

type Generator = { ok: true; build: (random: RandomSource) => ClothingItem[] } | { ok: false; message: string };

/** Replace-a-piece: keep the locked pieces and fill only the slot(s) of the replaced item(s). */
function replaceGenerator(
  request: StylistRequest,
  byId: ReadonlyMap<ItemId, ClothingItem>,
  fixed: readonly ClothingItem[],
  pool: readonly ClothingItem[],
  allowed: readonly ClothingItem[],
): Generator {
  const replaced = request.excludeItemIds.flatMap((id) => {
    const item = byId.get(id);
    return item ? [item] : [];
  });
  const lockedSlots = new Set(fixed.map(slotForItem));
  const options = replaced
    .filter((item) => !lockedSlots.has(slotForItem(item)))
    .map((item) => {
      const slot = slotForItem(item);
      const inPool = pool.filter((i) => slotForItem(i) === slot);
      const inAllowed = allowed.filter((i) => slotForItem(i) === slot);
      const sameCategory = allowed.filter((i) => i.category === item.category);
      const choices = inPool.length > 0 ? inPool : inAllowed.length > 0 ? inAllowed : sameCategory;
      return { item, choices };
    });
  const stuck = options.find((o) => o.choices.length === 0);
  if (stuck) return { ok: false, message: `Nothing else in your wardrobe can replace the ${stuck.item.name.toLowerCase()}.` };
  if (options.length === 0) return { ok: false, message: 'There is no piece to replace in this look.' };
  return {
    ok: true,
    build: (random) => {
      const chosen = [...fixed];
      for (const option of options) {
        const item = pickUniform(
          option.choices.filter((i) => !chosen.includes(i)),
          random,
        );
        if (item) chosen.push(item);
      }
      return chosen;
    },
  };
}

/** A full look: core top + bottoms, shoes, then optional layers, belt, hat and accessory. */
function lookGenerator(
  rules: StyleRules,
  constraints: StyleConstraints,
  context: StylistContext,
  prepared: PreparedScoring,
  fixed: readonly ClothingItem[],
  pool: readonly ClothingItem[],
  notes: string[],
): Generator {
  const occasion = occasionFor(rules, constraints);
  const styleWords = styleWordsFor(rules, constraints);
  const preferKeywords = [...(occasion?.preferKeywords ?? []), ...styleWords.flatMap((s) => s.preferKeywords)];
  const avoidKeywords = [...(occasion?.avoidKeywords ?? []), ...styleWords.flatMap((s) => s.avoidKeywords)];
  const climate: Climate = climateFor(constraints.seasons, rules);
  const maxPieces = Math.max(fixed.length, constraints.maxPieces ?? rules.composition.maxPieces);
  const dressy = (constraints.formality?.min ?? 0) >= 2;

  // Anchor categories ("style these pants") apply only when no specific items were chosen.
  const anchorCategories = fixed.length > 0 ? [] : constraints.anchorCategories;
  for (const category of anchorCategories) {
    if (!pool.some((i) => i.category === category)) {
      const label = CATEGORY_LABELS[category].toLowerCase();
      notes.push(
        context.wardrobe.some((i) => i.category === category)
          ? `None of your ${label} fit this request, so I styled without them.`
          : `You don't have any ${label} yet.`,
      );
    }
  }

  const hasTop = (items: readonly ClothingItem[]) => items.some((i) => i.category === 'tops');
  const hasBottoms = (items: readonly ClothingItem[]) => items.some((i) => i.category === 'bottoms');
  if (fixed.length === 0 && !hasTop(pool) && !hasBottoms(pool)) {
    const ownsCore = context.wardrobe.some((i) => i.category === 'tops' || i.category === 'bottoms');
    return {
      ok: false,
      message: ownsCore
        ? 'None of your tops or bottoms fit this request. Try removing a color, category or season.'
        : 'Add some tops or bottoms first: I build looks around them.',
    };
  }

  // Per-item fitness for weighted picking (the full outfit score still decides the ranking).
  const includeColors = new Set(constraints.includeColors);
  const weights = new Map<ClothingItem, number>();
  for (const item of pool) {
    const info = prepared.info(item);
    let fit = keywordFit(info.words, preferKeywords, avoidKeywords);
    if (constraints.formality) {
      fit *= FORMALITY_PICK_FACTOR[formalityDistance(info.formality, constraints.formality)] ?? 0.02;
    }
    if (info.colors.some((c) => includeColors.has(c))) fit *= 2;
    // "My style": pick fewer pieces in avoided colors (unless asked for) and more in favorite ones.
    const profile = prepared.profile;
    if (profile) {
      if (info.colors.some((c) => profile.avoid.has(c) && !includeColors.has(c))) fit *= PROFILE_AVOID_PICK_FACTOR;
      else if (info.colors.some((c) => profile.favorites.has(c) || profile.palette.has(c) || profile.albumColors.has(c))) {
        fit *= PROFILE_LIKE_PICK_FACTOR;
      }
      // Style album: pieces matching its keywords (wide-leg, loafers…) come up more often.
      if (albumKeywordsMatched(info.words, profile.albumKeywords).length > 0) fit *= rules.styleAlbum.keywordPickFactor;
    }
    weights.set(item, 0.05 + fit * fit);
  }
  const preferredSlot = (slot: OutfitSlot) =>
    pool.some((i) => slotForItem(i) === slot && preferKeywords.some((k) => itemMatches(prepared.info(i).words, k)));
  const required = new Set(occasion?.requireCategories ?? []);
  const hatChance = preferredSlot('hat') || required.has('hats') ? CHANCE.hat.preferred : CHANCE.hat.plain;
  const accessoryChance =
    preferredSlot('accessories') || required.has('accessories') ? CHANCE.accessories.preferred : CHANCE.accessories.plain;
  const beltChance = dressy || required.has('belts') ? CHANCE.belt.dressy : CHANCE.belt.plain;

  return {
    ok: true,
    build: (random) => {
      const chosen = [...fixed];
      const taken = new Set(chosen.map(slotForItem));
      const add = (item: ClothingItem | undefined) => {
        if (!item || chosen.length >= maxPieces) return;
        chosen.push(item);
        taken.add(slotForItem(item));
      };
      const free = (item: ClothingItem) => !taken.has(slotForItem(item)) && !chosen.includes(item);
      const ofSlot = (slot: OutfitSlot) => pool.filter((i) => slotForItem(i) === slot && free(i));
      const weighted = (items: readonly ClothingItem[]) => pickWeighted(items, (i) => weights.get(i) ?? 0.05, random);

      for (const category of anchorCategories) {
        if (!chosen.some((i) => i.category === category)) add(weighted(pool.filter((i) => i.category === category && free(i))));
      }
      if (!hasTop(chosen)) {
        const tops = pool.filter((i) => i.category === 'tops' && free(i));
        const baseTops = tops.filter((i) => slotForItem(i) === 'base');
        add(weighted(baseTops.length > 0 ? baseTops : tops));
      }
      if (!taken.has('bottoms')) add(weighted(ofSlot('bottoms')));
      if (!taken.has('shoes')) add(weighted(ofSlot('shoes')));
      if (required.has('outerwear') || random() < CHANCE.outer[climate]) add(weighted(ofSlot('outer')));
      if (random() < CHANCE.mid[climate]) add(weighted(ofSlot('mid')));
      if (taken.has('bottoms') && random() < beltChance) {
        const belts = ofSlot('belt');
        const shoes = chosen.find((i) => i.category === 'shoes');
        const matching = shoes ? belts.filter((belt) => leatherMatch([belt, shoes], rules, prepared)?.match === true) : [];
        add(weighted(matching.length > 0 && random() < CHANCE.matchingBelt ? matching : belts));
      }
      if (random() < hatChance) add(weighted(ofSlot('hat')));
      if (random() < accessoryChance) add(weighted(ofSlot('accessories')));
      return chosen;
    },
  };
}

// ---------------------------------------------------------------- Helpers ----

/** Best-first, preferring looks that differ by more than a single swap; then any distinct set. */
function pickDistinct(ranked: readonly Scored[], count: number, fixedIds: ReadonlySet<ItemId>): Scored[] {
  const chosen: Scored[] = [];
  const freeIds = (c: Scored) => new Set(c.items.map((i) => i.id).filter((id) => !fixedIds.has(id)));
  const difference = (a: ReadonlySet<ItemId>, b: ReadonlySet<ItemId>) =>
    [...a].filter((id) => !b.has(id)).length + [...b].filter((id) => !a.has(id)).length;
  for (const minDifference of [3, 1]) {
    for (const candidate of ranked) {
      if (chosen.length >= count) return chosen;
      if (chosen.includes(candidate)) continue;
      const ids = freeIds(candidate);
      if (chosen.every((c) => difference(freeIds(c), ids) >= minDifference)) chosen.push(candidate);
    }
  }
  return chosen;
}

function pickWeighted<T>(values: readonly T[], weightOf: (value: T) => number, random: RandomSource): T | undefined {
  if (values.length === 0) return undefined;
  const total = values.reduce((sum, v) => sum + Math.max(0, weightOf(v)), 0);
  if (total <= 0) return pickUniform(values, random);
  let target = random() * total;
  for (const value of values) {
    target -= Math.max(0, weightOf(value));
    if (target < 0) return value;
  }
  return values[values.length - 1];
}

function pickUniform<T>(values: readonly T[], random: RandomSource): T | undefined {
  if (values.length === 0) return undefined;
  return values[Math.min(values.length - 1, Math.max(0, Math.floor(random() * values.length)))];
}

function sortBySlot(items: readonly ClothingItem[]): ClothingItem[] {
  return [...items].sort((a, b) => OUTFIT_SLOTS.indexOf(slotForItem(a)) - OUTFIT_SLOTS.indexOf(slotForItem(b)));
}
