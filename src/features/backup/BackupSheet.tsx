import { useEffect, useId, useState, type ChangeEvent } from 'react';
import { useBackupService, useWardrobeRepository } from '../../app/RepositoryContext';
import { Button } from '../../components/Button';
import { Sheet } from '../../components/Sheet';
import { BackupValidationError, backupFileName, parseBackup, summarizeBackup } from '../../core/storage/backup';
import { canShareFiles, deliverFiles, photoFileName } from '../../core/services/shareFiles';
import { pluralize } from '../../core/utils/format';
import styles from './Backup.module.css';

const LAST_EXPORT_KEY = 'wardrobe:lastExportAt';

type Status = { kind: 'idle' } | { kind: 'busy'; message: string } | { kind: 'done'; message: string } | { kind: 'error'; message: string };

interface StorageInfo {
  persisted: boolean | null;
  usageMb: number | null;
}

export function BackupSheet({ onClose }: { onClose: () => void }) {
  const backup = useBackupService();
  const wardrobe = useWardrobeRepository();
  const importId = useId();
  const [status, setStatus] = useState<Status>({ kind: 'idle' });
  const [lastExport, setLastExport] = useState<string | null>(readLastExport);
  const storage = useStorageInfo();
  const busy = status.kind === 'busy';

  const exportBackup = async () => {
    setStatus({ kind: 'busy', message: 'Preparing backup…' });
    try {
      const data = await backup.exportBackup();
      const now = new Date();
      const file = new File([JSON.stringify(data)], backupFileName(now), { type: 'application/json' });
      const delivered = await deliverFiles([file], file.name);
      if (delivered === 'cancelled' || delivered === 'unsupported') {
        setStatus({ kind: 'idle' });
        return;
      }
      writeLastExport(now.toISOString());
      setLastExport(now.toISOString());
      setStatus({
        kind: 'done',
        message: `Backup created with ${pluralize(data.items.length, 'item')} and ${pluralize(data.outfits.length, 'outfit')}. Keep it somewhere safe, like Files or iCloud Drive.`,
      });
    } catch (error) {
      console.error('Backup export failed', error);
      setStatus({ kind: 'error', message: 'The backup could not be created. Please try again.' });
    }
  };

  const saveAllPhotos = async () => {
    setStatus({ kind: 'busy', message: 'Preparing photos…' });
    try {
      const items = await wardrobe.listItems();
      const files: File[] = [];
      for (const item of items) {
        const image = await wardrobe.getImage(item.imageId);
        if (!image) continue;
        const type = image.original.type || 'image/jpeg';
        files.push(new File([image.original], photoFileName(item.name, type, `-${item.id.slice(0, 4)}`), { type }));
      }
      if (files.length === 0) {
        setStatus({ kind: 'done', message: 'There are no photos to save yet.' });
        return;
      }
      const result = await deliverFiles(files);
      setStatus(
        result === 'shared'
          ? { kind: 'done', message: `Shared ${pluralize(files.length, 'photo')}. Choose “Save Images” to put them in Photos.` }
          : result === 'cancelled'
            ? { kind: 'idle' }
            : { kind: 'error', message: 'This browser can’t save several photos at once. Use Save photo on each item instead.' },
      );
    } catch (error) {
      console.error('Saving photos failed', error);
      setStatus({ kind: 'error', message: 'The photos could not be prepared. Please try again.' });
    }
  };

  const importBackup = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    setStatus({ kind: 'busy', message: 'Checking backup…' });
    try {
      const parsed = parseBackup(await file.text());
      const summary = summarizeBackup(parsed);
      const confirmed = window.confirm(
        `Replace everything in this app with the backup from ${formatDate(summary.exportedAt)} ` +
          `(${pluralize(summary.items, 'item')}, ${pluralize(summary.outfits, 'outfit')})?\n\nYour current wardrobe and outfits on this device will be removed. This cannot be undone.`,
      );
      if (!confirmed) {
        setStatus({ kind: 'idle' });
        return;
      }
      setStatus({ kind: 'busy', message: 'Restoring…' });
      const restored = await backup.restoreBackup(parsed);
      setStatus({ kind: 'done', message: `Restored ${pluralize(restored.items, 'item')} and ${pluralize(restored.outfits, 'outfit')}.` });
    } catch (error) {
      console.error('Backup import failed', error);
      setStatus({
        kind: 'error',
        message:
          error instanceof BackupValidationError
            ? `${error.message} Nothing was changed.`
            : 'The backup could not be restored. Nothing was changed.',
      });
    }
  };

  return (
    <Sheet title="Backup" closeLabel="Done" onRequestClose={() => !busy && onClose()}>
      <div className={styles.body}>
        <section className={styles.section}>
          <h3 className={styles.heading}>Where your wardrobe lives</h3>
          <p className={styles.text}>
            Your clothing, photos and outfits are stored only in this browser on this device — nothing is uploaded.
            Clearing website data in Safari, removing the app from your Home Screen, or the system freeing up space
            can erase it. Export a backup regularly and keep it somewhere safe.
          </p>
          <p className={styles.meta}>
            {storage.usageMb !== null && <>Using about {storage.usageMb.toFixed(1)} MB. </>}
            {storage.persisted === true && 'Storage is marked as persistent. '}
            {lastExport ? `Last backup: ${formatDate(lastExport)}.` : 'No backup made from this device yet.'}
          </p>
        </section>

        <section className={styles.section}>
          <h3 className={styles.heading}>Export</h3>
          <p className={styles.text}>Saves everything, including photos, into one file.</p>
          <Button block disabled={busy} onClick={() => void exportBackup()}>
            Export backup
          </Button>
        </section>

        <section className={styles.section}>
          <h3 className={styles.heading}>Save photos to your camera roll</h3>
          <p className={styles.text}>
            Optional extra copy of your original clothing photos in the Photos app. App updates don’t delete your
            wardrobe, but this keeps the pictures even if the app’s data is ever cleared. (Photos alone can’t restore
            item details or outfits — use Export for that.)
          </p>
          <Button variant="secondary" block disabled={busy || !canShareFiles([new File([], 'x.jpg', { type: 'image/jpeg' })])} onClick={() => void saveAllPhotos()}>
            Save all photos
          </Button>
        </section>

        <section className={styles.section}>
          <h3 className={styles.heading}>Restore</h3>
          <p className={styles.text}>Replaces everything in the app with a backup file. You’ll be asked to confirm.</p>
          <label htmlFor={importId} className={styles.fileButton} aria-disabled={busy}>
            Restore from file
          </label>
          <input
            id={importId}
            className="visually-hidden"
            type="file"
            accept=".json,application/json"
            disabled={busy}
            onChange={(e) => void importBackup(e)}
          />
        </section>

        {status.kind !== 'idle' && (
          <p className={status.kind === 'error' ? styles.error : styles.status} role={status.kind === 'error' ? 'alert' : 'status'}>
            {status.message}
          </p>
        )}
      </div>
    </Sheet>
  );
}

function useStorageInfo(): StorageInfo {
  const [info, setInfo] = useState<StorageInfo>({ persisted: null, usageMb: null });
  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const persisted = navigator.storage?.persisted ? await navigator.storage.persisted() : null;
      const estimate = navigator.storage?.estimate ? await navigator.storage.estimate() : null;
      const usageMb = estimate?.usage !== undefined ? estimate.usage / (1024 * 1024) : null;
      if (!cancelled) setInfo({ persisted, usageMb });
    };
    load().catch((error: unknown) => console.warn('Storage info unavailable', error));
    return () => {
      cancelled = true;
    };
  }, []);
  return info;
}

// localStorage holds only this per-device convenience; failures (private mode etc.) are harmless.
function readLastExport(): string | null {
  try {
    return localStorage.getItem(LAST_EXPORT_KEY);
  } catch {
    return null;
  }
}

function writeLastExport(value: string) {
  try {
    localStorage.setItem(LAST_EXPORT_KEY, value);
  } catch (error) {
    console.warn('Could not remember last export time', error);
  }
}

function formatDate(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? 'an unknown date' : date.toLocaleDateString(undefined, { dateStyle: 'medium' });
}

