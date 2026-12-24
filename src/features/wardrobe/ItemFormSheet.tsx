import { useId, useRef, useState, type ChangeEvent } from 'react';
import { useWardrobeRepository } from '../../app/RepositoryContext';
import { BlobImage } from '../../components/BlobImage';
import { Button } from '../../components/Button';
import { MultiChoiceChips, SingleChoiceChips, toOptions } from '../../components/ChipGroup';
import { Sheet } from '../../components/Sheet';
import { colorOptions } from '../../components/colorOptions';
import {
  CATEGORIES,
  CATEGORY_LABELS,
  LAYERED_CATEGORIES,
  LAYERS,
  LAYER_LABELS,
  SEASONS,
  SUGGESTED_COLORS,
  SUGGESTED_STYLES,
  displayBlob,
  hasTransparentDisplay,
  parseTags,
  type Category,
  type ClothingItem,
  type CropRect,
  type EraseStroke,
  type ImageId,
  type Layer,
  type OutlinePoint,
  type PhotoEdit,
  type Season,
} from '../../core/models/clothing';
import { mergeDetectedColors } from '../../core/services/colorDetection';
import { ImageImportError, detectColorsFromBlob, processImportedImage } from '../../core/services/imageProcessing';
import { requestPersistentStorage } from '../../core/services/persistentStorage';
import { ItemNotFoundError, type ProcessedImage } from '../../core/storage/wardrobeRepository';
import { CropPhotoSheet } from './CropPhotoSheet';
import { ItemThumbnail } from './ItemThumbnail';
import { useStoredImage } from './hooks';
import styles from './Wardrobe.module.css';

type PhotoState =
  | { status: 'empty' }
  | { status: 'existing'; imageId: ImageId }
  | { status: 'processing' }
  | { status: 'ready'; image: ProcessedImage }
  | { status: 'error'; message: string; previous: PhotoState };

interface FormValues {
  name: string;
  category: Category | null;
  layer: Layer | null;
  colors: string[];
  seasons: Season[];
  styles: string[];
  tags: string;
  notes: string;
}

const EMPTY_VALUES: FormValues = {
  name: '',
  category: null,
  layer: null,
  colors: [],
  seasons: [],
  styles: [],
  tags: '',
  notes: '',
};

function valuesFromItem(item: ClothingItem): FormValues {
  return { ...item, tags: item.tags.join(', ') };
}

/** Suggested values plus any custom values already on the item, so nothing disappears when editing. */
function withExisting(suggested: readonly string[], current: readonly string[]): string[] {
  return [...suggested, ...current.filter((v) => !suggested.includes(v))];
}

interface ItemFormSheetProps {
  /** Omit to add a new item; pass an item to edit it. */
  item?: ClothingItem;
  onClose: () => void;
}

