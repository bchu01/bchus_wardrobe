import { useMemo, useState } from 'react';
import { Button } from '../../components/Button';
import { CATEGORY_LABELS, swatchFor, type Category, type ClothingItem } from '../../core/models/clothing';
import { pluralize } from '../../core/utils/format';
import { albumShoppingList, rerankGapsForProfile, type AlbumShoppingItem } from '../../core/services/styleShopping';
import { findWardrobeGaps, type GapSuggestion, type WardrobeGaps } from '../../core/services/wardrobeGaps';
import { computeInsights, MISSING_KEY, percentOf, type BreakdownRow, type ItemUsage } from '../../core/services/wardrobeInsights';
import { DEFAULT_RULES } from '../../core/stylist/rules';
import { DEFAULT_STAPLES } from '../../core/stylist/rules/staples';
import { prepareProfile } from '../../core/stylist/scoring';
import type { StylistProfile } from '../../core/stylist/types';
import { useOutfits } from '../outfits/hooks';
import { albumSourceNote, analysisDate } from '../style-profile/albumCopy';
import { useStyleProfile } from '../style-profile/hooks';
import { MyStyleSheet } from '../style-profile/MyStyleSheet';
import { ItemThumbnail } from '../wardrobe/ItemThumbnail';
import { useWardrobeItems } from '../wardrobe/hooks';
import wardrobeStyles from '../wardrobe/Wardrobe.module.css';
import styles from './Insights.module.css';

/** How many unused pieces to show before summarising the rest. */
const UNUSED_PREVIEW = 8;
/** How many "pieces to buy next" to show. */
const GAP_SUGGESTIONS = 5;
/** Extra staples considered when re-ranking for the user's style, so a good fit can move into view. */
const GAP_RERANK_POOL = 3;

function isCssColor(value: string): boolean {
  return typeof CSS !== 'undefined' && CSS.supports('color', value);
}

