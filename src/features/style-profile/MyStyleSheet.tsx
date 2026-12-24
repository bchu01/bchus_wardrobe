import { useId, useState, type ChangeEvent } from 'react';
import { useStyleProfileRepository } from '../../app/RepositoryContext';
import { BlobImage } from '../../components/BlobImage';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { swatchFor, type ClothingItem } from '../../core/models/clothing';
import {
  isEmptyStyleProfile,
  MAX_INSPIRATION_PHOTOS,
  STYLE_FORMALITY_LABELS,
  type InspirationPhoto,
  type StyleProfile,
} from '../../core/models/styleProfile';
import { prepareInspirationPhoto, InspirationImportError } from '../../core/services/inspirationImage';
import { InspirationLimitError } from '../../core/storage/styleProfileRepository';
import { DEFAULT_RULES } from '../../core/stylist/rules';
import { AiAnalysisCard } from './AiAnalysisCard';
import { useStyleProfile } from './hooks';
import { StyleSurveySheet } from './StyleSurveySheet';
import styles from './StyleProfile.module.css';

const capitalize = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

/** "My style": the survey answers, inspiration photos and their palette, all kept on this device. */
export function MyStyleSheet({ wardrobe, onClose }: { wardrobe: readonly ClothingItem[]; onClose: () => void }) {
  const repository = useStyleProfileRepository();
  const { profile, photos, stylistProfile } = useStyleProfile();
  const inputId = useId();
  const [surveyOpen, setSurveyOpen] = useState(false);
  const [importing, setImporting] = useState<{ done: number; total: number } | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const answers = profile.status === 'ready' ? profile.data : null;
  const photoList = photos.status === 'ready' ? photos.data : [];
  const palette = stylistProfile?.palette ?? [];
  const hasAnswers = !isEmptyStyleProfile(answers);
  const failed = profile.status === 'error' || photos.status === 'error';

  const addPhotos = async (event: ChangeEvent<HTMLInputElement>) => {
    const files = [...(event.target.files ?? [])];
    event.target.value = '';
    if (files.length === 0) return;
    setError(null);
    setMessage(null);
    let added = 0;
    const problems: string[] = [];
    setImporting({ done: 0, total: files.length });
    for (const file of files) {
      try {
        const prepared = await prepareInspirationPhoto(file);
        await repository.addInspiration(prepared);
        added += 1;
      } catch (cause) {
        console.error('Adding an inspiration photo failed', cause);
        if (cause instanceof InspirationLimitError) {
          problems.push(cause.message);
          break;
        }
        problems.push(cause instanceof InspirationImportError ? cause.message : 'A photo couldn’t be added.');
      }
      setImporting((current) => (current ? { ...current, done: current.done + 1 } : current));
    }
    setImporting(null);
    if (added > 0) setMessage(`Added ${added} ${added === 1 ? 'photo' : 'photos'}.`);
    if (problems.length > 0) setError([...new Set(problems)].join(' '));
  };

  const remove = async (photo: InspirationPhoto) => {
    setError(null);
    try {
      await repository.deleteInspiration(photo.id);
    } catch (cause) {
      console.error('Deleting an inspiration photo failed', cause);
      setError('That photo couldn’t be removed. Please try again.');
    }
  };

  const reset = async () => {
    if (
      !window.confirm(
        'Reset your style? This removes your survey answers, inspiration photos and AI analysis from this device. Ratings you gave looks and your API key are kept.',
      )
    ) {
      return;
    }
    setError(null);
    setMessage(null);
    try {
      await repository.resetStyle();
      setMessage('Your style profile was reset.');
    } catch (cause) {
      console.error('Resetting the style profile failed', cause);
      setError('Your style profile couldn’t be reset. Please try again.');
    }
  };

  return (
    <Sheet title="My style" onRequestClose={onClose} closeLabel="Done">
      <div className={styles.layout}>
        <p className={styles.muted}>
          Teach the stylist your taste. Your answers and photos stay on this device and are analysed here. Nothing is
          uploaded unless you choose the optional AI analysis below.
        </p>
        {failed && (
          <p className={styles.error} role="alert">
            Your style profile couldn’t be loaded from this device’s storage.
          </p>
        )}

        <section className={styles.section} aria-labelledby="my-style-answers">
          <h3 id="my-style-answers" className={styles.sectionTitle}>
            Your answers
          </h3>
          {hasAnswers && answers ? (
            <ProfileSummary profile={answers} />
          ) : (
            <p className={styles.text}>Take a quick picture survey: colors, aesthetics and how dressed up you usually are.</p>
          )}
          <div className={styles.actions}>
            <Button variant={hasAnswers ? 'secondary' : 'primary'} onClick={() => setSurveyOpen(true)} disabled={failed}>
              {hasAnswers ? 'Retake survey' : 'Take the survey'}
            </Button>
          </div>
        </section>

        <section className={styles.section} aria-labelledby="my-style-inspiration">
          <h3 id="my-style-inspiration" className={styles.sectionTitle}>
            Inspiration photos
          </h3>
          <p className={styles.text}>
            Save pins or screenshots from Pinterest to your photos, then add them here. They stay on this device.
          </p>
          <p className={styles.muted}>
            The app can’t open Pinterest boards directly. It reads the colors of each photo on this device to learn your
            palette. Up to {MAX_INSPIRATION_PHOTOS} photos.
          </p>
          <div className={styles.actions}>
            <label htmlFor={inputId} className={styles.fileButton} data-disabled={importing || failed ? 'true' : undefined}>
              {importing ? `Adding ${Math.min(importing.done + 1, importing.total)} of ${importing.total}…` : 'Add photos'}
            </label>
            <input
              id={inputId}
              className="visually-hidden"
              type="file"
              accept="image/*"
              multiple
              disabled={importing !== null || failed}
              onChange={(event) => void addPhotos(event)}
            />
          </div>
          <div role="status" aria-live="polite">
            {message && <p className={styles.muted}>{message}</p>}
          </div>
          {error && (
            <p className={styles.error} role="alert">
              {error}
            </p>
          )}

          {photoList.length > 0 && (
            <ul className={styles.photoGrid} aria-label="Inspiration photos">
              {photoList.map((photo, index) => (
                <li key={photo.id} className={styles.photo}>
                  <BlobImage blob={photo.thumbnail} alt={`Inspiration photo ${index + 1}`} loading="lazy" />
                  <button
                    type="button"
                    className={styles.photoDelete}
                    aria-label={`Remove inspiration photo ${index + 1}`}
                    onClick={() => void remove(photo)}
                  >
                    <span aria-hidden="true">×</span>
                  </button>
                </li>
              ))}
            </ul>
          )}

          {palette.length > 0 && (
            <>
              <h4 className={styles.sectionTitle}>Your palette</h4>
              <ul className={styles.palette} aria-label="Colors from your inspiration photos">
                {palette.map((color) => (
                  <li key={color.name} className={styles.chip}>
                    <ColorDot name={color.name} />
                    {capitalize(color.name)} {Math.round(color.share * 100)}%
                  </li>
                ))}
              </ul>
            </>
          )}
        </section>

        <AiAnalysisCard profile={answers} photos={photoList} wardrobe={wardrobe} disabled={failed} />

        {(hasAnswers || photoList.length > 0 || answers?.ai) && (
          <section className={styles.section}>
            <div className={styles.actions}>
              <Button variant="danger" onClick={() => void reset()}>
                Reset my style
              </Button>
            </div>
          </section>
        )}
      </div>

      {surveyOpen && (
        <StyleSurveySheet
          wardrobe={wardrobe}
          initial={answers}
          onSaved={() => {
            setSurveyOpen(false);
            setMessage('Your style answers were saved.');
          }}
          onClose={() => setSurveyOpen(false)}
        />
      )}
    </Sheet>
  );
}