/** Add or edit a clothing item. */
export function ItemFormSheet({ item, onClose }: ItemFormSheetProps) {
  const repository = useWardrobeRepository();
  const isEdit = item !== undefined;

  const [photo, setPhoto] = useState<PhotoState>(item ? { status: 'existing', imageId: item.imageId } : { status: 'empty' });
  // Loaded only to know whether an existing photo already has a cutout, and to reprocess its original.
  const existingImage = useStoredImage(item?.imageId ?? NO_IMAGE);
  const existingData = existingImage.status === 'ready' ? existingImage.data : undefined;
  const [removeBgChoice, setRemoveBgChoice] = useState<boolean | null>(null);
  const removeBg =
    removeBgChoice ?? (photo.status === 'existing' ? Boolean(existingData?.cutout) : readRemoveBackgroundPreference());
  const [cutoutNote, setCutoutNote] = useState<string | null>(null);
  const [cropping, setCropping] = useState(false);
  // The untouched original and its current crop / traced outline: every reprocess starts from these.
  const originalSource =
    photo.status === 'ready' ? photo.image.original : photo.status === 'existing' ? existingData?.original : undefined;
  const currentCrop: CropRect | null =
    photo.status === 'ready' ? photo.image.crop : photo.status === 'existing' ? (existingData?.crop ?? null) : null;
  const currentOutline: OutlinePoint[] | null =
    photo.status === 'ready'
      ? photo.image.outline
      : photo.status === 'existing'
        ? (existingData?.outline ?? null)
        : null;
  const currentErase: EraseStroke[] | null =
    photo.status === 'ready'
      ? (photo.image.erase ?? null)
      : photo.status === 'existing'
        ? (existingData?.erase ?? null)
        : null;
  const [values, setValues] = useState<FormValues>(item ? valuesFromItem(item) : EMPTY_VALUES);
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const update = <K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((v) => ({ ...v, [key]: value }));
    setDirty(true);
  };

  // Colors detected from the photo. They fill an empty Colors field automatically until the user picks
  // colors themselves; after that they are only offered as a suggestion and never overwrite a choice.
  const [detectedColors, setDetectedColors] = useState<string[]>([]);
  const [colorsAutoFilled, setColorsAutoFilled] = useState(false);
  const colorsChosenRef = useRef(false);
  const startedWithColors = (item?.colors.length ?? 0) > 0;
  const [detecting, setDetecting] = useState(false);
  const [detectMessage, setDetectMessage] = useState<string | null>(null);

  /** Any color change made by the user: from now on detection only suggests. */
  const chooseColors = (colors: string[]) => {
    colorsChosenRef.current = true;
    setColorsAutoFilled(false);
    setDetectMessage(null);
    update('colors', colors);
  };

  const applyDetectedColors = (found: string[]) => {
    setDetectedColors(found);
    // Untouched and the item had no colors: whatever is in the field was auto-filled, so refresh it.
    if (colorsChosenRef.current || startedWithColors) return;
    setValues((v) => ({ ...v, colors: found }));
    setColorsAutoFilled(found.length > 0);
  };

  const detectFromExistingPhoto = async () => {
    if (!existingData) return;
    setDetecting(true);
    setDetectMessage(null);
    try {
      const found = await detectColorsFromBlob(displayBlob(existingData));
      if (found.length === 0) {
        setDetectMessage('No clear colors found in this photo. Pick them below.');
      } else {
        chooseColors(mergeDetectedColors(values.colors, found));
        setDetectedColors(found);
      }
    } catch (error) {
      console.error('Color detection failed', error);
      setDetectMessage('Couldn’t read the colors from this photo. Pick them below.');
    } finally {
      setDetecting(false);
    }
  };

  const missingDetected = detectedColors.filter((c) => !values.colors.includes(c));

  const hasPhoto = photo.status === 'ready' || photo.status === 'existing';
  const canSave = hasPhoto && values.category !== null && !saving && (!isEdit || dirty);

  const process = async (source: Blob, removeBackground: boolean, edit: PhotoEdit) => {
    const previous = photo;
    setPhoto({ status: 'processing' });
    setCutoutNote(null);
    try {
      const result = await processImportedImage(source, {
        removeBackground,
        crop: edit.crop,
        outline: edit.outline,
        erase: edit.erase,
      });
      setPhoto({ status: 'ready', image: result.image });
      setCutoutNote(result.cutoutNote);
      applyDetectedColors(result.detectedColors);
      setDirty(true);
    } catch (error) {
      console.error('Photo import failed', error);
      const message = error instanceof ImageImportError ? error.message : 'Something went wrong reading that photo.';
      setPhoto({ status: 'error', message, previous });
    }
  };

  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // allow picking the same file again
    if (!file) return; // user cancelled the picker
    void process(file, removeBg, { crop: null, outline: null, erase: null }); // a new photo starts uncropped
  };

  const toggleRemoveBackground = (enabled: boolean) => {
    setRemoveBgChoice(enabled);
    writeRemoveBackgroundPreference(enabled);
    // Re-run on the untouched original so turning it off restores the full photo.
    if (originalSource) void process(originalSource, enabled, { crop: currentCrop, outline: currentOutline, erase: currentErase });
  };

  const applyCrop = (edit: PhotoEdit) => {
    setCropping(false);
    if (originalSource) void process(originalSource, removeBg, edit);
  };

  // Something was done to the photo (crop, trace, erasing or background removal) that can be undone.
  const hasCutout = photo.status === 'ready' ? photo.image.cutout !== null : photo.status === 'existing' && Boolean(existingData?.cutout);
  const eraseCount = currentErase?.length ?? 0;
  const isEdited = currentCrop !== null || currentOutline !== null || eraseCount > 0 || hasCutout;

  /** Back to the untouched photo: no crop, trace, erasing or background removal (the saved preference is left alone). */
  const revertToOriginal = () => {
    if (!originalSource) return;
    setRemoveBgChoice(false);
    void process(originalSource, false, { crop: null, outline: null, erase: null });
  };

  const requestClose = () => {
    if (saving) return;
    if (dirty && !window.confirm(isEdit ? 'Discard your changes?' : 'Discard this item?')) return;
    onClose();
  };

  const save = async () => {
    if (!hasPhoto || values.category === null) return;
    const draft = { ...values, category: values.category, tags: parseTags(values.tags) };
    setSaving(true);
    setSaveError(null);
    try {
      if (item) {
        await repository.updateItem(item.id, draft, photo.status === 'ready' ? photo.image : undefined);
      } else if (photo.status === 'ready') {
        await repository.addItem(draft, photo.image);
        // Best effort: ask the browser not to evict our data. Failure here doesn't affect the save.
        requestPersistentStorage().catch((error: unknown) => console.warn('persist() failed', error));
      }
      onClose();
    } catch (error) {
      console.error('Saving item failed', error);
      setSaveError(describeSaveError(error));
      setSaving(false);
    }
  };

  return (
    <Sheet
      title={isEdit ? 'Edit item' : 'Add clothing'}
      onRequestClose={requestClose}
      headerAction={
        <Button onClick={() => void save()} disabled={!canSave}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      }
    >
      <div className={styles.form}>
        <PhotoPicker photo={photo} alt={values.name || 'Clothing photo'} onFile={handleFile} />
        {hasPhoto && (
          <div className={isEdited ? styles.photoActions : undefined}>
            <Button variant="secondary" block onClick={() => setCropping(true)} disabled={!originalSource}>
              {currentCrop || currentOutline || eraseCount > 0 ? 'Adjust crop or erase' : 'Crop or erase'}
            </Button>
            {isEdited && (
              <Button variant="secondary" block onClick={revertToOriginal} disabled={!originalSource}>
                Revert to original
              </Button>
            )}
          </div>
        )}
        <label className={styles.switchRow}>
          <input
            type="checkbox"
            role="switch"
            className={styles.switch}
            checked={removeBg && !currentOutline}
            disabled={
              photo.status === 'processing' || (photo.status === 'existing' && !existingData) || currentOutline !== null
            }
            onChange={(e) => toggleRemoveBackground(e.target.checked)}
          />
          <span>
            <span className={styles.switchLabel}>Remove background</span>
            <span className={styles.switchHint}>
              {currentOutline
                ? 'Traced outline already removes the background.'
                : 'Crops to the clothing and saves a transparent PNG. Works best on a plain surface. Use Crop or erase first to cut out a busy background.'}
            </span>
          </span>
        </label>
        {hasPhoto && eraseCount > 0 && (
          <p className={styles.hint} role="status">
            Erased {eraseCount} {eraseCount === 1 ? 'area' : 'areas'}.
          </p>
        )}
        {cutoutNote && <p className={styles.hint}>{cutoutNote}</p>}

        <SingleChoiceChips
          legend="Category (required)"
          options={toOptions(CATEGORIES, CATEGORY_LABELS)}
          value={values.category}
          onChange={(v) => update('category', v)}
        />

        <label className={styles.field}>
          <span className={styles.label}>Name</span>
          <input
            className={styles.input}
            value={values.name}
            onChange={(e) => update('name', e.target.value)}
            placeholder="e.g. White linen shirt"
            autoComplete="off"
            enterKeyHint="done"
          />
        </label>

        {values.category !== null && LAYERED_CATEGORIES.includes(values.category) && (
          <SingleChoiceChips
            legend="Layer"
            allowNone
            options={toOptions(LAYERS, LAYER_LABELS)}
            value={values.layer}
            onChange={(v) => update('layer', v)}
          />
        )}
        <div className={styles.colorField}>
          <MultiChoiceChips
            legend="Colors"
            options={colorOptions(withExisting(SUGGESTED_COLORS, values.colors))}
            value={values.colors}
            onChange={chooseColors}
          />
          {colorsAutoFilled ? (
            <p className={styles.hint}>Detected from the photo — tap to change.</p>
          ) : (
            missingDetected.length > 0 && (
              <p className={styles.detectedColors}>
                <span>Detected: {detectedColors.join(', ')}</span>
                <button
                  type="button"
                  className={styles.textButton}
                  onClick={() => chooseColors(mergeDetectedColors(values.colors, detectedColors))}
                >
                  Use these
                </button>
              </p>
            )
          )}
          {photo.status === 'existing' && existingData && (
            <div className={styles.detectedColors}>
              <button
                type="button"
                className={styles.textButton}
                onClick={() => void detectFromExistingPhoto()}
                disabled={detecting}
              >
                {detecting ? 'Detecting…' : 'Detect from photo'}
              </button>
              {detectMessage && (
                <span className={styles.hint} role="status">
                  {detectMessage}
                </span>
              )}
            </div>
          )}
          <AddValueField
            label="Add a color"
            placeholder="e.g. teal, heather grey"
            onAdd={(color) => chooseColors(values.colors.includes(color) ? values.colors : [...values.colors, color])}
          />
        </div>
        <MultiChoiceChips
          legend="Seasons"
          options={toOptions(SEASONS)}
          value={values.seasons}
          onChange={(v) => update('seasons', v)}
        />
        <MultiChoiceChips
          legend="Style"
          options={toOptions(withExisting(SUGGESTED_STYLES, values.styles))}
          value={values.styles}
          onChange={(v) => update('styles', v)}
        />

        <label className={styles.field}>
          <span className={styles.label}>Tags</span>
          <input
            className={styles.input}
            value={values.tags}
            onChange={(e) => update('tags', e.target.value)}
            placeholder="Separate with commas, e.g. linen, work"
            autoComplete="off"
            autoCapitalize="none"
          />
        </label>

        <label className={styles.field}>
          <span className={styles.label}>Notes</span>
          <textarea
            className={styles.input}
            rows={3}
            value={values.notes}
            onChange={(e) => update('notes', e.target.value)}
          />
        </label>

        {saveError && (
          <p className={styles.error} role="alert">
            {saveError}
          </p>
        )}
        {hasPhoto && values.category === null && <p className={styles.hint}>Choose a category to save.</p>}
      </div>
      {cropping && originalSource && (
        <CropPhotoSheet
          source={originalSource}
          initialCrop={currentCrop}
          initialOutline={currentOutline}
          initialErase={currentErase}
          removeBackground={removeBg && !currentOutline}
          onApply={applyCrop}
          onClose={() => setCropping(false)}
        />
      )}
    </Sheet>
  );
}

