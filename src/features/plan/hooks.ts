import { useEffect, useState } from 'react';
import { usePlanRepository } from '../../app/RepositoryContext';
import { toLocalDateKey, type DateKey, type DayPlan } from '../../core/models/plan';
import type { LoadState } from '../wardrobe/hooks';

/** Live plans for an inclusive date range. */
export function usePlans(from: DateKey, to: DateKey): LoadState<DayPlan[]> {
  const repository = usePlanRepository();
  const [state, setState] = useState<LoadState<DayPlan[]>>({ status: 'loading' });

  useEffect(() => {
    const subscription = repository.observePlans(
      from,
      to,
      (data) => setState({ status: 'ready', data }),
      (error) => {
        console.error('Failed to load plans', error);
        setState({ status: 'error', error });
      },
    );
    return () => subscription.unsubscribe();
  }, [repository, from, to]);

  return state;
}

/** Today's local date key; refreshed when the app returns to the foreground (e.g. the next morning). */
export function useTodayKey(): DateKey {
  const [today, setToday] = useState(() => toLocalDateKey(new Date()));

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === 'visible') setToday(toLocalDateKey(new Date()));
    };
    document.addEventListener('visibilitychange', refresh);
    window.addEventListener('focus', refresh);
    return () => {
      document.removeEventListener('visibilitychange', refresh);
      window.removeEventListener('focus', refresh);
    };
  }, []);

  return today;
}