/** Wardrobe statistics computed live from the items and outfits on this device. */
export function InsightsScreen({ onGoToWardrobe }: { onGoToWardrobe: () => void }) {
  const items = useWardrobeItems();
  const outfits = useOutfits();

  const insights = useMemo(
    () => (items.status === 'ready' && outfits.status === 'ready' ? computeInsights(items.data, outfits.data) : null),
    [items, outfits],
  );
  const { stylistProfile } = useStyleProfile();
  const gaps = useMemo((): WardrobeGaps | null => {
    if (items.status !== 'ready' || outfits.status !== 'ready' || items.data.length === 0) return null;
    const profile = prepareProfile(stylistProfile, DEFAULT_RULES);
    if (!profile) return findWardrobeGaps(items.data, outfits.data, DEFAULT_RULES, DEFAULT_STAPLES, { limit: GAP_SUGGESTIONS });
    // With a style profile, look at a few more staples and favor ones in the user's colors / album keywords.
    const found = findWardrobeGaps(items.data, outfits.data, DEFAULT_RULES, DEFAULT_STAPLES, {
      limit: GAP_SUGGESTIONS + GAP_RERANK_POOL,
    });
    return { ...found, suggestions: rerankGapsForProfile(found.suggestions, profile).slice(0, GAP_SUGGESTIONS) };
  }, [items, outfits, stylistProfile]);
  const albumPicks = useMemo(
    () => (items.status === 'ready' ? albumShoppingList(stylistProfile?.ai ?? null, items.data, DEFAULT_RULES) : []),
    [items, stylistProfile],
  );
  const failed = items.status === 'error' || outfits.status === 'error';
  const [myStyleOpen, setMyStyleOpen] = useState(false);

  return (
    <section className={wardrobeStyles.screen} aria-labelledby="insights-title">
      <header className={wardrobeStyles.header}>
        <div>
          <h1 id="insights-title" className={wardrobeStyles.title}>
            Insights
          </h1>
          {insights && insights.totalItems > 0 && (
            <p className={wardrobeStyles.subtitle}>
              {pluralize(insights.totalItems, 'piece')} · {pluralize(insights.totalOutfits, 'outfit')}
            </p>
          )}
        </div>
      </header>

      {!insights && !failed && <p className={wardrobeStyles.message}>Loading insights…</p>}
      {failed && (
        <div className={wardrobeStyles.message} role="alert">
          <p>Your wardrobe couldn’t be loaded from this device’s storage.</p>
          <Button variant="secondary" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </div>
      )}

      {insights && insights.totalItems === 0 && (
        <div className={wardrobeStyles.empty}>
          <h2 className={wardrobeStyles.emptyTitle}>Nothing to measure yet</h2>
          <p className={wardrobeStyles.emptyText}>Add clothing and you’ll see what your wardrobe is made of here.</p>
          <Button onClick={onGoToWardrobe}>Go to wardrobe</Button>
        </div>
      )}

      {insights && insights.totalItems > 0 && (
        <div className={styles.sections}>
          <dl className={styles.stats}>
            <Stat label="Pieces" value={String(insights.totalItems)} />
            <Stat label="Outfits" value={String(insights.totalOutfits)} />
            <Stat
              label="Pieces per outfit"
              value={insights.totalOutfits > 0 ? String(insights.averagePiecesPerOutfit) : '–'}
            />
            <Stat
              label="In an outfit"
              value={`${percentOf(insights.totalItems - insights.unused.length, insights.totalItems)}%`}
            />
          </dl>

          <MyStyleCard stylistProfile={stylistProfile} onOpen={() => setMyStyleOpen(true)} />
          <Breakdown title="Categories" rows={insights.byCategory} />
          {gaps && <PiecesToBuy gaps={gaps} albumPicks={albumPicks} stylistProfile={stylistProfile} />}
          <Breakdown
            title="Colors"
            note="Pieces with several colors count once per color."
            rows={insights.byColor}
            swatches
          />
          <Breakdown title="Seasons" note="Pieces can belong to several seasons." rows={insights.bySeason} />
          <Breakdown title="Style" note="Pieces can have several styles." rows={insights.byStyle} />

          {insights.mostUsed.length > 0 && <MostUsed usage={insights.mostUsed} />}
          <Unused items={insights.unused} total={insights.totalItems} hasOutfits={insights.totalOutfits > 0} />
        </div>
      )}
      {myStyleOpen && items.status === 'ready' && (
        <MyStyleSheet wardrobe={items.data} onClose={() => setMyStyleOpen(false)} />
      )}
    </section>
  );
}

/** Entry point to "My style": a one-line status and a button. */
function MyStyleCard({ stylistProfile, onOpen }: { stylistProfile: StylistProfile | null; onOpen: () => void }) {
  return (
    <section className={styles.card} aria-labelledby="insights-my-style">
      <h2 id="insights-my-style" className={styles.cardTitle}>
        My style
      </h2>
      <p className={styles.note}>
        {stylistProfile?.ai
          ? `The stylist is using your style profile and your last style album analysis (${analysisDate(stylistProfile.ai)}).`
          : stylistProfile
          ? 'The stylist is using your style profile.'
          : 'Take a quick picture survey or add inspiration photos so suggestions fit your taste.'}
      </p>
      <Button variant="secondary" onClick={onOpen}>
        {stylistProfile ? 'Edit my style' : 'Set up my style'}
      </Button>
    </section>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className={styles.stat}>
      <dt className={styles.statLabel}>{label}</dt>
      <dd className={styles.statValue}>{value}</dd>
    </div>
  );
}

interface BreakdownProps {
  title: string;
  note?: string;
  rows: BreakdownRow[];
  swatches?: boolean;
}