const NO_IMAGE = '';
const REMOVE_BG_KEY = 'wardrobe:removeBackground';

// Per-device convenience setting; defaults to on. Storage failures are harmless.
function readRemoveBackgroundPreference(): boolean {
  try {
    return localStorage.getItem(REMOVE_BG_KEY) !== 'false';
  } catch {
    return true;
  }
}

function writeRemoveBackgroundPreference(enabled: boolean) {
  try {
    localStorage.setItem(REMOVE_BG_KEY, String(enabled));
  } catch (error) {
    console.warn('Could not remember background setting', error);
  }
}

/** Small inline "add your own value" input (Enter or the Add button). Values are lowercased. */
function AddValueField({ label, placeholder, onAdd }: { label: string; placeholder: string; onAdd: (value: string) => void }) {
  const [text, setText] = useState('');
  const submit = () => {
    const value = text.trim().toLowerCase();
    if (!value) return;
    onAdd(value);
    setText('');
  };
  return (
    <div className={styles.addValue}>
      <input
        className={styles.input}
        aria-label={label}
        placeholder={placeholder}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submit();
          }
        }}
        autoComplete="off"
        autoCapitalize="none"
        enterKeyHint="done"
      />
      <Button variant="secondary" onClick={submit} disabled={!text.trim()}>
        Add
      </Button>
    </div>
  );
}

