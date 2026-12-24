import { useCallback, useEffect, useMemo, useState } from 'react';
import { usePlanRepository, useStylistFeedbackRepository } from '../../app/RepositoryContext';
import { Button } from '../../components/Button';
import type { ClothingItem, ItemId } from '../../core/models/clothing';
import type { Outfit, OutfitId } from '../../core/models/outfit';
import {
  dayLabel,
  fullDayLabel,
  monthDay,
  normalizePlanNote,
  shortWeekday,
  MAX_PLAN_NOTE_LENGTH,
  type DateKey,
  type DayPlan,
} from '../../core/models/plan';
import { DEFAULT_RULES } from '../../core/stylist/rules';
import type { StylistContext, StylistFeedback } from '../../core/stylist/types';
import {
  planWeek,
  restyleDay,
  type FixedDay,
  type PlannedDay,
  type WeekDayRequest,
} from '../../core/stylist/weekPlanner';
import { Sheet } from '../../components/Sheet';
import { OutfitCollage } from '../outfits/OutfitCollage';
import { resolvePieces, useOutfits } from '../outfits/hooks';
import { albumSourceNote } from '../style-profile/albumCopy';
import { useStyleProfile } from '../style-profile/hooks';
import { useWardrobeItems } from '../wardrobe/hooks';
import wardrobeStyles from '../wardrobe/Wardrobe.module.css';
import { useTodayKey } from './hooks';
import styles from './PlanWeek.module.css';

const DAY_CHIPS = ['Everyday', 'Office', 'Dinner', 'Date night', 'Gym', 'Weekend', 'Event'] as const;
const MAX_REASONS = 2;

interface PlanWeekSheetProps {
  /** The 7 date keys of the shown week. */
  days: DateKey[];
  /** Existing plans in that week. */
  plans: DayPlan[];
  onClose: () => void;
  onSaved: () => void;
}

interface DaySetup {
  /** For a planned day: replace its plan. For an empty day: style it. */
  include: boolean;
  prompt: string;
}

interface PreviewDay {
  date: DateKey;
  prompt: string;
  itemIds: ItemId[];
  reasons: string[];
  /** Every look shown for this day, so Restyle never repeats one. */
  shown: ItemId[][];
  message: string | null;
}

type Status =
  | { kind: 'idle' }
  | { kind: 'styling' }
  | { kind: 'error'; message: string };

/** "Today" / "Tomorrow" / "Yesterday", otherwise "Mon · Dec 28". */
function cardLabel(date: DateKey, today: DateKey): string {
  const label = dayLabel(date, today);
  if (label === 'Today' || label === 'Tomorrow' || label === 'Yesterday') return label;
  return `${shortWeekday(date)} · ${monthDay(date)}`;
}

/** The item set a saved plan stands for: its outfit's pieces, or a styled look's own pieces. */
function planItemIds(plan: DayPlan, outfitsById: ReadonlyMap<OutfitId, Outfit>): ItemId[] {
  if (plan.outfitId) return outfitsById.get(plan.outfitId)?.itemIds ?? [];
  return plan.itemIds ?? [];
}

