import { useEffect } from 'react';

/*
 * The loading screen in index.html (#boot) shows from the first paint. It stays
 * over the app while anything still waits to load, and fades out once the first
 * real page is on screen, so the person sees one loading mark, not the boot
 * mark followed by a second spinner.
 *
 * Every full-page loader (PageLoader, PublicLoading) holds the screen while it
 * is mounted. When the app has mounted and no loader holds it, the screen goes.
 */

type BootDoc = Pick<Document, 'getElementById'>;

const FADE_MS = 250;
/** Short pause so a loader that replaces another in the next commit keeps the screen up. */
const SETTLE_MS = 60;

let holds = 0;
let mounted = false;
let timer: ReturnType<typeof setTimeout> | undefined;

function bootDoc(): BootDoc | undefined {
  return typeof document === 'undefined' ? undefined : document;
}

/** Fade the loading screen out and then remove it. Safe to call more than once. */
export function hideBootSplash(doc: BootDoc | undefined = bootDoc()): void {
  const el = doc?.getElementById('boot');
  if (!el || el.dataset.state === 'out') return;
  el.dataset.state = 'out';
  el.setAttribute('aria-hidden', 'true');
  el.removeAttribute('role');
  setTimeout(() => el.remove(), FADE_MS);
}

function check(doc?: BootDoc) {
  if (!mounted) return;
  clearTimeout(timer);
  timer = setTimeout(() => {
    if (holds === 0) hideBootSplash(doc ?? bootDoc());
  }, SETTLE_MS);
}

/** Keep the loading screen up; call the returned function to let it go. */
export function holdBootSplash(doc?: BootDoc): () => void {
  holds += 1;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    holds -= 1;
    check(doc);
  };
}

/** The app's first render is committed: the screen may go once nothing holds it. */
export function bootAppMounted(doc?: BootDoc): void {
  mounted = true;
  check(doc);
}

/** Holds the loading screen while the calling component is mounted. */
export function useBootHold(): void {
  useEffect(() => holdBootSplash(), []);
}

/** For tests only. */
export function resetBootSplash(): void {
  holds = 0;
  mounted = false;
  clearTimeout(timer);
  timer = undefined;
}
