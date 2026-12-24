import { useEffect, useMemo, useRef, useState } from 'react';
import { useStyleAnalysisService, useStyleProfileRepository } from '../../app/RepositoryContext';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { CATEGORIES, swatchFor, type ClothingItem } from '../../core/models/clothing';
import {
  STYLE_FORMALITY_LABELS,
  type AiStyleAnalysis,
  type InspirationPhoto,
  type StyleProfile,
} from '../../core/models/styleProfile';
import { applyAnalysis } from '../../core/styleAnalysis/apply';
import { MAX_WARDROBE_LINES, type AnalysisVocabulary } from '../../core/styleAnalysis/prompt';
import {
  chunkEvenly,
  MAX_ANALYSIS_PHOTOS,
  MAX_PHOTOS_PER_REQUEST,
  runStyleAnalysis,
  selectAnalysisPhotos,
  type AnalysisProgress,
} from '../../core/styleAnalysis/run';
import { StyleAnalysisError, type AnalysisProviderConfig } from '../../core/styleAnalysis/types';
import { DEFAULT_RULES } from '../../core/stylist/rules';
import styles from './StyleProfile.module.css';

const VOCABULARY: AnalysisVocabulary = {
  styleWords: DEFAULT_RULES.styleWords.map(({ id, label }) => ({ id, label })),
  colors: DEFAULT_RULES.colors.map((c) => c.name),
  categories: CATEGORIES,
};

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const styleLabel = (id: string) => DEFAULT_RULES.styleWords.find((s) => s.id === id)?.label ?? id;

type Step =
  | { kind: 'consent' }
  | { kind: 'running'; progress: AnalysisProgress | null; stopping: boolean }
  | { kind: 'review'; analysis: AiStyleAnalysis; notes: string[] }
  | { kind: 'failed'; message: string };

/**
 * Consent → progress → review for one online album analysis. Nothing is sent before the user taps Analyse on the
 * consent step, and nothing is saved before they tap "Apply to my style".
 */
