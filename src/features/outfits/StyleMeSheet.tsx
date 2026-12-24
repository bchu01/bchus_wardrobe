import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
} from "react";
import {
  useOutfitRepository,
  useStylistFeedbackRepository,
} from "../../app/RepositoryContext";
import { Button } from "../../components/Button";
import { Sheet } from "../../components/Sheet";
import {
  CATEGORIES,
  CATEGORY_LABELS,
  type Category,
  type ClothingItem,
  type ItemId,
} from "../../core/models/clothing";
import type { Outfit } from "../../core/models/outfit";
import { UnknownItemsError } from "../../core/storage/outfitRepository";
import { countOutfitRatings } from "../../core/stylist/feedbackSignals";
import { DEFAULT_RULES } from "../../core/stylist/rules";
import { createRulesStylist } from "../../core/stylist/rulesStylist";
import {
  MY_STYLE_TAG,
  suggestInMyStyle,
} from "../../core/stylist/styleFormulas";
import type {
  OccasionRule,
  StylistContext,
  StylistFeedback,
  StylistRequest,
  StylistResult,
} from "../../core/stylist/types";
import { albumSourceNote } from "../style-profile/albumCopy";
import { useStyleProfile } from "../style-profile/hooks";
import { MyStyleSheet } from "../style-profile/MyStyleSheet";
import { ItemThumbnail } from "../wardrobe/ItemThumbnail";
import wardrobeStyles from "../wardrobe/Wardrobe.module.css";
import { OutfitCollage } from "./OutfitCollage";
import { resolvePieces, useOutfits } from "./hooks";
import styles from "./Outfits.module.css";

const SUGGESTION_COUNT = 3;
const RECENT_LIMIT = 15;
const FALLBACK_NAME = "Styled look";
const MY_STYLE_NAME = "My style look";
const EXAMPLES = [
  "Dinner",
  "Office",
  "Date night",
  "Weekend casual",
  "Minimalist",
  "Cold day",
  "Beach",
] as const;

interface StyleMeSheetProps {
  wardrobe: readonly ClothingItem[];
  onSaved: (outfit: Outfit) => void;
  onClose: () => void;
}

interface Card {
  key: string;
  /** A style-album formula name ("Relaxed tailoring"), or null for a numbered look. */
  title: string | null;
  itemIds: ItemId[];
  reasons: string[];
  rating: "up" | "down" | null;
  /** Pieces the user replaced in this card; never offered again for it. */
  rejected: ItemId[];
  /** The piece currently being replaced, if any. */
  replacing: ItemId | null;
  message: string | null;
}

/** The request the current cards came from, reused for Replace, Regenerate and feedback. */
interface LastRequest {
  /** "prompt" = typed request; "my-style" = In my style (no prompt, driven by the profile). */
  mode: "prompt" | "my-style";
  prompt: string;
  anchorItemIds: ItemId[];
  occasionId: string | null;
}

type Status =
  | { kind: "idle" }
  | { kind: "loading" }
  | { kind: "done"; message: string }
  | { kind: "error"; message: string };

let cardCounter = 0;
const nextCardKey = () => `card-${++cardCounter}`;

