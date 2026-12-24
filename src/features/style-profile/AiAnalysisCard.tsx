import {
  useEffect,
  useId,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import {
  useSettingsRepository,
  useStyleProfileRepository,
} from "../../app/RepositoryContext";
import { Button } from "../../components/Button";
import { SingleChoiceChips } from "../../components/ChipGroup";
import type { ClothingItem } from "../../core/models/clothing";
import type {
  InspirationPhoto,
  StyleProfile,
} from "../../core/models/styleProfile";
import {
  apiKeyHint,
  InvalidApiKeyError,
  type AnalysisProviderKind,
  type LocalAiSettings,
} from "../../core/storage/settingsRepository";
import {
  checkLocalAi,
  cleanLocalAiUrl,
  cleanLocalModel,
  DEFAULT_LOCAL_MODEL,
  InvalidLocalAiUrlError,
} from "../../core/styleAnalysis/ollamaClient";
import type { AnalysisProviderConfig } from "../../core/styleAnalysis/types";
import { StyleAnalysisSheet } from "./StyleAnalysisSheet";
import styles from "./StyleProfile.module.css";

type KeyState =
  | { status: "loading" }
  | {
      status: "ready";
      key: string | null;
      provider: AnalysisProviderKind;
      localAi: LocalAiSettings | null;
    }
  | { status: "error" };

const PROVIDER_OPTIONS = [
  { value: "local", label: "Local AI on my computer (free)" },
  { value: "anthropic", label: "Claude (API key)" },
] as const;

const subscribeOnline = (onChange: () => void) => {
  window.addEventListener("online", onChange);
  window.addEventListener("offline", onChange);
  return () => {
    window.removeEventListener("online", onChange);
    window.removeEventListener("offline", onChange);
  };
};

/** navigator.onLine, live. "true" can still mean no real connection; requests report that separately. */
function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, () => navigator.onLine);
}

