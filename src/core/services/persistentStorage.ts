/**
 * Asks the browser to treat this origin's storage as persistent (less likely to be evicted).
 * This is a request, not a guarantee — users can still clear site data. Returns the result
 * or null when the API is unavailable.
 */
export async function requestPersistentStorage(): Promise<boolean | null> {
  if (!navigator.storage?.persist) return null;
  if (await navigator.storage.persisted()) return true;
  return navigator.storage.persist();
}
