import { useEffect, useId, useState, useSyncExternalStore, type FormEvent } from 'react';
import { useSettingsRepository, useStyleProfileRepository } from '../../app/RepositoryContext';
import { Button } from '../../components/Button';
import type { ClothingItem } from '../../core/models/clothing';
import type { InspirationPhoto, StyleProfile } from '../../core/models/styleProfile';
import { apiKeyHint, InvalidApiKeyError } from '../../core/storage/settingsRepository';
import { StyleAnalysisSheet } from './StyleAnalysisSheet';
import styles from './StyleProfile.module.css';

type KeyState = { status: 'loading' } | { status: 'ready'; key: string | null } | { status: 'error' };

const subscribeOnline = (onChange: () => void) => {
  window.addEventListener('online', onChange);
  window.addEventListener('offline', onChange);
  return () => {
    window.removeEventListener('online', onChange);
    window.removeEventListener('offline', onChange);
  };
};

/** navigator.onLine, live. "true" can still mean no real connection; requests report that separately. */
function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine);
}

export const formatAnalysisDate = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: 'medium' });

/**
 * "AI analysis" card in My style: the user's own Anthropic API key (kept on this device only) and the optional,
 * one-time online analysis of the inspiration album.
 */
export function AiAnalysisCard({
  profile,
  photos,
  wardrobe,
  disabled,
}: {
  profile: StyleProfile | null;
  photos: readonly InspirationPhoto[];
  wardrobe: readonly ClothingItem[];
  disabled: boolean;
}) {
  const settings = useSettingsRepository();
  const profileRepository = useStyleProfileRepository();
  const online = useOnline();
  const keyInputId = useId();
  const [keyState, setKeyState] = useState<KeyState>({ status: 'loading' });
  const [keyInput, setKeyInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    settings.getAnthropicApiKey().then(
      (key) => active && setKeyState({ status: 'ready', key }),
      (cause: unknown) => {
        console.error('Loading the API key setting failed', cause);
        if (active) setKeyState({ status: 'error' });
      },
    );
    return () => {
      active = false;
    };
  }, [settings]);

  const savedKey = keyState.status === 'ready' ? keyState.key : null;
  const ai = profile?.ai ?? null;

  const saveKey = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await settings.saveAnthropicApiKey(keyInput);
      setKeyState({ status: 'ready', key: await settings.getAnthropicApiKey() });
      setKeyInput('');
      setMessage('API key saved on this device.');
    } catch (cause) {
      if (cause instanceof InvalidApiKeyError) {
        setError(cause.message);
      } else {
        console.error('Saving the API key failed', cause);
        setError('The key couldn’t be saved. Please try again.');
      }
    } finally {
      setBusy(false);
    }
  };

  const removeKey = async () => {
    if (!window.confirm('Remove your API key from this device? Your saved analysis is kept.')) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await settings.removeAnthropicApiKey();
      setKeyState({ status: 'ready', key: null });
      setMessage('API key removed from this device.');
    } catch (cause) {
      console.error('Removing the API key failed', cause);
      setError('The key couldn’t be removed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const removeAnalysis = async () => {
    if (!window.confirm('Remove the AI analysis? Your survey answers and photos are kept.')) return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await profileRepository.saveProfile({
        favoriteColors: profile?.favoriteColors ?? [],
        avoidColors: profile?.avoidColors ?? [],
        styleWords: profile?.styleWords ?? [],
        formalityLean: profile?.formalityLean ?? null,
        ai: null,
      });
      setMessage('The AI analysis was removed.');
    } catch (cause) {
      console.error('Removing the AI analysis failed', cause);
      setError('The analysis couldn’t be removed. Please try again.');
    } finally {
      setBusy(false);
    }
  };

  const blocker =
    photos.length === 0
      ? 'Add inspiration photos first.'
      : savedKey === null
        ? 'Save your API key first.'
        : !online
          ? 'Connect to the internet to analyse. Everything else works offline.'
          : null;

  return (
    <section className={`${styles.section} ${styles.card}`} aria-labelledby="my-style-ai">
      <h3 id="my-style-ai" className={styles.sectionTitle}>
        AI analysis (optional, online)
      </h3>
      <p className={styles.text}>
        Have Claude, Anthropic’s AI, study your inspiration photos once and describe your style: aesthetics, colors,
        outfit formulas and pieces worth buying. The result is saved on this device, so the stylist uses it offline.
      </p>

      {ai ? (
        <>
          <p className={styles.muted}>
            Last analysed {formatAnalysisDate(ai.analyzedAt)} from {ai.photoCount} {ai.photoCount === 1 ? 'photo' : 'photos'}.
          </p>
          {ai.summary && <p className={styles.text}>{ai.summary}</p>}
        </>
      ) : null}

      <div className={styles.actions}>
        <Button
          variant={ai ? 'secondary' : 'primary'}
          onClick={() => {
            setMessage(null);
            setError(null);
            setAnalysing(true);
          }}
          disabled={disabled || busy || blocker !== null}
        >
          {ai ? 'Re-analyse' : 'Analyse my album'}
        </Button>
        {ai && (
          <Button variant="ghost" onClick={() => void removeAnalysis()} disabled={disabled || busy}>
            Remove AI analysis
          </Button>
        )}
      </div>
      {blocker && keyState.status !== 'loading' && <p className={styles.muted}>{blocker}</p>}

      <h4 className={styles.sectionTitle}>Your API key</h4>
      {keyState.status === 'error' && (
        <p className={styles.error} role="alert">
          The key setting couldn’t be read from this device’s storage.
        </p>
      )}
      {savedKey !== null ? (
        <div className={styles.actions}>
          <p className={styles.text}>Key saved ({apiKeyHint(savedKey)})</p>
          <Button variant="ghost" onClick={() => void removeKey()} disabled={busy}>
            Remove key
          </Button>
        </div>
      ) : (
        keyState.status === 'ready' && (
          <form className={styles.field} onSubmit={(event) => void saveKey(event)}>
            <label htmlFor={keyInputId} className={styles.fieldLabel}>
              Anthropic API key
            </label>
            <input
              id={keyInputId}
              className={styles.input}
              type="password"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={keyInput}
              onChange={(event) => setKeyInput(event.target.value)}
            />
            <div className={styles.actions}>
              <Button type="submit" disabled={busy || keyInput.trim() === ''}>
                Save key
              </Button>
            </div>
          </form>
        )
      )}
      <ul className={`${styles.bullets} ${styles.muted}`}>
        <li>Get a key at console.anthropic.com. Each analysis is billed to your Anthropic account.</li>
        <li>Set a monthly spend limit in the console so costs can’t surprise you.</li>
        <li>The key stays on this phone. It isn’t included in backups and is only sent to Anthropic.</li>
      </ul>

      <div role="status" aria-live="polite">
        {message && <p className={styles.muted}>{message}</p>}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {analysing && savedKey !== null && (
        <StyleAnalysisSheet
          apiKey={savedKey}
          profile={profile}
          photos={photos}
          wardrobe={wardrobe}
          onApplied={() => {
            setAnalysing(false);
            setMessage('Your style was updated from the analysis.');
          }}
          onClose={() => setAnalysing(false)}
        />
      )}
    </section>
  );
}
