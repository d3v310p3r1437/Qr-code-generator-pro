/**
 * One-shot request cache for the first screen.
 *
 * index.tsx starts the first screen's API calls before React and the page's
 * code have loaded; the page then takes the answer instead of asking again.
 * Each entry is used once and only within a few seconds, so a later reload
 * or retry always goes to the server.
 */
const TTL_MS = 15_000;
const store = new Map<string, { promise: Promise<unknown>; at: number }>();

export function prefetch<T>(key: string, run: () => Promise<T>): void {
  if (store.has(key)) return;
  const promise = run();
  // Errors are seen by whoever takes the promise; never unhandled here.
  promise.catch(() => undefined);
  store.set(key, { promise, at: Date.now() });
}

/** The prefetched request for `key`, once; null when there is none or it is too old. */
export function takePrefetched<T>(key: string): Promise<T> | null {
  const hit = store.get(key);
  if (!hit) return null;
  store.delete(key);
  if (Date.now() - hit.at > TTL_MS) return null;
  return hit.promise as Promise<T>;
}

/** For tests. */
export function clearPrefetched(): void {
  store.clear();
}
