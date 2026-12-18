import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '../components/Button';
import styles from './UpdatePrompt.module.css';

/**
 * Registers the service worker. When a new version is downloaded we ask before activating it,
 * so a reload never interrupts something the user is in the middle of.
 */
export function UpdatePrompt() {
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError(error: unknown) {
      console.error('Service worker registration failed', error);
    },
  });

  if (!needRefresh) return null;

  return (
    <div className={styles.banner} role="status">
      <span>A new version is ready.</span>
      <div className={styles.actions}>
        <Button variant="ghost" onClick={() => setNeedRefresh(false)}>
          Later
        </Button>
        <Button onClick={() => void updateServiceWorker(true)}>Update</Button>
      </div>
    </div>
  );
}