/** Fill the empty days of a week with distinct looks from the user's own wardrobe, then save them as plans. */
export function PlanWeekSheet({ days, plans, onClose, onSaved }: PlanWeekSheetProps) {
  const planRepository = usePlanRepository();
  const feedbackRepository = useStylistFeedbackRepository();
  const { stylistProfile } = useStyleProfile();
  const today = useTodayKey();
  const items = useWardrobeItems();
  const outfits = useOutfits();

  const wardrobe = useMemo(() => (items.status === 'ready' ? items.data : []), [items]);
  const savedOutfits = useMemo(() => (outfits.status === 'ready' ? outfits.data : []), [outfits]);
  const itemsById = useMemo(() => new Map<ItemId, ClothingItem>(wardrobe.map((i) => [i.id, i])), [wardrobe]);
  const outfitsById = useMemo(() => new Map<OutfitId, Outfit>(savedOutfits.map((o) => [o.id, o])), [savedOutfits]);
  const plansByDate = useMemo(() => new Map<DateKey, DayPlan>(plans.map((p) => [p.date, p])), [plans]);

  const [setup, setSetup] = useState<Record<DateKey, DaySetup>>(() => {
    const initial: Record<DateKey, DaySetup> = {};
    for (const date of days) {
      const planned = plans.some((p) => p.date === date);
      initial[date] = { include: !planned && date >= today, prompt: '' };
    }
    return initial;
  });
  const [step, setStep] = useState<'setup' | 'preview'>('setup');
  const [preview, setPreview] = useState<PreviewDay[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [feedback, setFeedback] = useState<StylistFeedback[]>([]);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const loadFeedback = useCallback(
    () =>
      feedbackRepository.listFeedback().then(setFeedback, (cause: unknown) => {
        // Styling still works without past ratings; it just isn't personalised by them.
        console.error('Loading stylist feedback failed', cause);
        setFeedbackError('Your past ratings couldn’t be loaded, so this week won’t use them.');
      }),
    [feedbackRepository],
  );

  useEffect(() => {
    void loadFeedback();
  }, [loadFeedback]);

  const daySetup = (date: DateKey): DaySetup => setup[date] ?? { include: false, prompt: '' };
  const updateDay = (date: DateKey, change: Partial<DaySetup>) =>
    setSetup((current) => ({ ...current, [date]: { ...daySetup(date), ...change } }));

  const includedDays = days.filter((date) => daySetup(date).include);

  /** Planned days the user keeps: their looks steer the rest of the week away from repeats. */
  const keptFixed = (): FixedDay[] =>
    days.flatMap((date) => {
      const plan = plansByDate.get(date);
      if (!plan || daySetup(date).include) return [];
      const itemIds = planItemIds(plan, outfitsById).filter((id) => itemsById.has(id));
      return itemIds.length > 0 ? [{ date, itemIds }] : [];
    });

  const context = (): StylistContext => ({ wardrobe, savedOutfits, feedback, recent: [], profile: stylistProfile });

  const ready = items.status === 'ready' && outfits.status === 'ready';
  const loadFailed = items.status === 'error' || outfits.status === 'error';
  const styling = status.kind === 'styling';

  const styleWeek = async () => {
    const requests: WeekDayRequest[] = includedDays.map((date) => ({ date, prompt: daySetup(date).prompt.trim() }));
    if (requests.length === 0) return;
    setStatus({ kind: 'styling' });
    setSaveError(null);
    // Let "Styling…" render (and be announced) before the synchronous planner runs.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    try {
      const result = planWeek(DEFAULT_RULES, requests, context(), { fixed: keptFixed() });
      if (!result.ok) {
        setStatus({ kind: 'error', message: result.message });
        return;
      }
      const promptByDate = new Map(requests.map((r) => [r.date, r.prompt]));
      const next = result.days
        .map((day: PlannedDay) => ({ ...day, itemIds: day.itemIds.filter((id) => itemsById.has(id)) }))
        .filter((day) => day.itemIds.length > 0)
        .map<PreviewDay>((day) => ({
          date: day.date,
          prompt: promptByDate.get(day.date) ?? '',
          itemIds: day.itemIds,
          reasons: day.reasons.slice(0, MAX_REASONS),
          shown: [day.itemIds],
          message: null,
        }));
      if (next.length === 0) {
        setStatus({ kind: 'error', message: 'Nothing in your wardrobe fits those days yet. Try different plans.' });
        return;
      }
      setPreview(next);
      setNotes(result.notes);
      setStatus({ kind: 'idle' });
      setStep('preview');
    } catch (cause) {
      console.error('Planning the week failed', cause);
      setStatus({ kind: 'error', message: 'Something went wrong while styling your week. Please try again.' });
    }
  };

  const updatePreview = (date: DateKey, change: (day: PreviewDay) => PreviewDay) =>
    setPreview((list) => list.map((d) => (d.date === date ? change(d) : d)));

  const restyle = (day: PreviewDay) => {
    const others: FixedDay[] = [
      ...keptFixed(),
      ...preview.filter((d) => d.date !== day.date).map((d) => ({ date: d.date, itemIds: d.itemIds })),
    ];
    try {
      const result = restyleDay(DEFAULT_RULES, { date: day.date, prompt: day.prompt }, others, context(), {
        exclude: day.shown,
      });
      const itemIds = result?.itemIds.filter((id) => itemsById.has(id)) ?? [];
      if (!result || itemIds.length === 0) {
        updatePreview(day.date, (d) => ({ ...d, message: 'No other look fits this day. Keep this one or remove the day.' }));
        return;
      }
      updatePreview(day.date, (d) => ({
        ...d,
        itemIds,
        reasons: result.reasons.slice(0, MAX_REASONS),
        shown: [...d.shown, itemIds],
        message: null,
      }));
    } catch (cause) {
      console.error('Restyling a day failed', cause);
      updatePreview(day.date, (d) => ({ ...d, message: 'This day couldn’t be restyled. Please try again.' }));
    }
  };

  const removeDay = (date: DateKey) => setPreview((list) => list.filter((d) => d.date !== date));

  const startOver = () => {
    setStep('setup');
    setPreview([]);
    setNotes([]);
    setSaveError(null);
    setStatus({ kind: 'idle' });
  };

  const save = async () => {
    if (preview.length === 0) return;
    setSaving(true);
    setSaveError(null);
    try {
      await planRepository.setPlans(
        preview.map((day) => ({
          date: day.date,
          input: {
            outfitId: null,
            itemIds: day.itemIds.filter((id) => itemsById.has(id)),
            note: normalizePlanNote(day.prompt).slice(0, MAX_PLAN_NOTE_LENGTH),
          },
        })),
      );
      onSaved();
    } catch (cause) {
      console.error('Saving the week plan failed', cause);
      setSaveError('Your week couldn’t be saved. Some pieces may have been deleted — try restyling and save again.');
      setSaving(false);
    }
  };

  return (
    <Sheet
      title="Plan my week"
      onRequestClose={() => {
        if (!saving) onClose();
      }}
      headerAction={
        step === 'preview' ? (
          <Button onClick={() => void save()} disabled={saving || preview.length === 0} aria-label="Save week">
            {saving ? 'Saving…' : 'Save'}
          </Button>
        ) : undefined
      }
    >
      <div className={styles.body}>
        <p className={styles.disclosure}>
          Looks are styled on this device from your own wardrobe
          {stylistProfile?.ai
            ? `, leaning to your style album. ${albumSourceNote(stylistProfile.ai)}`
            : stylistProfile
              ? ', leaning to your style profile.'
              : '.'}
        </p>

        {!ready && !loadFailed && <p className={styles.muted}>Loading your wardrobe…</p>}
        {loadFailed && (
          <p className={styles.error} role="alert">
            Your wardrobe couldn’t be loaded from this device’s storage. Close and try again.
          </p>
        )}
        {ready && wardrobe.length === 0 && (
          <p className={styles.muted}>Add some clothing to your wardrobe first, then come back to plan your week.</p>
        )}
        {feedbackError && <p className={styles.muted}>{feedbackError}</p>}

        {ready && wardrobe.length > 0 && step === 'setup' && (
          <>
            <h3 className={wardrobeStyles.label}>What’s on this week?</h3>
            <ol className={styles.dayList}>
              {days.map((date) => {
                const plan = plansByDate.get(date);
                const state = daySetup(date);
                const name = fullDayLabel(date);
                const past = date < today;
                const inputId = `plan-week-prompt-${date}`;
                const outfit = plan?.outfitId ? outfitsById.get(plan.outfitId) : undefined;
                const plannedPieces = plan ? resolvePieces(planItemIds(plan, outfitsById), itemsById) : [];
                return (
                  <li key={date} className={styles.setupDay} data-included={state.include ? 'true' : undefined}>
                    <div className={styles.setupHeader}>
                      <h4 className={styles.dayTitle}>
                        <span>{cardLabel(date, today)}</span>
                        {past && <span className={styles.tag}>Past</span>}
                        <span className={styles.visuallyHidden}>{`, ${name}`}</span>
                      </h4>
                      {plan ? (
                        <div className={styles.segmented} role="group" aria-label={`Plan for ${name}`}>
                          <button
                            type="button"
                            className={styles.segment}
                            aria-pressed={!state.include}
                            onClick={() => updateDay(date, { include: false })}
                          >
                            Keep
                          </button>
                          <button
                            type="button"
                            className={styles.segment}
                            aria-pressed={state.include}
                            onClick={() => updateDay(date, { include: true })}
                          >
                            Replace
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          className={styles.toggle}
                          aria-pressed={state.include}
                          aria-label={`Include ${name}`}
                          onClick={() => updateDay(date, { include: !state.include })}
                        >
                          {state.include ? 'Included' : 'Include'}
                        </button>
                      )}
                    </div>

                    {plan && (
                      <div className={styles.current}>
                        {plannedPieces.length > 0 && (
                          <div className={styles.currentCollage}>
                            <OutfitCollage pieces={plannedPieces} layout={outfit?.layout} />
                          </div>
                        )}
                        <div className={styles.currentText}>
                          <span className={styles.currentName}>
                            {outfit ? outfit.name : plan.outfitId ? 'Outfit was deleted' : plannedPieces.length > 0 ? 'Styled look' : 'Note only'}
                          </span>
                          {plan.note && <span className={styles.muted}>{plan.note}</span>}
                        </div>
                      </div>
                    )}

                    {state.include && (
                      <div className={styles.promptField}>
                        <label className={wardrobeStyles.label} htmlFor={inputId}>
                          What’s the day for?
                        </label>
                        <input
                          id={inputId}
                          className={wardrobeStyles.input}
                          value={state.prompt}
                          maxLength={MAX_PLAN_NOTE_LENGTH}
                          placeholder="Optional, e.g. office, dinner with Sam"
                          autoComplete="off"
                          enterKeyHint="done"
                          onChange={(event) => updateDay(date, { prompt: event.target.value })}
                        />
                        <div className={styles.chips} role="group" aria-label={`Quick picks for ${name}`}>
                          {DAY_CHIPS.map((chip) => (
                            <button
                              key={chip}
                              type="button"
                              className={styles.chip}
                              aria-pressed={state.prompt.trim().toLowerCase() === chip.toLowerCase()}
                              onClick={() => updateDay(date, { prompt: chip })}
                            >
                              {chip}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>

            <Button block onClick={() => void styleWeek()} disabled={styling || includedDays.length === 0}>
              {styling
                ? 'Styling…'
                : includedDays.length === 0
                  ? 'Choose days to style'
                  : `Style my week (${includedDays.length} ${includedDays.length === 1 ? 'day' : 'days'})`}
            </Button>
          </>
        )}

        <div role="status" aria-live="polite" className={styles.status}>
          {styling && <p className={styles.muted}>Styling…</p>}
          {status.kind === 'error' && <p className={styles.error}>{status.message}</p>}
        </div>

        {ready && step === 'preview' && (
          <>
            {notes.length > 0 && (
              <ul className={styles.notes}>
                {notes.map((note) => (
                  <li key={note}>{note}</li>
                ))}
              </ul>
            )}

            {preview.length === 0 ? (
              <p className={styles.muted}>No days left to save. Start over to style the week again.</p>
            ) : (
              <ol className={styles.dayList} aria-label="Your week">
                {preview.map((day) => {
                  const pieces = resolvePieces(day.itemIds, itemsById);
                  const name = fullDayLabel(day.date);
                  const headingId = `plan-week-look-${day.date}`;
                  return (
                    <li key={day.date} className={styles.lookCard}>
                      <h4 id={headingId} className={styles.dayTitle}>
                        <span>{cardLabel(day.date, today)}</span>
                        <span className={styles.visuallyHidden}>{`, ${name}`}</span>
                      </h4>
                      {day.prompt && <p className={styles.prompt}>{day.prompt}</p>}
                      <div className={styles.lookBody}>
                        <div className={styles.lookCollage}>
                          <OutfitCollage pieces={pieces} />
                        </div>
                        {day.reasons.length > 0 && (
                          <ul className={styles.reasons}>
                            {day.reasons.map((reason) => (
                              <li key={reason}>{reason}</li>
                            ))}
                          </ul>
                        )}
                      </div>
                      {day.message && (
                        <p className={styles.muted} role="status">
                          {day.message}
                        </p>
                      )}
                      <div className={styles.lookActions}>
                        <Button
                          variant="secondary"
                          aria-label={`Restyle ${name}`}
                          disabled={saving}
                          onClick={() => restyle(day)}
                        >
                          Restyle
                        </Button>
                        <Button
                          variant="ghost"
                          aria-label={`Remove ${name} from this plan`}
                          disabled={saving}
                          onClick={() => removeDay(day.date)}
                        >
                          Remove
                        </Button>
                      </div>
                    </li>
                  );
                })}
              </ol>
            )}

            {saveError && (
              <p className={styles.error} role="alert">
                {saveError}
              </p>
            )}

            <div className={styles.footer}>
              <Button block onClick={() => void save()} disabled={saving || preview.length === 0}>
                {saving ? 'Saving…' : 'Save week'}
              </Button>
              <Button variant="ghost" block onClick={startOver} disabled={saving}>
                Start over
              </Button>
            </div>
          </>
        )}
      </div>
    </Sheet>
  );
}
