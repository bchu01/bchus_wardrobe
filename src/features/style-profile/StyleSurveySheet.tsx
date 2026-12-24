import { useMemo, useState } from 'react';
import { useStyleProfileRepository, useStylistFeedbackRepository } from '../../app/RepositoryContext';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { COLOR_SWATCHES, SUGGESTED_COLORS, type ClothingItem, type ItemId } from '../../core/models/clothing';
import {
  STYLE_FORMALITY_LABELS,
  STYLE_FORMALITY_LEVELS,
  type StyleFormality,
  type StyleProfile,
} from '../../core/models/styleProfile';
import { DEFAULT_RULES } from '../../core/stylist/rules';
import { buildThisOrThat, thisOrThatPrompt, type ThisOrThatPair } from '../../core/stylist/thisOrThat';
import { OutfitCollage } from '../outfits/OutfitCollage';
import { resolvePieces } from '../outfits/hooks';
import { AestheticArt } from './AestheticArt';
import styles from './StyleProfile.module.css';

type StepId = 'love' | 'avoid' | 'aesthetic' | 'dressed' | 'thisOrThat';

const STEP_TITLES: Record<StepId, string> = {
  love: 'Colors you love',
  avoid: 'Colors you avoid',
  aesthetic: 'Your aesthetic',
  dressed: 'Usually dressed',
  thisOrThat: 'This or that',
};

const STEP_HINTS: Record<StepId, string> = {
  love: 'Pick any colors you like to wear.',
  avoid: 'Pick colors you’d rather not wear. Suggestions will mostly leave them out.',
  aesthetic: 'Pick the looks that feel like you.',
  dressed: 'How dressed up are you on a typical day?',
  thisOrThat: 'Two looks from your own wardrobe. Tap the one you’d rather wear.',
};

const FORMALITY_HINTS: Record<StyleFormality, string> = {
  0: 'Sweats, leggings, comfy knits',
  1: 'Jeans, tees, sneakers',
  2: 'Chinos, shirts, a smart layer',
  3: 'Tailoring, dresses, leather shoes',
};

interface StyleSurveySheetProps {
  wardrobe: readonly ClothingItem[];
  /** Current answers, used as the starting point (editable). */
  initial: StyleProfile | null;
  onSaved: () => void;
  onClose: () => void;
}