export function StyleAnalysisSheet({
  provider,
  profile,
  photos,
  wardrobe,
  onApplied,
  onClose,
}: {
  provider: AnalysisProviderConfig;
  profile: StyleProfile | null;
  photos: readonly InspirationPhoto[];
  wardrobe: readonly ClothingItem[];
  onApplied: () => void;
  onClose: () => void;
}) {
  const service = useStyleAnalysisService();
  const repository = useStyleProfileRepository();
  const [step, setStep] = useState<Step>({ kind: 'consent' });
  const [mergeAnswers, setMergeAnswers] = useState(true);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const controller = useRef<AbortController | null>(null);

  // Closing the sheet mid-run stops the run before its next request and discards the result.
  useEffect(() => () => controller.current?.abort(), []);

  const { selected, skipped } = useMemo(() => selectAnalysisPhotos(photos), [photos]);
  const client = useMemo(() => service.createClient(provider), [service, provider]);
  const isLocal = provider.kind === 'local';
  const requests = chunkEvenly(selected, client.maxPhotosPerRequest ?? MAX_PHOTOS_PER_REQUEST).length;
  const itemsSent = Math.min(wardrobe.length, MAX_WARDROBE_LINES);
  const itemNames = useMemo(() => new Map(wardrobe.map((item) => [item.id, item.name])), [wardrobe]);

  const start = async () => {
    const abort = new AbortController();
    controller.current = abort;
    setStep({ kind: 'running', progress: null, stopping: false });
    try {
      const run = await runStyleAnalysis({
        photos,
        wardrobe,
        vocabulary: VOCABULARY,
        client,
        encodePhoto: service.encodePhoto,
        signal: abort.signal,
        onProgress: (progress) =>
          setStep((current) => (current.kind === 'running' ? { ...current, progress } : current)),
      });
      if (abort.signal.aborted) return;
      const notes: string[] = [];
      if (run.skipped > 0) notes.push(`${run.skipped} older ${run.skipped === 1 ? 'photo was' : 'photos were'} not sent.`);
      if (run.unreadable > 0) notes.push(`${run.unreadable} ${run.unreadable === 1 ? 'photo' : 'photos'} couldn’t be read and were left out.`);
      setStep({ kind: 'review', analysis: run.analysis, notes });
    } catch (cause) {
      if (cause instanceof StyleAnalysisError && cause.kind === 'cancelled') {
        onClose();
        return;
      }
      if (!(cause instanceof StyleAnalysisError)) console.error('The style analysis failed', cause);
      setStep({
        kind: 'failed',
        message: cause instanceof StyleAnalysisError ? cause.message : 'The analysis failed. Nothing was changed.',
      });
    } finally {
      if (controller.current === abort) controller.current = null;
    }
  };

  const cancel = () => {
    controller.current?.abort();
    setStep((current) => (current.kind === 'running' ? { ...current, stopping: true } : current));
  };

  const requestClose = () => {
    if (step.kind === 'running') {
      cancel();
      onClose();
      return;
    }
    if (step.kind === 'review' && !window.confirm('Discard this analysis? Nothing will be saved.')) return;
    onClose();
  };

  const edit = (change: (analysis: AiStyleAnalysis) => AiStyleAnalysis) =>
    setStep((current) => (current.kind === 'review' ? { ...current, analysis: change(current.analysis) } : current));

  const apply = async (analysis: AiStyleAnalysis) => {
    setSaving(true);
    setSaveError(null);
    try {
      await repository.saveProfile(applyAnalysis(profile, analysis, mergeAnswers));
      onApplied();
    } catch (cause) {
      console.error('Saving the AI analysis failed', cause);
      setSaveError('The analysis couldn’t be saved. Please try again.');
      setSaving(false);
    }
  };

  return (
    <Sheet title="AI analysis" onRequestClose={requestClose} closeLabel={step.kind === 'review' ? 'Discard' : 'Cancel'}>
      <div className={styles.layout}>
        {step.kind === 'consent' && (
          <section className={styles.section} aria-labelledby="ai-consent">
            <h3 id="ai-consent" className={styles.stepTitle}>
              {isLocal ? 'Analyse with your own computer?' : 'Send your album to Anthropic?'}
            </h3>
            <p className={styles.text}>
              {isLocal
                ? `This sends, once, to the AI on your own computer (${new URL(provider.url).hostname}):`
                : 'This sends, once, to Anthropic (the company that makes Claude):'}
            </p>
            <ul className={styles.bullets}>
              <li>
                {selected.length} inspiration {selected.length === 1 ? 'photo' : 'photos'}, reduced to at most 1024 pixels
                {requests > 1 ? `, in ${requests} parts` : ''}.
              </li>
              <li>
                A text list of {itemsSent === wardrobe.length ? 'your' : `${itemsSent} of your`} {wardrobe.length} wardrobe{' '}
                {wardrobe.length === 1 ? 'item' : 'items'}: id, name, category, colors and styles.{' '}
                <strong>Your wardrobe photos are not sent.</strong>
              </li>
            </ul>
            {skipped > 0 && (
              <p className={styles.muted}>
                Your album has {photos.length} photos; only the newest {MAX_ANALYSIS_PHOTOS} are sent.
              </p>
            )}
            <p className={styles.muted}>
              {isLocal
                ? 'Free: it runs on your computer, and nothing leaves your own devices. Keep the computer on and awake until it finishes; a full album can take several minutes.'
                : 'The cost is billed to your Anthropic account through your API key.'}{' '}
              The result comes back to this device and stays here; you can review it before anything is saved. Nothing is
              sent again unless you re-analyse.
            </p>
            <div className={styles.actions}>
              <Button onClick={() => void start()}>Analyse</Button>
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
            </div>
          </section>
        )}

        {step.kind === 'running' && (
          <section className={styles.section} aria-labelledby="ai-running">
            <h3 id="ai-running" className={styles.stepTitle}>
              Analysing your album…
            </h3>
            <div role="status" aria-live="polite">
              <p className={styles.text}>{progressText(step.progress, step.stopping)}</p>
            </div>
            <ElapsedTime />
            {step.progress && (
              <progress
                className={styles.meter}
                max={step.progress.chunks * 2}
                value={step.progress.chunk * 2 + (step.progress.phase === 'analysing' ? 1 : 0)}
                aria-label="Analysis progress"
              />
            )}
            <p className={styles.muted}>
              {isLocal
                ? 'Your computer is working on it: about a minute per part. Keep the app open and the screen on — locking the phone stops the analysis.'
                : 'This can take a minute or two. Keep the app open.'}
            </p>
            <div className={styles.actions}>
              <Button variant="secondary" onClick={cancel} disabled={step.stopping}>
                Cancel
              </Button>
            </div>
          </section>
        )}

        {step.kind === 'failed' && (
          <section className={styles.section}>
            <p className={styles.error} role="alert">
              {step.message}
            </p>
            <div className={styles.actions}>
              <Button onClick={() => setStep({ kind: 'consent' })}>Try again</Button>
              <Button variant="secondary" onClick={onClose}>
                Close
              </Button>
            </div>
          </section>
        )}

        {step.kind === 'review' && (
          <Review
            analysis={step.analysis}
            notes={step.notes}
            itemNames={itemNames}
            mergeAnswers={mergeAnswers}
            onMergeAnswersChange={setMergeAnswers}
            onEdit={edit}
            saving={saving}
            saveError={saveError}
            onApply={() => void apply(step.analysis)}
            onDiscard={requestClose}
          />
        )}
      </div>
    </Sheet>
  );
}

