import { useId, useState, type ChangeEvent } from 'react';
import { useWardrobeRepository } from '../../app/RepositoryContext';
import { BlobImage } from '../../components/BlobImage';
import { Button } from '../../components/Button';
import { MultiChoiceChips, SingleChoiceChips, toOptions } from '../../components/ChipGroup';
import { Sheet } from '../../components/Sheet';
import {
  CATEGORIES,
  CATEGORY_LABELS,
  LAYERS,
  LAYER_LABELS,
  SEASONS,
  SUGGESTED_COLORS,
  SUGGESTED_STYLES,
  parseTags,
  type Category,
  type Layer,
  type Season,
} from '../../core/models/clothing';
import { ImageImportError, processImportedImage } from '../../core/services/imageProcessing';
import { requestPersistentStorage } from '../../core/services/persistentStorage';
import type { ProcessedImage } from '../../core/storage/wardrobeRepository';
import styles from './Wardrobe.module.css';

type PhotoState =
  | { status: 'empty' }
  | { status: 'processing' }
  | { status: 'ready'; image: ProcessedImage }
  | { status: 'error'; message: string };

export function AddItemSheet({ onClose }: { onClose: () => void }) {
  const repository = useWardrobeRepository();

  const [photo, setPhoto] = useState<PhotoState>({ status: 'empty' });
  const [name, setName] = useState('');
  const [category, setCategory] = useState<Category | null>(null);
  const [layer, setLayer] = useState<Layer | null>(null);
  const [colors, setColors] = useState<string[]>([]);
  const [seasons, setSeasons] = useState<Season[]>([]);
  const [styleTags, setStyleTags] = useState<string[]>([]);
  const [tags, setTags] = useState('');
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const canSave = photo.status === 'ready' && category !== null && !saving;
  const isDirty = photo.status === 'ready' || name.trim() !== '' || category !== null;

  const handleFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = ''; // allow picking the same file again
    if (!file) return; // user cancelled the picker
    setPhoto({ status: 'processing' });
    try {
      setPhoto({ status: 'ready', image: await processImportedImage(file) });
    } catch (error) {
      console.error('Photo import failed', error);
      const message = error instanceof ImageImportError ? error.message : 'Something went wrong reading that photo.';
      setPhoto({ status: 'error', message });
    }
  };

  const requestClose = () => {
    if (saving) return;
    if (isDirty && !window.confirm('Discard this item?')) return;
    onClose();
  };

  const save = async () => {
    if (photo.status !== 'ready' || category === null) return;
    setSaving(true);
    setSaveError(null);
    try {
      await repository.addItem(
        { name, category, layer, colors, seasons, styles: styleTags, tags: parseTags(tags), notes },
        photo.image,
      );
      // Best effort: ask the browser not to evict our data. Failure here doesn't affect the save.
      requestPersistentStorage().catch((error: unknown) => console.warn('persist() failed', error));
      onClose();
    } catch (error) {
      console.error('Saving item failed', error);
      const quota = error instanceof DOMException && error.name === 'QuotaExceededError';
      setSaveError(
        quota
          ? 'This device is out of storage space for the app. Free up space and try again.'
          : 'The item could not be saved. Please try again.',
      );
      setSaving(false);
    }
  };

  return (
    <Sheet
      title="Add clothing"
      onRequestClose={requestClose}
      headerAction={
        <Button onClick={() => void save()} disabled={!canSave}>
          {saving ? 'Saving…' : 'Save'}
        </Button>
      }
    >
      <div className={styles.form}>
        <PhotoPicker photo={photo} onFile={handleFile} />

        <SingleChoiceChips legend="Category (required)"
          options={toOptions(CATEGORIES, CATEGORY_LABELS)}
          value={category}
          onChange={setCategory}
        />

        <label className={styles.field}>
          <span className={styles.label}>Name</span>
          <input
            className={styles.input}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. White linen shirt"
            autoComplete="off"
            enterKeyHint="done"
          />
        </label>

        <SingleChoiceChips legend="Layer"
          allowNone
          options={toOptions(LAYERS, LAYER_LABELS)}
          value={layer}
          onChange={setLayer}
        />
        <MultiChoiceChips legend="Colors" options={toOptions<string>(SUGGESTED_COLORS)} value={colors} onChange={setColors} />
        <MultiChoiceChips legend="Seasons" options={toOptions(SEASONS)} value={seasons} onChange={setSeasons} />
        <MultiChoiceChips legend="Style" options={toOptions<string>(SUGGESTED_STYLES)} value={styleTags} onChange={setStyleTags} />

        <label className={styles.field}>
          <span className={styles.label}>Tags</span>
          <input
            className={styles.input}
            value={tags}
            onChange={(e) => setTags(e.target.value)}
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
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
          />
        </label>

        {saveError && (
          <p className={styles.error} role="alert">
            {saveError}
          </p>
        )}
        {photo.status === 'ready' && category === null && (
          <p className={styles.hint}>Choose a category to save.</p>
        )}
      </div>
    </Sheet>
  );
}

function PhotoPicker({ photo, onFile }: { photo: PhotoState; onFile: (e: ChangeEvent<HTMLInputElement>) => void }) {
  const cameraId = useId();
  const libraryId = useId();

  return (
    <div className={styles.photoPicker}>
      <div className={styles.photoFrame}>
        {photo.status === 'ready' ? (
          <BlobImage blob={photo.image.thumbnail} alt="Selected clothing photo" className={styles.photoPreview} />
        ) : (
          <span className={styles.photoPlaceholder}>
            {photo.status === 'processing' ? 'Preparing photo…' : 'No photo yet'}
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
          {photo.status === 'ready' ? 'Retake' : 'Take photo'}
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
          {photo.status === 'ready' ? 'Choose another' : 'Choose from library'}
        </label>
        <input id={libraryId} className="visually-hidden" type="file" accept="image/*" onChange={onFile} />
      </div>
    </div>
  );
}