/** A short, skippable picture survey that teaches the stylist the user's taste. */
export function StyleSurveySheet({ wardrobe, initial, onSaved, onClose }: StyleSurveySheetProps) {
  const profileRepository = useStyleProfileRepository();
  const feedbackRepository = useStylistFeedbackRepository();
  const [favorites, setFavorites] = useState<string[]>(initial?.favoriteColors ?? []);
  const [avoid, setAvoid] = useState<string[]>(initial?.avoidColors ?? []);
  const [styleWords, setStyleWords] = useState<string[]>(initial?.styleWords ?? []);
  const [lean, setLean] = useState<StyleFormality | null>(initial?.formalityLean ?? null);
  const [picks, setPicks] = useState<Record<string, 'a' | 'b'>>({});
  const [stepIndex, setStepIndex] = useState(0);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Built once per survey from the user's own pieces.
  const [pairs] = useState<ThisOrThatPair[]>(() => buildThisOrThat(DEFAULT_RULES, wardrobe));
  const itemsById = useMemo(() => new Map<ItemId, ClothingItem>(wardrobe.map((i) => [i.id, i])), [wardrobe]);
  const steps: StepId[] = pairs.length > 0 ? ['love', 'avoid', 'aesthetic', 'dressed', 'thisOrThat'] : ['love', 'avoid', 'aesthetic', 'dressed'];
  const step = steps[Math.min(stepIndex, steps.length - 1)] ?? 'love';
  const last = stepIndex >= steps.length - 1;

  const change = <T,>(set: (value: T) => void) => (value: T) => {
    set(value);
    setDirty(true);
  };
  const toggle = (list: string[], value: string) => (list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  const answered: Record<StepId, boolean> = {
    love: favorites.length > 0,
    avoid: avoid.length > 0,
    aesthetic: styleWords.length > 0,
    dressed: lean !== null,
    thisOrThat: Object.keys(picks).length > 0,
  };

  const close = () => {
    if (saving) return;
    if (dirty && !window.confirm('Discard your answers?')) return;
    onClose();
  };

  const save = async () => {
    setSaving(true);
    setError(null);
    try {
      await profileRepository.saveProfile({ favoriteColors: favorites, avoidColors: avoid, styleWords, formalityLean: lean });
    } catch (cause) {
      console.error('Saving the style profile failed', cause);
      setError('Your answers couldn’t be saved. Please try again.');
      setSaving(false);
      return;
    }
    try {
      for (const pair of pairs) {
        const pick = picks[pair.id];
        if (!pick) continue;
        const [chosen, other] = pick === 'a' ? [pair.a, pair.b] : [pair.b, pair.a];
        const prompt = thisOrThatPrompt(pair);
        await feedbackRepository.addFeedback({ itemIds: chosen.itemIds, rating: 'up', prompt });
        await feedbackRepository.addFeedback({ itemIds: other.itemIds, rating: 'down', prompt });
      }
    } catch (cause) {
      console.error('Saving style survey picks failed', cause);
      setError('Your answers were saved, but some look picks couldn’t be. You can close the survey.');
      setDirty(false);
      setSaving(false);
      return;
    }
    onSaved();
  };

  return (
    <Sheet title="Style survey" onRequestClose={close}>
      <div className={styles.layout}>
        <div className={styles.section}>
          <p className={styles.progress}>
            Step {stepIndex + 1} of {steps.length}
          </p>
          <h3 className={styles.stepTitle}>{STEP_TITLES[step]}</h3>
          <p className={styles.muted}>{STEP_HINTS[step]}</p>
        </div>

        {(step === 'love' || step === 'avoid') && (
          <ColorStep
            label={STEP_TITLES[step]}
            selected={step === 'love' ? favorites : avoid}
            onToggle={(color) => {
              if (step === 'love') {
                change(setFavorites)(toggle(favorites, color));
                setAvoid((list) => list.filter((c) => c !== color));
              } else {
                change(setAvoid)(toggle(avoid, color));
                setFavorites((list) => list.filter((c) => c !== color));
              }
            }}
          />
        )}

        {step === 'aesthetic' && (
          <ul className={styles.cardGrid} aria-label={STEP_TITLES.aesthetic}>
            {DEFAULT_RULES.styleWords.map((rule) => (
              <li key={rule.id}>
                <button
                  type="button"
                  className={styles.pick}
                  aria-pressed={styleWords.includes(rule.id)}
                  onClick={() => change(setStyleWords)(toggle(styleWords, rule.id))}
                >
                  <span className={styles.art}>
                    <AestheticArt rule={rule} />
                  </span>
                  {rule.label}
                </button>
              </li>
            ))}
          </ul>
        )}

        {step === 'dressed' && (
          <ul className={styles.levelGrid} aria-label={STEP_TITLES.dressed}>
            {STYLE_FORMALITY_LEVELS.map((level) => (
              <li key={level}>
                <button
                  type="button"
                  className={`${styles.pick} ${styles.levelPick}`}
                  aria-pressed={lean === level}
                  onClick={() => change(setLean)(lean === level ? null : level)}
                >
                  {STYLE_FORMALITY_LABELS[level]}
                  <span className={styles.levelHint}>{FORMALITY_HINTS[level]}</span>
                </button>
              </li>
            ))}
          </ul>
        )}

        {step === 'thisOrThat' && (
          <ol className={styles.pairList} aria-label={STEP_TITLES.thisOrThat}>
            {pairs.map((pair, index) => (
              <li key={pair.id}>
                <div className={styles.pair} role="group" aria-label={`Pair ${index + 1}`}>
                  {(['a', 'b'] as const).map((side) => {
                    const lookOption = pair[side];
                    return (
                      <button
                        key={side}
                        type="button"
                        className={`${styles.pick} ${styles.pairLook}`}
                        aria-pressed={picks[pair.id] === side}
                        aria-label={`${lookOption.label} look`}
                        onClick={() => {
                          setPicks((current) => ({ ...current, [pair.id]: side }));
                          setDirty(true);
                        }}
                      >
                        <OutfitCollage pieces={resolvePieces(lookOption.itemIds, itemsById)} />
                        {lookOption.label}
                      </button>
                    );
                  })}
                </div>
              </li>
            ))}
          </ol>
        )}

        {last && pairs.length === 0 && (
          <p className={styles.muted}>Add a few more tops, bottoms and shoes to unlock “This or that” with your own looks.</p>
        )}

        {error && (
          <p className={styles.error} role="alert">
            {error}
          </p>
        )}

        <div className={styles.footer}>
          {stepIndex > 0 ? (
            <Button variant="ghost" onClick={() => setStepIndex((i) => i - 1)} disabled={saving}>
              Back
            </Button>
          ) : (
            <span />
          )}
          {last ? (
            <Button onClick={() => void save()} disabled={saving}>
              {saving ? 'Saving…' : 'Save'}
            </Button>
          ) : (
            <Button variant={answered[step] ? 'primary' : 'secondary'} onClick={() => setStepIndex((i) => i + 1)}>
              {answered[step] ? 'Next' : 'Skip'}
            </Button>
          )}
        </div>
      </div>
    </Sheet>
  );
}

/** Picking a color here removes it from the opposite list (a color can't be loved and avoided). */
function ColorStep({
  label,
  selected,
  onToggle,
}: {
  label: string;
  selected: readonly string[];
  onToggle: (color: string) => void;
}) {
  return (
    <ul className={styles.swatchGrid} aria-label={label}>
      {SUGGESTED_COLORS.map((color) => (
        <li key={color}>
          <button
            type="button"
            className={styles.pick}
            aria-pressed={selected.includes(color)}
            onClick={() => onToggle(color)}
          >
            <span className={styles.bigSwatch} style={{ background: COLOR_SWATCHES[color] }} aria-hidden="true" />
            {color.charAt(0).toUpperCase() + color.slice(1)}
          </button>
        </li>
      ))}
    </ul>
  );
}