export const formatAnalysisDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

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
  const [keyState, setKeyState] = useState<KeyState>({ status: "loading" });
  const [keyInput, setKeyInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [analysing, setAnalysing] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [urlInput, setUrlInput] = useState("");
  const [modelInput, setModelInput] = useState(DEFAULT_LOCAL_MODEL);
  const urlInputId = useId();
  const modelInputId = useId();

  const reload = async () => {
    const [key, provider, localAi] = await Promise.all([
      settings.getAnthropicApiKey(),
      settings.getAnalysisProvider(),
      settings.getLocalAi(),
    ]);
    return { status: "ready" as const, key, provider, localAi };
  };

  useEffect(() => {
    let active = true;
    reload().then(
      (state) => {
        if (!active) return;
        setKeyState(state);
        if (state.localAi) {
          setUrlInput(state.localAi.url);
          setModelInput(state.localAi.model);
        }
      },
      (cause: unknown) => {
        console.error("Loading the API key setting failed", cause);
        if (active) setKeyState({ status: "error" });
      },
    );
    return () => {
      active = false;
    };
    // reload only reads from `settings`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [settings]);

  const savedKey = keyState.status === "ready" ? keyState.key : null;
  const providerKind: AnalysisProviderKind =
    keyState.status === "ready" ? keyState.provider : "anthropic";
  const localAi = keyState.status === "ready" ? keyState.localAi : null;
  const providerConfig: AnalysisProviderConfig | null =
    providerKind === "anthropic"
      ? savedKey !== null
        ? { kind: "anthropic", apiKey: savedKey }
        : null
      : localAi
        ? { kind: "local", url: localAi.url, model: localAi.model }
        : null;

  const chooseProvider = async (kind: AnalysisProviderKind) => {
    setError(null);
    setMessage(null);
    try {
      await settings.saveAnalysisProvider(kind);
      setKeyState(await reload());
    } catch (cause) {
      console.error("Saving the AI choice failed", cause);
      setError("That choice couldn’t be saved. Please try again.");
    }
  };

  const saveLocalAi = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    let url: string;
    let model: string;
    try {
      url = cleanLocalAiUrl(urlInput);
      model = cleanLocalModel(modelInput);
    } catch (cause) {
      setError(
        cause instanceof InvalidLocalAiUrlError || cause instanceof Error
          ? cause.message
          : "Check the address.",
      );
      return;
    }
    setBusy(true);
    try {
      await settings.saveLocalAi({ url, model });
      setUrlInput(url);
      setModelInput(model);
      setKeyState(await reload());
      setMessage("Saved. Testing the connection…");
      const check = await checkLocalAi({ url, model });
      if (!check.ok) {
        setMessage(null);
        setError(`Saved, but the test failed. ${check.error.message}`);
      } else if (!check.hasModel) {
        setMessage(
          `Connected to your computer, but ${model} isn’t downloaded yet.${
            check.models.length > 0
              ? ` Models found: ${check.models.join(", ")}.`
              : " No models found."
          }`,
        );
      } else {
        setMessage(`Connected. ${model} is ready on your computer.`);
      }
    } catch (cause) {
      console.error("Saving the local AI setting failed", cause);
      setError("The setting couldn’t be saved. Please try again.");
    } finally {
      setBusy(false);
    }
  };
  const ai = profile?.ai ?? null;

  const saveKey = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await settings.saveAnthropicApiKey(keyInput);
      setKeyState(await reload());
      setKeyInput("");
      setMessage("API key saved on this device.");
    } catch (cause) {
      if (cause instanceof InvalidApiKeyError) {
        setError(cause.message);
      } else {
        console.error("Saving the API key failed", cause);
        setError("The key couldn’t be saved. Please try again.");
      }
    } finally {
      setBusy(false);
    }
  };

  const removeKey = async () => {
    if (
      !window.confirm(
        "Remove your API key from this device? Your saved analysis is kept.",
      )
    )
      return;
    setError(null);
    setMessage(null);
    setBusy(true);
    try {
      await settings.removeAnthropicApiKey();
      setKeyState(await reload());
      setMessage("API key removed from this device.");
    } catch (cause) {
      console.error("Removing the API key failed", cause);
      setError("The key couldn’t be removed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const removeAnalysis = async () => {
    if (
      !window.confirm(
        "Remove the AI analysis? Your survey answers and photos are kept.",
      )
    )
      return;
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
      setMessage("The AI analysis was removed.");
    } catch (cause) {
      console.error("Removing the AI analysis failed", cause);
      setError("The analysis couldn’t be removed. Please try again.");
    } finally {
      setBusy(false);
    }
  };

  const blocker =
    photos.length === 0
      ? "Add inspiration photos first."
      : providerConfig === null
        ? providerKind === "local"
          ? "Save your computer’s address first."
          : "Save your API key first."
        : !online
          ? "Connect to the internet to analyse. Everything else works offline."
          : null;

  return (
    <section
      className={`${styles.section} ${styles.card}`}
      aria-labelledby="my-style-ai"
    >
      <h3 id="my-style-ai" className={styles.sectionTitle}>
        AI analysis (optional)
      </h3>
      <p className={styles.text}>
        Have an AI study your inspiration photos once and describe your style:
        aesthetics, colors, outfit formulas and pieces worth buying. The result
        is saved on this device, so the stylist uses it offline.
      </p>
      {keyState.status === "ready" && (
        <SingleChoiceChips
          legend="Analyse with"
          options={PROVIDER_OPTIONS}
          value={providerKind}
          onChange={(value) => {
            if (value) void chooseProvider(value);
          }}
        />
      )}

      {ai ? (
        <>
          <p className={styles.muted}>
            Last analysed {formatAnalysisDate(ai.analyzedAt)} from{" "}
            {ai.photoCount} {ai.photoCount === 1 ? "photo" : "photos"}.
          </p>
          {ai.summary && <p className={styles.text}>{ai.summary}</p>}
        </>
      ) : null}

      <div className={styles.actions}>
        <Button
          variant={ai ? "secondary" : "primary"}
          onClick={() => {
            setMessage(null);
            setError(null);
            setAnalysing(true);
          }}
          disabled={disabled || busy || blocker !== null}
        >
          {ai ? "Re-analyse" : "Analyse my album"}
        </Button>
        {ai && (
          <Button
            variant="ghost"
            onClick={() => void removeAnalysis()}
            disabled={disabled || busy}
          >
            Remove AI analysis
          </Button>
        )}
      </div>
      {blocker && keyState.status !== "loading" && (
        <p className={styles.muted}>{blocker}</p>
      )}

      {providerKind === "local" && keyState.status === "ready" && (
        <>
          <h4 className={styles.sectionTitle}>Your computer</h4>
          <form
            className={styles.field}
            onSubmit={(event) => void saveLocalAi(event)}
          >
            <label htmlFor={urlInputId} className={styles.fieldLabel}>
              Address (from Tailscale)
            </label>
            <input
              id={urlInputId}
              className={styles.input}
              type="url"
              inputMode="url"
              placeholder="https://my-mac.tail1234.ts.net"
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={urlInput}
              onChange={(event) => setUrlInput(event.target.value)}
            />
            <label htmlFor={modelInputId} className={styles.fieldLabel}>
              Vision model
            </label>
            <input
              id={modelInputId}
              className={styles.input}
              autoComplete="off"
              autoCapitalize="off"
              autoCorrect="off"
              spellCheck={false}
              value={modelInput}
              onChange={(event) => setModelInput(event.target.value)}
            />
            <div className={styles.actions}>
              <Button
                type="submit"
                disabled={
                  busy || urlInput.trim() === "" || modelInput.trim() === ""
                }
              >
                {localAi ? "Save & test again" : "Save & test"}
              </Button>
            </div>
          </form>
          <ul className={`${styles.bullets} ${styles.muted}`}>
            <li>
              Free: the AI runs in Ollama on your own computer, and your photos
              never leave your devices.
            </li>
            <li>
              Your computer must be on and awake with Ollama running, and
              Tailscale on for both devices.
            </li>
            <li>Slower than Claude: a full album can take several minutes.</li>
          </ul>
        </>
      )}

      {providerKind === "anthropic" && (
        <h4 className={styles.sectionTitle}>Your API key</h4>
      )}
      {keyState.status === "error" && (
        <p className={styles.error} role="alert">
          The key setting couldn’t be read from this device’s storage.
        </p>
      )}
      {providerKind !== "anthropic" ? null : savedKey !== null ? (
        <div className={styles.actions}>
          <p className={styles.text}>Key saved ({apiKeyHint(savedKey)})</p>
          <Button
            variant="ghost"
            onClick={() => void removeKey()}
            disabled={busy}
          >
            Remove key
          </Button>
        </div>
      ) : (
        keyState.status === "ready" && (
          <form
            className={styles.field}
            onSubmit={(event) => void saveKey(event)}
          >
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
              <Button type="submit" disabled={busy || keyInput.trim() === ""}>
                Save key
              </Button>
            </div>
          </form>
        )
      )}
      {providerKind === "anthropic" && (
        <ul className={`${styles.bullets} ${styles.muted}`}>
          <li>
            Get a key at console.anthropic.com. Each analysis is billed to your
            Anthropic account.
          </li>
          <li>
            Set a monthly spend limit in the console so costs can’t surprise
            you.
          </li>
          <li>
            The key stays on this phone. It isn’t included in backups and is
            only sent to Anthropic.
          </li>
        </ul>
      )}

      <div role="status" aria-live="polite">
        {message && <p className={styles.muted}>{message}</p>}
      </div>
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}

      {analysing && providerConfig !== null && (
        <StyleAnalysisSheet
          provider={providerConfig}
          profile={profile}
          photos={photos}
          wardrobe={wardrobe}
          onApplied={() => {
            setAnalysing(false);
            setMessage("Your style was updated from the analysis.");
          }}
          onClose={() => setAnalysing(false)}
        />
      )}
    </section>
  );
}
