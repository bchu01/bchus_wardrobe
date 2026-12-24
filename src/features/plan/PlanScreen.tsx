import { useMemo, useState } from 'react';
import { useOutfitRepository, usePlanRepository } from '../../app/RepositoryContext';
import { Button } from '../../components/Button';
import type { ClothingItem, ItemId } from '../../core/models/clothing';
import type { Outfit, OutfitId } from '../../core/models/outfit';
import {
  addDays,
  dayLabel,
  fromDateKey,
  fullDayLabel,
  longWeekday,
  monthDay,
  shortWeekday,
  weekDays,
  weekRangeLabel,
  type DateKey,
  type DayPlan,
} from '../../core/models/plan';
import { OutfitCollage } from '../outfits/OutfitCollage';
import { resolvePieces, useOutfits } from '../outfits/hooks';
import { useWardrobeItems } from '../wardrobe/hooks';
import wardrobeStyles from '../wardrobe/Wardrobe.module.css';
import { PlanOutfitSheet } from './PlanOutfitSheet';
import { PlanWeekSheet } from './PlanWeekSheet';
import { usePlans, useTodayKey } from './hooks';
import styles from './Plan.module.css';

/** Assign saved outfits or styled looks to the days of a week. Local-only; no reminders. */
export function PlanScreen({ onGoToOutfits }: { onGoToOutfits: () => void }) {
  const repository = usePlanRepository();
  const outfitRepository = useOutfitRepository();
  const today = useTodayKey();
  const [weekOffset, setWeekOffset] = useState(0);
  const [editing, setEditing] = useState<DateKey | null>(null);
  const [planningWeek, setPlanningWeek] = useState(false);
  const [savingLook, setSavingLook] = useState<DateKey | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const days = useMemo(() => weekDays(addDays(fromDateKey(today), weekOffset * 7)), [today, weekOffset]);
  const from = days[0] ?? today;
  const to = days[days.length - 1] ?? today;

  const plans = usePlans(from, to);
  const outfits = useOutfits();
  const items = useWardrobeItems();

  const itemsById = useMemo(
    () => new Map<ItemId, ClothingItem>(items.status === 'ready' ? items.data.map((i) => [i.id, i]) : []),
    [items],
  );
  const outfitsById = useMemo(
    () => new Map<OutfitId, Outfit>(outfits.status === 'ready' ? outfits.data.map((o) => [o.id, o]) : []),
    [outfits],
  );
  const plansByDate = useMemo(
    () => new Map<DateKey, DayPlan>(plans.status === 'ready' ? plans.data.map((p) => [p.date, p]) : []),
    [plans],
  );

  const failed = plans.status === 'error' || outfits.status === 'error' || items.status === 'error';
  const ready = plans.status === 'ready' && outfits.status === 'ready' && items.status === 'ready';
  const outfitList = outfits.status === 'ready' ? outfits.data : [];
  const hasItems = items.status === 'ready' && items.data.length > 0;
  // Styled looks only need wardrobe items, so the week is usable with items even before any outfit is saved.
  const showWeek = ready && (outfitList.length > 0 || hasItems);
  const editingPlan = editing ? plansByDate.get(editing) : undefined;

  const clear = async (date: DateKey) => {
    setActionError(null);
    try {
      await repository.clearPlan(date);
    } catch (error) {
      console.error('Failed to clear plan', error);
      setActionError(`The plan for ${fullDayLabel(date)} couldn’t be cleared. Please try again.`);
    }
  };

  /** Turns a day's styled look into a saved outfit and points the plan at it. */
  const saveLookAsOutfit = async (plan: DayPlan) => {
    if (!plan.itemIds || savingLook) return;
    const itemIds = plan.itemIds.filter((id) => itemsById.has(id));
    if (itemIds.length === 0) return;
    setActionError(null);
    setSavingLook(plan.date);
    try {
      const outfit = await outfitRepository.createOutfit({
        name: `${longWeekday(plan.date)} look`,
        itemIds,
        tags: ['planned'],
        notes: plan.note,
      });
      await repository.setPlan(plan.date, { outfitId: outfit.id, note: plan.note });
    } catch (error) {
      console.error('Failed to save styled look as an outfit', error);
      setActionError(`The look for ${fullDayLabel(plan.date)} couldn’t be saved as an outfit. Please try again.`);
    } finally {
      setSavingLook(null);
    }
  };

  return (
    <section className={wardrobeStyles.screen} aria-labelledby="plan-title">
      <header className={wardrobeStyles.header}>
        <div>
          <h1 id="plan-title" className={wardrobeStyles.title}>
            Plan
          </h1>
          <p className={wardrobeStyles.subtitle} aria-live="polite">
            {weekRangeLabel(days)}
          </p>
        </div>
        {showWeek && hasItems && (
          <Button onClick={() => setPlanningWeek(true)} aria-label={`Plan my week, ${weekRangeLabel(days)}`}>
            Plan my week
          </Button>
        )}
      </header>

      {!ready && !failed && <p className={wardrobeStyles.message}>Loading your week…</p>}
      {failed && (
        <div className={wardrobeStyles.message} role="alert">
          <p>Your plans couldn’t be loaded from this device’s storage.</p>
          <Button variant="secondary" onClick={() => window.location.reload()}>
            Try again
          </Button>
        </div>
      )}

      {ready && !showWeek && (
        <div className={wardrobeStyles.empty}>
          <h2 className={wardrobeStyles.emptyTitle}>Save an outfit first</h2>
          <p className={wardrobeStyles.emptyText}>
            Plan the week by assigning saved outfits to days. Create or generate a look in Outfits, then come back here.
          </p>
          <Button onClick={onGoToOutfits}>Go to outfits</Button>
        </div>
      )}

      {showWeek && (
        <>
          <nav className={styles.weekNav} aria-label="Week">
            <button
              type="button"
              className={styles.navButton}
              aria-label="Previous week"
              onClick={() => setWeekOffset((w) => w - 1)}
            >
              <span aria-hidden="true">‹</span>
            </button>
            <Button variant="ghost" onClick={() => setWeekOffset(0)} disabled={weekOffset === 0}>
              This week
            </Button>
            <button
              type="button"
              className={styles.navButton}
              aria-label="Next week"
              onClick={() => setWeekOffset((w) => w + 1)}
            >
              <span aria-hidden="true">›</span>
            </button>
          </nav>

          {actionError && (
            <p className={styles.error} role="alert">
              {actionError}
            </p>
          )}

          <ol className={styles.days}>
            {days.map((date) => (
              <li key={date}>
                <DayCard
                  date={date}
                  today={today}
                  plan={plansByDate.get(date)}
                  outfitsById={outfitsById}
                  itemsById={itemsById}
                  canPickOutfit={outfitList.length > 0}
                  savingLook={savingLook === date}
                  onPlan={() => setEditing(date)}
                  onClear={() => void clear(date)}
                  onSaveLook={(plan) => void saveLookAsOutfit(plan)}
                />
              </li>
            ))}
          </ol>
        </>
      )}

      {editing && ready && (
        <PlanOutfitSheet
          key={editing}
          dayName={fullDayLabel(editing)}
          outfits={outfitList}
          itemsById={itemsById}
          initialOutfitId={editingPlan?.outfitId ?? null}
          initialNote={editingPlan?.note ?? ''}
          onSave={async (outfitId, note) => {
            await repository.setPlan(editing, { outfitId, note });
            setEditing(null);
          }}
          onClose={() => setEditing(null)}
        />
      )}

      {planningWeek && showWeek && (
        <PlanWeekSheet
          days={days}
          plans={plans.status === 'ready' ? plans.data : []}
          onClose={() => setPlanningWeek(false)}
          onSaved={() => setPlanningWeek(false)}
        />
      )}
    </section>
  );
}

