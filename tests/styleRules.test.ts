import { describe, expect, it } from 'vitest';
import { COLOR_SWATCHES } from '../src/core/models/clothing';
import { DEFAULT_RULES, InvalidStyleRulesError, findColor, parseStyleRules } from '../src/core/stylist/rules';
import rawRules from '../src/core/stylist/rules/style-rules.json';

/** A deep, mutable copy of the bundled JSON to break in tests. */
function copy(): Record<string, unknown> {
  return JSON.parse(JSON.stringify(rawRules)) as Record<string, unknown>;
}

function at(value: unknown, ...keys: (string | number)[]): Record<string, unknown> {
  let cur: unknown = value;
  keys.forEach((k) => {
    cur = (cur as Record<string | number, unknown>)[k];
  });
  if (typeof cur !== 'object' || cur === null) throw new Error(`no object at ${keys.join('.')}`);
  return cur as Record<string, unknown>;
}

function expectInvalid(value: unknown, pathPart: string): void {
  let caught: unknown;
  try {
    parseStyleRules(value);
  } catch (error) {
    caught = error;
  }
  expect(caught).toBeInstanceOf(InvalidStyleRulesError);
  expect((caught as InvalidStyleRulesError).message).toContain(pathPart);
}

describe('DEFAULT_RULES', () => {
  it('validates and is versioned', () => {
    expect(() => parseStyleRules(rawRules)).not.toThrow();
    expect(DEFAULT_RULES.version).toBeGreaterThanOrEqual(1);
    expect(DEFAULT_RULES.updated).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('resolves every app color swatch', () => {
    Object.keys(COLOR_SWATCHES).forEach((name) => {
      expect(findColor(DEFAULT_RULES, name)?.name, name).toBe(name);
    });
  });

  it('resolves aliases case-insensitively', () => {
    expect(findColor(DEFAULT_RULES, 'Gray')?.name).toBe('grey');
    expect(findColor(DEFAULT_RULES, '  IVORY ')?.name).toBe('cream');
    expect(findColor(DEFAULT_RULES, 'maroon')?.name).toBe('burgundy');
    expect(findColor(DEFAULT_RULES, 'sky   blue')?.name).toBe('light blue');
    expect(findColor(DEFAULT_RULES, 'charcoal')?.neutral).toBe(true);
    expect(findColor(DEFAULT_RULES, 'not-a-color')).toBeUndefined();
    expect(findColor(DEFAULT_RULES, '')).toBeUndefined();
  });

  it('has unique ids', () => {
    const occ = DEFAULT_RULES.occasions.map((o) => o.id);
    const words = DEFAULT_RULES.styleWords.map((w) => w.id);
    expect(new Set(occ).size).toBe(occ.length);
    expect(new Set(words).size).toBe(words.length);
  });

  it('gives every occasion enough keywords and a tip', () => {
    expect(DEFAULT_RULES.occasions.length).toBeGreaterThanOrEqual(15);
    DEFAULT_RULES.occasions.forEach((o) => {
      expect(o.keywords.length, o.id).toBeGreaterThanOrEqual(2);
      expect(o.tip.length, o.id).toBeGreaterThan(10);
    });
  });

  it('formality covers every suggested app style', () => {
    ['casual', 'smart', 'formal', 'sport', 'lounge', 'outdoor'].forEach((style) => {
      expect(DEFAULT_RULES.formality.byStyle[style], style).toBeDefined();
    });
  });

  it('cites sources with https URLs', () => {
    expect(DEFAULT_RULES.sources.length).toBeGreaterThan(0);
    DEFAULT_RULES.sources.forEach((s) => expect(s.url).toMatch(/^https:\/\//));
  });
});

describe('parseStyleRules', () => {
  it('rejects non-objects', () => {
    expectInvalid(null, 'rules');
    expectInvalid([], 'rules');
  });

  it('rejects formality outside 0–3', () => {
    const r = copy();
    at(r, 'formality', 'byKeyword').blazer = 4;
    expectInvalid(r, 'rules.formality.byKeyword.blazer');
  });

  it('rejects an occasion whose min is above max', () => {
    const r = copy();
    at(r, 'occasions', 0).formality = { min: 3, max: 1 };
    expectInvalid(r, 'rules.occasions[0].formality');
  });

  it('rejects unknown seasons and categories', () => {
    const r1 = copy();
    at(r1, 'occasions', 0).seasons = ['monsoon'];
    expectInvalid(r1, 'rules.occasions[0].seasons[0]');

    const r2 = copy();
    at(r2, 'categoryKeywords').socks = ['sock'];
    expectInvalid(r2, 'rules.categoryKeywords.socks');

    const r3 = copy();
    at(r3, 'seasonKeywords').monsoon = ['rain'];
    expectInvalid(r3, 'rules.seasonKeywords.monsoon');
  });

  it('rejects hue out of range', () => {
    const r = copy();
    at(r, 'colors', 0).hue = 400;
    expectInvalid(r, 'rules.colors[0].hue');
  });

  it('rejects empty keywords and wrong types', () => {
    const r1 = copy();
    at(r1, 'occasions', 0).keywords = [];
    expectInvalid(r1, 'rules.occasions[0].keywords');

    const r2 = copy();
    at(r2, 'styleWords', 0).monochrome = 'yes';
    expectInvalid(r2, 'rules.styleWords[0].monochrome');

    const r3 = copy();
    at(r3, 'occasions', 1).keywords = ['Work'];
    expectInvalid(r3, 'rules.occasions[1].keywords[0]');
  });

  it('rejects duplicate color names/aliases and ids', () => {
    const r1 = copy();
    at(r1, 'colors', 1).aliases = ['gray'];
    expectInvalid(r1, 'duplicate color name or alias "gray"');

    const r2 = copy();
    at(r2, 'occasions', 1).id = at(r2, 'occasions', 0).id;
    expectInvalid(r2, 'duplicate occasion id');

    const r3 = copy();
    at(r3, 'styleWords', 1).id = at(r3, 'styleWords', 0).id;
    expectInvalid(r3, 'duplicate style word id');
  });

  it('rejects harmony pairs naming unknown colors', () => {
    const r = copy();
    at(r, 'harmony').goodPairs = [['navy', 'chartreuse-ish']];
    expectInvalid(r, 'rules.harmony.goodPairs[0][1]');
  });

  it('rejects a bad date, version, or all-zero weights', () => {
    const r1 = copy();
    r1.updated = 'last tuesday';
    expectInvalid(r1, 'rules.updated');

    const r2 = copy();
    r2.version = 0;
    expectInvalid(r2, 'rules.version');

    const r3 = copy();
    const w = at(r3, 'weights');
    Object.keys(w).forEach((k) => {
      w[k] = 0;
    });
    expectInvalid(r3, 'rules.weights');
  });
});