/** A natural-language "Style me" flow: suggestions built on this device from the user's own pieces. */
export function StyleMeSheet({
  wardrobe,
  onSaved,
  onClose,
}: StyleMeSheetProps) {
  const outfitRepository = useOutfitRepository();
  const feedbackRepository = useStylistFeedbackRepository();
  const outfits = useOutfits();
  const stylist = useMemo(() => createRulesStylist(DEFAULT_RULES), []);
  const { stylistProfile } = useStyleProfile();
  const [myStyleOpen, setMyStyleOpen] = useState(false);

  const [prompt, setPrompt] = useState("");
  const [anchorIds, setAnchorIds] = useState<ItemId[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [category, setCategory] = useState<Category | null>(null);
  const [feedback, setFeedback] = useState<StylistFeedback[]>([]);
  const [recent, setRecent] = useState<ItemId[][]>([]);
  const [cards, setCards] = useState<Card[]>([]);
  const [notes, setNotes] = useState<string[]>([]);
  const [last, setLast] = useState<LastRequest | null>(null);
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const [name, setName] = useState("");
  const [savingKey, setSavingKey] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [feedbackError, setFeedbackError] = useState<string | null>(null);
  /** Ignores results from a batch that a newer one replaced. */
  const batchRef = useRef(0);

  const itemsById = useMemo(
    () => new Map<ItemId, ClothingItem>(wardrobe.map((i) => [i.id, i])),
    [wardrobe],
  );
  const presentCategories = CATEGORIES.filter((c) =>
    wardrobe.some((i) => i.category === c),
  );
  const pickable = category
    ? wardrobe.filter((i) => i.category === category)
    : wardrobe;
  const anchors = resolvePieces(anchorIds, itemsById);
  const savedOutfits = useMemo(
    () => (outfits.status === "ready" ? outfits.data : []),
    [outfits],
  );

  const loadFeedback = useCallback(
    () =>
      feedbackRepository.listFeedback().then(setFeedback, (cause: unknown) => {
        // Suggestions still work without past feedback; they just aren't personalised by it.
        console.error("Loading stylist feedback failed", cause);
        setFeedbackError(
          "Your past ratings couldn’t be loaded, so suggestions won’t use them this time.",
        );
      }),
    [feedbackRepository],
  );

  useEffect(() => {
    void loadFeedback();
  }, [loadFeedback]);

  const outfitRatingCount = useMemo(
    () => countOutfitRatings(feedback),
    [feedback],
  );

  const context = (recentSets: readonly ItemId[][]): StylistContext => ({
    wardrobe,
    savedOutfits,
    feedback,
    recent: recentSets,
    profile: stylistProfile,
  });

  const suggest = async (
    promptText: string,
    recentSets: readonly ItemId[][],
  ) => {
    const batch = ++batchRef.current;
    const ownedAnchors = anchorIds.filter((id) => itemsById.has(id));
    const request: StylistRequest = {
      prompt: promptText.trim(),
      anchorItemIds: ownedAnchors,
      excludeItemIds: [],
      lockedItemIds: [],
      count: SUGGESTION_COUNT,
    };
    setStatus({ kind: "loading" });
    setSaveError(null);
    let result: StylistResult;
    try {
      result = await stylist.suggest(request, context(recentSets));
    } catch (cause) {
      console.error("Stylist suggestion failed", cause);
      if (batch !== batchRef.current) return;
      setStatus({
        kind: "error",
        message: "Something went wrong while styling. Please try again.",
      });
      return;
    }
    if (batch !== batchRef.current) return;

    const occasionId = result.constraints.occasionId;
    setLast({
      mode: "prompt",
      prompt: request.prompt,
      anchorItemIds: ownedAnchors,
      occasionId,
    });
    setName(defaultName(request.prompt, occasionId));
    if (!result.ok) {
      setCards([]);
      setNotes([]);
      setStatus({ kind: "error", message: result.message });
      return;
    }
    const next = result.suggestions
      .map((s) => ({
        ...s,
        itemIds: s.itemIds.filter((id) => itemsById.has(id)),
      }))
      .filter((s) => s.itemIds.length > 0)
      .map<Card>((s) => ({
        key: nextCardKey(),
        title: null,
        itemIds: s.itemIds,
        reasons: s.reasons.slice(0, 3),
        rating: null,
        rejected: [],
        replacing: null,
        message: null,
      }));
    setCards(next);
    setNotes(result.notes);
    setStatus(
      next.length > 0
        ? {
            kind: "done",
            message: `${next.length} ${next.length === 1 ? "suggestion" : "suggestions"} ready.`,
          }
        : {
            kind: "error",
            message:
              "Nothing in your wardrobe fits that yet. Try a different prompt.",
          },
    );
  };

  /** "In my style": looks from the style album's formulas, then profile-weighted suggestions. */
  const suggestMyStyle = async (recentSets: readonly ItemId[][]) => {
    const batch = ++batchRef.current;
    setStatus({ kind: "loading" });
    setSaveError(null);
    // Let "Styling…" render before the synchronous stylist runs.
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    if (batch !== batchRef.current) return;
    let result: ReturnType<typeof suggestInMyStyle>;
    try {
      result = suggestInMyStyle(
        DEFAULT_RULES,
        context(recentSets),
        Math.random,
        SUGGESTION_COUNT,
      );
    } catch (cause) {
      console.error("In my style suggestion failed", cause);
      setStatus({
        kind: "error",
        message: "Something went wrong while styling. Please try again.",
      });
      return;
    }
    setLast({
      mode: "my-style",
      prompt: "",
      anchorItemIds: [],
      occasionId: null,
    });
    setName("");
    if (!result.ok) {
      setCards([]);
      setNotes([]);
      setStatus({ kind: "error", message: result.message });
      return;
    }
    const next = result.looks
      .map((look) => ({
        ...look,
        itemIds: look.itemIds.filter((id) => itemsById.has(id)),
      }))
      .filter((look) => look.itemIds.length > 0)
      .map<Card>((look) => ({
        key: nextCardKey(),
        title: look.title,
        itemIds: look.itemIds,
        reasons: look.reasons.slice(0, 3),
        rating: null,
        rejected: [],
        replacing: null,
        message: null,
      }));
    setCards(next);
    setNotes(result.notes);
    setStatus(
      next.length > 0
        ? {
            kind: "done",
            message: `${next.length} ${next.length === 1 ? "look" : "looks"} in your style ready.`,
          }
        : {
            kind: "error",
            message: "I couldn’t put a look together in your style yet.",
          },
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    void suggest(prompt, recent);
  };

  const regenerate = () => {
    const nextRecent = [...recent, ...cards.map((c) => c.itemIds)].slice(
      -RECENT_LIMIT,
    );
    setRecent(nextRecent);
    if (last?.mode === "my-style") void suggestMyStyle(nextRecent);
    else void suggest(last?.prompt ?? prompt, nextRecent);
  };

  const updateCard = (key: string, change: (card: Card) => Card) =>
    setCards((list) => list.map((c) => (c.key === key ? change(c) : c)));

  const rate = async (card: Card, rating: "up" | "down") => {
    if (card.rating === rating) return;
    updateCard(card.key, (c) => ({ ...c, rating }));
    setFeedbackError(null);
    try {
      await feedbackRepository.addFeedback({
        itemIds: card.itemIds,
        rating,
        prompt:
          last?.mode === "my-style" ? "in my style" : (last?.prompt ?? ""),
      });
      await loadFeedback();
    } catch (cause) {
      console.error("Saving stylist feedback failed", cause);
      updateCard(card.key, (c) => ({ ...c, rating: card.rating }));
      setFeedbackError("Your rating couldn’t be saved. Please try again.");
    }
  };

  const replace = async (card: Card, pieceId: ItemId) => {
    const rejected = [...card.rejected, pieceId];
    updateCard(card.key, (c) => ({ ...c, replacing: pieceId, message: null }));
    const request: StylistRequest = {
      prompt: last?.prompt ?? "",
      anchorItemIds: (last?.anchorItemIds ?? []).filter(
        (id) => id !== pieceId && itemsById.has(id),
      ),
      excludeItemIds: rejected,
      lockedItemIds: card.itemIds.filter(
        (id) => id !== pieceId && itemsById.has(id),
      ),
      count: 1,
    };
    try {
      const result = await stylist.suggest(request, context(recent));
      const replacement = result.ok ? result.suggestions[0] : undefined;
      const itemIds =
        replacement?.itemIds.filter((id: ItemId) => itemsById.has(id)) ?? [];
      if (!replacement || itemIds.length === 0) {
        updateCard(card.key, (c) => ({
          ...c,
          replacing: null,
          message: result.ok
            ? "Nothing else in your wardrobe fits that spot."
            : result.message,
        }));
        return;
      }
      updateCard(card.key, (c) => ({
        ...c,
        itemIds,
        reasons: replacement.reasons.slice(0, 3),
        rating: null,
        rejected,
        replacing: null,
      }));
    } catch (cause) {
      console.error("Replacing a suggested piece failed", cause);
      updateCard(card.key, (c) => ({
        ...c,
        replacing: null,
        message: "That piece couldn’t be replaced. Please try again.",
      }));
    }
  };

  const save = async (card: Card) => {
    setSavingKey(card.key);
    setSaveError(null);
    const occasionId = last?.occasionId ?? null;
    const myStyle = last?.mode === "my-style";
    const tags = myStyle
      ? ["styled", MY_STYLE_TAG]
      : occasionId
        ? ["styled", occasionId]
        : ["styled"];
    const notes = myStyle
      ? card.title
        ? `In my style: the “${card.title}” formula from your style album.`
        : "Styled in my style."
      : last?.prompt
        ? `Styled for “${last.prompt}”.`
        : "";
    try {
      const outfit = await outfitRepository.createOutfit({
        name:
          name.trim() ||
          card.title ||
          (myStyle ? MY_STYLE_NAME : FALLBACK_NAME),
        itemIds: card.itemIds.filter((id) => itemsById.has(id)),
        tags,
        notes,
      });
      onSaved(outfit);
    } catch (cause) {
      console.error("Saving styled outfit failed", cause);
      setSaveError(
        cause instanceof UnknownItemsError
          ? "Some pieces were deleted from your wardrobe. Try another suggestion."
          : "The outfit could not be saved. Please try again.",
      );
      setSavingKey(null);
    }
  };

  const toggleAnchor = (id: ItemId) =>
    setAnchorIds((ids) =>
      ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id],
    );

  const loading = status.kind === "loading";
  const visibleCards = cards.filter((c) =>
    c.itemIds.some((id) => itemsById.has(id)),
  );

  return (
    <Sheet
      title="Style me"
      onRequestClose={() => {
        if (savingKey === null) onClose();
      }}
    >
      <div className={styles.editor}>
        <p className={styles.styleIntro}>
          Suggestions are made on this device from your own wardrobe using style
          rules. Nothing is uploaded.
        </p>
        <div className={styles.styleAnchorHeader}>
          <p className={styles.note}>
            {stylistProfile
              ? "Using your style profile."
              : "Tell the stylist your taste for more personal looks."}
          </p>
          <Button variant="ghost" onClick={() => setMyStyleOpen(true)}>
            My style
          </Button>
        </div>
        {stylistProfile && (
          <section
            className={styles.myStyleMode}
            aria-labelledby="style-me-in-my-style"
          >
            <h3 id="style-me-in-my-style" className={wardrobeStyles.label}>
              In my style
            </h3>
            <p className={styles.note}>
              {stylistProfile.ai
                ? `Looks built from your style album’s outfit formulas and your own pieces. ${albumSourceNote(stylistProfile.ai)}`
                : "Looks built from your style survey and inspiration photos. Run the style album analysis in My style for outfit formulas."}
            </p>
            <Button
              block
              variant="secondary"
              disabled={loading}
              onClick={() => {
                setRecent([]);
                void suggestMyStyle([]);
              }}
            >
              Style me in my style
            </Button>
          </section>
        )}
        {outfitRatingCount > 0 && (
          <p className={styles.note}>
            Using your {outfitRatingCount} outfit{" "}
            {outfitRatingCount === 1 ? "rating" : "ratings"}.
          </p>
        )}

        <form className={styles.styleForm} onSubmit={submit}>
          <label className={wardrobeStyles.field}>
            <span className={wardrobeStyles.label}>
              What are you dressing for?
            </span>
            <input
              className={wardrobeStyles.input}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="e.g. dinner with friends, minimalist, no black"
              autoComplete="off"
              enterKeyHint="go"
            />
          </label>
          <div
            className={styles.styleExamples}
            role="group"
            aria-label="Example prompts"
          >
            {EXAMPLES.map((example) => (
              <button
                key={example}
                type="button"
                className={styles.filterChip}
                aria-pressed={
                  prompt.trim().toLowerCase() === example.toLowerCase()
                }
                onClick={() => setPrompt(example)}
              >
                {example}
              </button>
            ))}
          </div>

          <section aria-labelledby="style-anchors" className={styles.picker}>
            <div className={styles.styleAnchorHeader}>
              <h3 id="style-anchors" className={wardrobeStyles.label}>
                Build around…
              </h3>
              <Button
                variant="ghost"
                aria-expanded={pickerOpen}
                onClick={() => setPickerOpen((open) => !open)}
              >
                {pickerOpen
                  ? "Done"
                  : anchors.length > 0
                    ? "Change"
                    : "Choose pieces"}
              </Button>
            </div>
            {anchors.length > 0 ? (
              <ul className={styles.anchorChips}>
                {anchors.map((item) => (
                  <li key={item.id} className={styles.anchorChip}>
                    <span className={styles.anchorChipName}>{item.name}</span>
                    <button
                      type="button"
                      className={styles.anchorChipRemove}
                      aria-label={`Don’t build around ${item.name}`}
                      onClick={() => toggleAnchor(item.id)}
                    >
                      ×
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              !pickerOpen && (
                <p className={styles.note}>
                  Optional: pick pieces every suggestion should include.
                </p>
              )
            )}
            {pickerOpen && (
              <>
                {presentCategories.length > 1 && (
                  <div
                    className={styles.pickerFilter}
                    role="group"
                    aria-label="Show category"
                  >
                    <button
                      type="button"
                      className={styles.filterChip}
                      aria-pressed={category === null}
                      onClick={() => setCategory(null)}
                    >
                      All
                    </button>
                    {presentCategories.map((c) => (
                      <button
                        key={c}
                        type="button"
                        className={styles.filterChip}
                        aria-pressed={category === c}
                        onClick={() => setCategory(category === c ? null : c)}
                      >
                        {CATEGORY_LABELS[c]}
                      </button>
                    ))}
                  </div>
                )}
                <ul className={styles.pickerGrid}>
                  {pickable.map((item) => {
                    const selected = anchorIds.includes(item.id);
                    return (
                      <li key={item.id}>
                        <button
                          type="button"
                          className={styles.pickerTile}
                          aria-pressed={selected}
                          aria-label={`${item.name}${selected ? ", building around" : ""}`}
                          onClick={() => toggleAnchor(item.id)}
                        >
                          <div className={styles.pickerMedia}>
                            <ItemThumbnail imageId={item.imageId} alt="" />
                            {selected && (
                              <span className={styles.check} aria-hidden="true">
                                ✓
                              </span>
                            )}
                          </div>
                          <span className={styles.pickerName}>{item.name}</span>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              </>
            )}
          </section>

          <Button type="submit" block disabled={loading}>
            {loading ? "Styling…" : "Suggest"}
          </Button>
        </form>

        <div role="status" aria-live="polite" className={styles.styleStatus}>
          {status.kind === "loading" && <p className={styles.note}>Styling…</p>}
          {status.kind === "done" && (
            <span className={styles.visuallyHidden}>{status.message}</span>
          )}
          {status.kind === "error" && (
            <p className={styles.note}>{status.message}</p>
          )}
        </div>
        {notes.length > 0 && (
          <ul className={styles.styleNotes}>
            {notes.map((note) => (
              <li key={note}>{note}</li>
            ))}
          </ul>
        )}
        {feedbackError && (
          <p className={styles.error} role="alert">
            {feedbackError}
          </p>
        )}

        {visibleCards.length > 0 && (
          <>
            <label className={wardrobeStyles.field}>
              <span className={wardrobeStyles.label}>Name when saved</span>
              <input
                className={wardrobeStyles.input}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder={
                  last?.mode === "my-style"
                    ? "Formula name or “My style look”"
                    : FALLBACK_NAME
                }
                autoComplete="off"
                enterKeyHint="done"
              />
            </label>

            <ol className={styles.suggestionList} aria-label="Suggestions">
              {visibleCards.map((card, index) => {
                const pieces = resolvePieces(card.itemIds, itemsById);
                return (
                  <li
                    key={card.key}
                    className={styles.suggestionCard}
                    data-rejected={card.rating === "down" ? "true" : undefined}
                  >
                    <h3 className={styles.suggestionTitle}>
                      {card.title ?? `Look ${index + 1}`}
                    </h3>
                    <div className={styles.suggestionBody}>
                      <OutfitCollage pieces={pieces} />
                      {card.reasons.length > 0 && (
                        <ul className={styles.suggestionReasons}>
                          {card.reasons.map((reason) => (
                            <li key={reason}>{reason}</li>
                          ))}
                        </ul>
                      )}
                    </div>

                    <ul
                      className={styles.suggestionPieces}
                      aria-label={`Pieces in look ${index + 1}`}
                    >
                      {pieces.map((item) => (
                        <li key={item.id} className={styles.suggestionPiece}>
                          <div className={styles.suggestionPieceMedia}>
                            <ItemThumbnail imageId={item.imageId} alt="" />
                          </div>
                          <span className={styles.pieceName}>{item.name}</span>
                          <button
                            type="button"
                            className={styles.replaceButton}
                            aria-label={`Replace ${item.name}`}
                            disabled={card.replacing !== null || loading}
                            onClick={() => void replace(card, item.id)}
                          >
                            {card.replacing === item.id ? "…" : "Replace"}
                          </button>
                        </li>
                      ))}
                    </ul>
                    {card.message && (
                      <p className={styles.note}>{card.message}</p>
                    )}

                    <div className={styles.suggestionActions}>
                      <button
                        type="button"
                        className={styles.rateButton}
                        aria-label="Good suggestion"
                        aria-pressed={card.rating === "up"}
                        onClick={() => void rate(card, "up")}
                      >
                        <span aria-hidden="true">👍</span>
                      </button>
                      <button
                        type="button"
                        className={styles.rateButton}
                        aria-label="Not for me"
                        aria-pressed={card.rating === "down"}
                        onClick={() => void rate(card, "down")}
                      >
                        <span aria-hidden="true">👎</span>
                      </button>
                      <Button
                        className={styles.suggestionSave}
                        onClick={() => void save(card)}
                        disabled={savingKey !== null || card.replacing !== null}
                      >
                        {savingKey === card.key ? "Saving…" : "Save"}
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ol>

            <Button
              variant="secondary"
              block
              onClick={regenerate}
              disabled={loading}
            >
              Regenerate
            </Button>
          </>
        )}

        {saveError && (
          <p className={styles.error} role="alert">
            {saveError}
          </p>
        )}
      </div>
      {myStyleOpen && (
        <MyStyleSheet
          wardrobe={wardrobe}
          onClose={() => setMyStyleOpen(false)}
        />
      )}
    </Sheet>
  );
}

/** "Dinner look" from a recognised occasion, otherwise the first words of the prompt. */
function defaultName(prompt: string, occasionId: string | null): string {
  const occasion = occasionId
    ? DEFAULT_RULES.occasions.find((o: OccasionRule) => o.id === occasionId)
    : undefined;
  if (occasion) return `${occasion.label} look`;
  const words = prompt
    .trim()
    .split(/[\s,]+/)
    .filter(Boolean)
    .slice(0, 3)
    .join(" ");
  if (!words) return FALLBACK_NAME;
  return `${words.charAt(0).toUpperCase()}${words.slice(1)} look`;
}