function ColorDot({ name }: { name: string }) {
  const swatch = swatchFor(name);
  return swatch ? <span className={styles.dot} style={{ background: swatch }} aria-hidden="true" /> : null;
}

function ProfileSummary({ profile }: { profile: StyleProfile }) {
  const styleLabels = profile.styleWords.map((id) => DEFAULT_RULES.styleWords.find((s) => s.id === id)?.label ?? id);
  const rows: { label: string; values: { key: string; text: string; color?: string }[] }[] = [
    { label: 'Loves', values: profile.favoriteColors.map((c) => ({ key: c, text: capitalize(c), color: c })) },
    { label: 'Avoids', values: profile.avoidColors.map((c) => ({ key: c, text: capitalize(c), color: c })) },
    { label: 'Aesthetic', values: styleLabels.map((label) => ({ key: label, text: label })) },
    {
      label: 'Usually dressed',
      values: profile.formalityLean === null ? [] : [{ key: 'lean', text: STYLE_FORMALITY_LABELS[profile.formalityLean] }],
    },
  ];
  return (
    <dl className={styles.summary}>
      {rows
        .filter((row) => row.values.length > 0)
        .map((row) => (
          <div key={row.label} className={styles.summaryRow}>
            <dt>{row.label}</dt>
            <dd>
              {row.values.map((value) => (
                <span key={value.key} className={styles.chip}>
                  {value.color && <ColorDot name={value.color} />}
                  {value.text}
                </span>
              ))}
            </dd>
          </div>
        ))}
    </dl>
  );
}
