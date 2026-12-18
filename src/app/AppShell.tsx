import type { ReactNode } from 'react';
import { DESTINATIONS, type DestinationId } from './destinations';
import styles from './AppShell.module.css';

interface AppShellProps {
  current: DestinationId;
  onNavigate: (id: DestinationId) => void;
  children: ReactNode;
}

/** Mobile-first layout: scrolling content with a bottom tab bar (shown once there is more than one destination). */
export function AppShell({ current, onNavigate, children }: AppShellProps) {
  return (
    <div className={styles.shell}>
      <main className={styles.main}>{children}</main>
      {DESTINATIONS.length > 1 && (
        <nav className={styles.tabBar} aria-label="Primary">
          {DESTINATIONS.map((d) => (
            <button
              key={d.id}
              type="button"
              className={styles.tab}
              aria-current={d.id === current ? 'page' : undefined}
              onClick={() => onNavigate(d.id)}
            >
              {d.label}
            </button>
          ))}
        </nav>
      )}
    </div>
  );
}