function describeSaveError(error: unknown): string {
  if (error instanceof DOMException && error.name === 'QuotaExceededError') {
    return 'This device is out of storage space for the app. Free up space and try again.';
  }
  if (error instanceof ItemNotFoundError) return 'This item was deleted, so the changes could not be saved.';
  return 'The item could not be saved. Please try again.';
}

interface PhotoPickerProps {
  photo: PhotoState;
  alt: string;
  onFile: (e: ChangeEvent<HTMLInputElement>) => void;
}

function PhotoPicker({ photo, alt, onFile }: PhotoPickerProps) {
  const cameraId = useId();
  const libraryId = useId();
  // After a failed import, keep showing whatever photo was there before.
  const shown = photo.status === 'error' ? photo.previous : photo;
  const hasPhoto = shown.status === 'ready' || shown.status === 'existing';

  return (
    <div className={styles.photoPicker}>
      <div className={styles.photoFrame}>
        {shown.status === 'ready' && (
          <BlobImage
            blob={shown.image.cutout ?? shown.image.cropped ?? shown.image.thumbnail}
            alt={alt}
            className={styles.photoPreview}
            data-cutout={hasTransparentDisplay(shown.image) ? 'true' : undefined}
            data-cropped={!hasTransparentDisplay(shown.image) && shown.image.cropped ? 'true' : undefined}
          />
        )}
        {shown.status === 'existing' && <ItemThumbnail imageId={shown.imageId} alt={alt} />}
        {(shown.status === 'empty' || shown.status === 'processing') && (
          <span className={styles.photoPlaceholder}>
            {shown.status === 'processing' ? 'Preparing photo…' : 'No photo yet'}
          </span>
        )}
      </div>
      {photo.status === 'error' && (
        <p className={styles.error} role="alert">
          {photo.message}
        </p>
      )}
      <div className={styles.photoActions}>
        {/* Labels styled as buttons trigger the native pickers; no JS click() needed (works in iOS standalone). */}
        <label htmlFor={cameraId} className={styles.fileButton}>
          {hasPhoto ? 'Retake' : 'Take photo'}
        </label>
        <input
          id={cameraId}
          className="visually-hidden"
          type="file"
          accept="image/*"
          capture="environment"
          onChange={onFile}
        />
        <label htmlFor={libraryId} className={styles.fileButton}>
          {hasPhoto ? 'Choose another' : 'Choose from library'}
        </label>
        <input id={libraryId} className="visually-hidden" type="file" accept="image/*" onChange={onFile} />
      </div>
    </div>
  );
}