interface DayCardProps {
  date: DateKey;
  today: DateKey;
  plan: DayPlan | undefined;
  outfitsById: ReadonlyMap<OutfitId, Outfit>;
  itemsById: ReadonlyMap<ItemId, ClothingItem>;
  /** False when there are no saved outfits to pick from (the outfit picker would be empty). */
  canPickOutfit: boolean;
  savingLook: boolean;
  onPlan: () => void;
  onClear: () => void;
  onSaveLook: (plan: DayPlan) => void;
}

function DayCard({
  date,
  today,
  plan,
  outfitsById,
  itemsById,
  canPickOutfit,
  savingLook,
  onPlan,
  onClear,
  onSaveLook,
}: DayCardProps) {
  const name = fullDayLabel(date);
  const label = dayLabel(date, today);
  const relative = label === 'Today' || label === 'Tomorrow' || label === 'Yesterday';
  const outfit = plan?.outfitId ? outfitsById.get(plan.outfitId) : undefined;
  const deleted = Boolean(plan?.outfitId) && !outfit;
  const lookPieces = plan?.itemIds ? resolvePieces(plan.itemIds, itemsById) : null;
  const lookGone = lookPieces !== null && lookPieces.length === 0;
  const planned = outfit !== undefined || deleted || lookPieces !== null;
  const headingId = `plan-day-${date}`;

  return (
    <article
      className={styles.day}
      data-today={date === today ? 'true' : undefined}
      data-past={date < today ? 'true' : undefined}
      aria-labelledby={headingId}
    >
      <h2 id={headingId} className={styles.dayHeading}>
        <span className={styles.dayName}>{relative ? label : shortWeekday(date)}</span>
        <span className={styles.dayDate}>{monthDay(date)}</span>
        {relative && <span className={styles.visuallyHidden}>{`, ${name}`}</span>}
      </h2>

      <div className={styles.dayBody}>
        {outfit && (
          <div className={styles.planned}>
            <div className={styles.plannedCollage}>
              <OutfitCollage pieces={resolvePieces(outfit.itemIds, itemsById)} layout={outfit.layout} />
            </div>
            <div className={styles.plannedText}>
              <span className={styles.outfitName}>{outfit.name}</span>
              {plan?.note && <span className={styles.note}>{plan.note}</span>}
            </div>
          </div>
        )}
        {deleted && (
          <div className={styles.plannedText}>
            <span className={styles.deleted}>Outfit was deleted</span>
            {plan?.note && <span className={styles.note}>{plan.note}</span>}
          </div>
        )}
        {lookPieces !== null && !lookGone && (
          <div className={styles.planned}>
            <div className={styles.plannedCollage}>
              <OutfitCollage pieces={lookPieces} />
            </div>
            <div className={styles.plannedText}>
              <span className={styles.outfitName}>Styled look</span>
              <span className={styles.lookPieces}>{lookPieces.map((p) => p.name).join(' · ')}</span>
              {plan?.note && <span className={styles.note}>{plan.note}</span>}
            </div>
          </div>
        )}
        {lookGone && (
          <div className={styles.plannedText}>
            <span className={styles.deleted}>Pieces were deleted</span>
            {plan?.note && <span className={styles.note}>{plan.note}</span>}
          </div>
        )}
        {plan && !planned && plan.note && <span className={styles.note}>{plan.note}</span>}

        <div className={styles.dayActions}>
          {plan && lookPieces !== null && !lookGone && (
            <Button
              variant="secondary"
              onClick={() => onSaveLook(plan)}
              disabled={savingLook}
              aria-label={`Save the styled look for ${name} as an outfit`}
            >
              {savingLook ? 'Saving…' : 'Save as outfit'}
            </Button>
          )}
          {planned ? (
            <>
              {canPickOutfit && !lookGone && (
                <Button variant="secondary" onClick={onPlan} aria-label={`Change the outfit for ${name}`}>
                  Change
                </Button>
              )}
              <Button variant="ghost" onClick={onClear} aria-label={`Clear the plan for ${name}`}>
                Clear
              </Button>
            </>
          ) : (
            <>
              {canPickOutfit && (
                <Button variant="secondary" onClick={onPlan} aria-label={`Plan an outfit for ${name}`}>
                  Plan an outfit
                </Button>
              )}
              {plan && (
                <Button variant="ghost" onClick={onClear} aria-label={`Clear the note for ${name}`}>
                  Clear
                </Button>
              )}
            </>
          )}
        </div>
      </div>
    </article>
  );
}
