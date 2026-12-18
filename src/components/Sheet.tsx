import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Button } from './Button';
import styles from './Sheet.module.css';

interface SheetProps {
  title: string;
  /** Called when the user asks to close (Cancel button or Escape). The parent decides whether to unmount. */
  onRequestClose: () => void;
  closeLabel?: string;
  headerAction?: ReactNode;
  children: ReactNode;
}

/** Full-screen modal built on the native <dialog> element (focus trapping + Escape handled by the browser). */
export function Sheet({ title, onRequestClose, closeLabel = 'Cancel', headerAction, children }: SheetProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();

  useEffect(() => {
    const dialog = ref.current;
    if (dialog && !dialog.open) dialog.showModal();
    return () => dialog?.close();
  }, []);

  return (
    <dialog
      ref={ref}
      className={styles.sheet}
      aria-labelledby={titleId}
      onCancel={(event) => {
        // Escape: let the parent decide (it may confirm discarding unsaved work).
        event.preventDefault();
        onRequestClose();
      }}
    >
      <div className={styles.inner}>
        <header className={styles.header}>
          <div>
            <Button variant="ghost" onClick={onRequestClose}>
              {closeLabel}
            </Button>
          </div>
          <h2 id={titleId} className={styles.title}>
            {title}
          </h2>
          <div className={styles.headerEnd}>{headerAction}</div>
        </header>
        <div className={styles.body}>{children}</div>
      </div>
    </dialog>
  );
}