/** Seconds since the run started, so a long wait between progress steps still visibly ticks. */
function ElapsedTime() {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => setSeconds(Math.floor((Date.now() - started) / 1000)), 1000);
    return () => window.clearInterval(timer);
  }, []);
  const minutes = Math.floor(seconds / 60);
  return (
    <p className={styles.muted} aria-hidden="true">
      Working for {minutes}:{String(seconds % 60).padStart(2, '0')}
    </p>
  );
}

function progressText(progress: AnalysisProgress | null, stopping: boolean): string {
  if (stopping) return 'Stopping after the current step…';
  if (!progress) return 'Starting…';
  const part = progress.chunks > 1 ? ` (part ${progress.chunk + 1} of ${progress.chunks})` : '';
  return progress.phase === 'preparing' ? `Preparing photos${part}…` : `Waiting for the analysis${part}…`;
}

function Review({
  analysis,
  notes,
  itemNames,
  mergeAnswers,
  onMergeAnswersChange,
  onEdit,
  saving,
  saveError,
  onApply,
  onDiscard,
}: {
  analysis: AiStyleAnalysis;
  notes: string[];
  itemNames: ReadonlyMap<string, string>;
  mergeAnswers: boolean;
  onMergeAnswersChange: (value: boolean) => void;
  onEdit: (change: (analysis: AiStyleAnalysis) => AiStyleAnalysis) => void;
  saving: boolean;
  saveError: string | null;
  onApply: () => void;
  onDiscard: () => void;
}) {
  const names = (ids: readonly string[]) =>
    ids
      .map((id) => itemNames.get(id))
      .filter((name): name is string => name !== undefined)
      .join(', ');
  const without = <T,>(list: readonly T[], index: number) => list.filter((_, i) => i !== index);

  return (
    <>
      <section className={styles.section} aria-labelledby="ai-review">
        <h3 id="ai-review" className={styles.stepTitle}>
          Your style
        </h3>
        <p className={styles.text}>{analysis.summary || 'No summary was returned.'}</p>
        <p className={styles.muted}>
          Based on {analysis.photoCount} {analysis.photoCount === 1 ? 'photo' : 'photos'}. {notes.join(' ')} Tap anything
          you disagree with to remove it.
        </p>
      </section>

      <ChipGroup
        title="Aesthetics"
        values={analysis.styleWords}
        label={styleLabel}
        onRemove={(i) => onEdit((a) => ({ ...a, styleWords: without(a.styleWords, i) }))}
      />
      <ChipGroup
        title="Colors"
        values={analysis.colors}
        label={capitalize}
        color
        onRemove={(i) => onEdit((a) => ({ ...a, colors: without(a.colors, i) }))}
      />
      <ChipGroup
        title="Keywords"
        values={analysis.keywords}
        label={(k) => k}
        onRemove={(i) => onEdit((a) => ({ ...a, keywords: without(a.keywords, i) }))}
      />
      {analysis.formalityLean !== null && (
        <section className={styles.section}>
          <h4 className={styles.sectionTitle}>Usually dressed</h4>
          <p className={styles.text}>{STYLE_FORMALITY_LABELS[analysis.formalityLean]}</p>
        </section>
      )}

      {analysis.formulas.length > 0 && (
        <section className={styles.section} aria-labelledby="ai-formulas">
          <h4 id="ai-formulas" className={styles.sectionTitle}>
            Outfit formulas
          </h4>
          <ul className={styles.entries}>
            {analysis.formulas.map((formula, index) => (
              <li key={formula.name} className={styles.entry}>
                <div>
                  <p className={styles.entryTitle}>{formula.name}</p>
                  {formula.description && <p className={styles.muted}>{formula.description}</p>}
                  {names(formula.ownedItemIds) && <p className={styles.muted}>You own: {names(formula.ownedItemIds)}</p>}
                </div>
                <Button
                  variant="ghost"
                  aria-label={`Remove formula ${formula.name}`}
                  onClick={() => onEdit((a) => ({ ...a, formulas: without(a.formulas, index) }))}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      {analysis.shoppingList.length > 0 && (
        <section className={styles.section} aria-labelledby="ai-shopping">
          <h4 id="ai-shopping" className={styles.sectionTitle}>
            Worth buying
          </h4>
          <ul className={styles.entries}>
            {analysis.shoppingList.map((suggestion, index) => (
              <li key={suggestion.name} className={styles.entry}>
                <div>
                  <p className={styles.entryTitle}>{suggestion.name}</p>
                  {suggestion.reason && <p className={styles.muted}>{suggestion.reason}</p>}
                  {names(suggestion.pairsWithItemIds) && (
                    <p className={styles.muted}>Pairs with: {names(suggestion.pairsWithItemIds)}</p>
                  )}
                </div>
                <Button
                  variant="ghost"
                  aria-label={`Remove suggestion ${suggestion.name}`}
                  onClick={() => onEdit((a) => ({ ...a, shoppingList: without(a.shoppingList, index) }))}
                >
                  Remove
                </Button>
              </li>
            ))}
          </ul>
        </section>
      )}

      <section className={styles.section}>
        <label className={styles.check}>
          <input type="checkbox" checked={mergeAnswers} onChange={(event) => onMergeAnswersChange(event.target.checked)} />
          <span>
            Also add these colors and aesthetics to my survey answers (and the formality, if I haven’t answered it). Colors
            I avoid stay avoided.
          </span>
        </label>
        {saveError && (
          <p className={styles.error} role="alert">
            {saveError}
          </p>
        )}
        <div className={styles.actions}>
          <Button onClick={onApply} disabled={saving}>
            {saving ? 'Saving…' : 'Apply to my style'}
          </Button>
          <Button variant="secondary" onClick={onDiscard} disabled={saving}>
            Discard
          </Button>
        </div>
      </section>
    </>
  );
}

function ChipGroup({
  title,
  values,
  label,
  color = false,
  onRemove,
}: {
  title: string;
  values: readonly string[];
  label: (value: string) => string;
  color?: boolean;
  onRemove: (index: number) => void;
}) {
  if (values.length === 0) return null;
  return (
    <section className={styles.section}>
      <h4 className={styles.sectionTitle}>{title}</h4>
      <ul className={styles.palette}>
        {values.map((value, index) => {
          const swatch = color ? swatchFor(value) : null;
          return (
            <li key={value}>
              <button
                type="button"
                className={styles.chipButton}
                aria-label={`Remove ${label(value)}`}
                onClick={() => onRemove(index)}
              >
                {swatch && <span className={styles.dot} style={{ background: swatch }} aria-hidden="true" />}
                {label(value)}
                <span className={styles.chipRemove} aria-hidden="true">
                  ×
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