/** A labelled horizontal bar chart. Bars are decorative; each row's text carries the numbers. */
function Breakdown({ title, note, rows, swatches = false }: BreakdownProps) {
  const headingId = `insights-${title.toLowerCase()}`;
  const max = Math.max(1, ...rows.map((r) => r.count));
  return (
    <section className={styles.card} aria-labelledby={headingId}>
      <h2 id={headingId} className={styles.cardTitle}>
        {title}
      </h2>
      {note && <p className={styles.note}>{note}</p>}
      <ul className={styles.bars}>
        {rows.map((row) => {
          const missing = row.key === MISSING_KEY;
          const swatch = swatches && !missing ? swatchFor(row.key, isCssColor) : null;
          return (
            <li key={row.key} className={styles.barRow} data-missing={missing ? 'true' : undefined}>
              <span className={styles.barLabel}>
                {swatches && !missing && (
                  <span
                    className={styles.swatch}
                    style={swatch ? { background: swatch } : undefined}
                    data-unknown={swatch ? undefined : 'true'}
                    aria-hidden="true"
                  />
                )}
                {row.label}
              </span>
              <span className={styles.barValue}>
                {row.count} <span className={styles.percent}>· {row.percent}%</span>
              </span>
              <span className={styles.track} aria-hidden="true">
                <span className={styles.fill} style={{ width: `${(row.count / max) * 100}%` }} />
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function emptyCategoriesText(categories: readonly Category[]): string {
  const names = categories.map((c) => CATEGORY_LABELS[c].toLowerCase());
  const list = names.length > 1 ? `${names.slice(0, -1).join(', ')} or ${names[names.length - 1] ?? ''}` : (names[0] ?? '');
  const any = categories.length === 1 && categories[0] === 'shoes' ? 'any versatile pair' : 'versatile basics';
  return `You have no ${list} yet — ${any} will add the most outfits.`;
}

/** Missing staples that would unlock the most new outfits. Informational only: no shopping links. */
interface PiecesToBuyProps {
  gaps: WardrobeGaps;
  albumPicks: readonly AlbumShoppingItem[];
  stylistProfile: StylistProfile | null;
}

function PiecesToBuy({ gaps, albumPicks, stylistProfile }: PiecesToBuyProps) {
  if (gaps.suggestions.length === 0 && gaps.emptyCategories.length === 0 && albumPicks.length === 0) return null;
  const ai = stylistProfile?.ai ?? null;
  return (
    <section className={styles.card} aria-labelledby="insights-pieces-to-buy">
      <h2 id="insights-pieces-to-buy" className={styles.cardTitle}>
        Pieces to buy next
      </h2>
      {ai && albumPicks.length > 0 && (
        <section aria-labelledby="insights-album-picks" className={styles.albumPicks}>
          <h3 id="insights-album-picks" className={styles.subTitle}>
            From your style album
          </h3>
          <p className={styles.note}>{albumSourceNote(ai)} Pieces you already own in that color are left out.</p>
          <ul className={styles.gaps}>
            {albumPicks.map((pick, index) => (
              <AlbumPickRow key={`${pick.suggestion.name}-${index}`} pick={pick} />
            ))}
          </ul>
          <h3 className={styles.subTitle}>Versatile staples</h3>
        </section>
      )}
      <p className={styles.note}>
        {stylistProfile
          ? 'Based on your wardrobe and the built-in style rules, leaning to your style. Nothing is sent anywhere.'
          : 'Based on your wardrobe and the built-in style rules. Nothing is sent anywhere.'}
      </p>
      {gaps.emptyCategories.length > 0 && <p className={styles.gapAlert}>{emptyCategoriesText(gaps.emptyCategories)}</p>}
      {gaps.suggestions.length === 0 ? (
        <p className={styles.note}>Your wardrobe already covers the staples we know about.</p>
      ) : (
        <ul className={styles.gaps}>
          {gaps.suggestions.map((suggestion) => (
            <GapRow key={suggestion.staple.id} suggestion={suggestion} />
          ))}
        </ul>
      )}
    </section>
  );
}

function AlbumPickRow({ pick }: { pick: AlbumShoppingItem }) {
  const { suggestion, color, category, pairsWith } = pick;
  const swatch = color ? swatchFor(color, isCssColor) : null;
  return (
    <li className={styles.gap}>
      <div className={styles.gapHeader}>
        <span className={styles.gapLabel}>
          {color && (
            <span className={styles.gapSwatches} aria-hidden="true">
              <span
                className={styles.swatch}
                style={swatch ? { background: swatch } : undefined}
                data-unknown={swatch ? undefined : 'true'}
              />
            </span>
          )}
          {suggestion.name}
        </span>
        {category && <span className={styles.gapBadge}>{CATEGORY_LABELS[category]}</span>}
      </div>
      {suggestion.reason && <p className={styles.gapReason}>{suggestion.reason}</p>}
      {pairsWith.length > 0 && (
        <ul className={styles.gapPairs} aria-label={`Pairs with ${pairsWith.map((i) => i.name || 'Untitled').join(', ')}`}>
          {pairsWith.map((item) => (
            <li key={item.id} className={styles.gapThumb}>
              <ItemThumbnail imageId={item.imageId} alt={item.name || 'Clothing'} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function GapRow({ suggestion }: { suggestion: GapSuggestion }) {
  const { staple, newOutfits, pairsWith, reason } = suggestion;
  return (
    <li className={styles.gap}>
      <div className={styles.gapHeader}>
        <span className={styles.gapLabel}>
          <span className={styles.gapSwatches} aria-hidden="true">
            {staple.colors.slice(0, 3).map((color) => {
              const swatch = swatchFor(color, isCssColor);
              return (
                <span
                  key={color}
                  className={styles.swatch}
                  style={swatch ? { background: swatch } : undefined}
                  data-unknown={swatch ? undefined : 'true'}
                />
              );
            })}
          </span>
          {staple.label}
        </span>
        <span className={styles.gapBadge}>+{pluralize(newOutfits, 'outfit')}</span>
      </div>
      <p className={styles.gapReason}>{reason}.</p>
      <p className={styles.gapWhy}>{staple.why}</p>
      {pairsWith.length > 0 && (
        <ul className={styles.gapPairs} aria-label={`Pairs well with ${pairsWith.map((i) => i.name || 'Untitled').join(', ')}`}>
          {pairsWith.map((item) => (
            <li key={item.id} className={styles.gapThumb}>
              <ItemThumbnail imageId={item.imageId} alt={item.name || 'Clothing'} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

function MostUsed({ usage }: { usage: ItemUsage[] }) {
  return (
    <section className={styles.card} aria-labelledby="insights-most-used">
      <h2 id="insights-most-used" className={styles.cardTitle}>
        Most used in outfits
      </h2>
      <ul className={styles.strip}>
        {usage.map(({ item, outfits }) => (
          <li key={item.id} className={styles.stripItem}>
            <div className={styles.stripMedia}>
              <ItemThumbnail imageId={item.imageId} alt={item.name || 'Clothing'} />
            </div>
            <span className={styles.stripName}>{item.name || 'Untitled'}</span>
            <span className={styles.stripMeta}>{pluralize(outfits, 'outfit')}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Unused({ items, total, hasOutfits }: { items: ClothingItem[]; total: number; hasOutfits: boolean }) {
  const shown = items.slice(0, UNUSED_PREVIEW);
  const rest = items.length - shown.length;
  return (
    <section className={styles.card} aria-labelledby="insights-unused">
      <h2 id="insights-unused" className={styles.cardTitle}>
        Not in any outfit
      </h2>
      {items.length === 0 ? (
        <p className={styles.note}>Every piece is part of at least one saved outfit.</p>
      ) : (
        <>
          <p className={styles.note}>
            {hasOutfits
              ? `${pluralize(items.length, 'piece')} (${percentOf(items.length, total)}%) haven’t been used in a saved outfit yet.`
              : 'Save outfits to see which pieces you style most.'}
          </p>
          {hasOutfits && (
            <ul className={styles.strip}>
              {shown.map((item) => (
                <li key={item.id} className={styles.stripItem}>
                  <div className={styles.stripMedia}>
                    <ItemThumbnail imageId={item.imageId} alt={item.name || 'Clothing'} />
                  </div>
                  <span className={styles.stripName}>{item.name || 'Untitled'}</span>
                </li>
              ))}
              {rest > 0 && <li className={styles.more}>+{rest} more</li>}
            </ul>
          )}
        </>
      )}
    </section>
  );
}
