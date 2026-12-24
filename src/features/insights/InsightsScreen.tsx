import { useMemo } from 'react';
import { Button } from '../../components/Button';
import { swatchFor, type ClothingItem } from '../../core/models/clothing';
import { pluralize } from '../../core/utils/format';
import { computeInsights, MISSING_KEY, percentOf, type BreakdownRow, type ItemUsage } from '../../core/services/wardrobeInsights';
import { useOutfits } from '../outfits/hooks';
import { ItemThumbnail } from '../wardrobe/ItemThumbnail';
import { useWardrobeItems } from '../wardrobe/hooks';
import wardrobeStyles from '../wardrobe/Wardrobe.module.css';
import styles from './Insights.module.css';

/** How many unused pieces to show before summarising the rest. */
const UNUSED_PREVIEW = 8;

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
  const failed = items.status === 'error' || outfits.status === 'error';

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

          <Breakdown title="Categories" rows={insights.byCategory} />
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
