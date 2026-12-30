/**
 * Tracks a password-reset link. Supabase signs the person in from the link and
 * announces it with a PASSWORD_RECOVERY event; only after that event may the
 * reset page set a new password without the old one.
 *
 * - 'link': the address carries a recovery link that Supabase is still reading.
 * - 'confirmed': Supabase accepted the link. Kept in sessionStorage, so a reload
 *   of the reset page in the same tab keeps the form.
 *
 * Imported by services/supabaseClient.ts before the client is created, so the
 * address is read before Supabase removes the token from it.
 */
export type RecoveryState = 'none' | 'link' | 'confirmed';

const KEY = 'qr-password-recovery';
let state: RecoveryState = 'none';
const listeners = new Set<() => void>();

/** True when the address is a Supabase recovery link with a token in it. */
export function recoveryFromUrl(hash: string): boolean {
  const p = new URLSearchParams(hash.replace(/^#/, ''));
  return p.get('type') === 'recovery' && Boolean(p.get('access_token'));
}

function save(next: RecoveryState): void {
  try {
    if (next === 'confirmed') window.sessionStorage.setItem(KEY, '1');
    else window.sessionStorage.removeItem(KEY);
  } catch {
    // Private mode or no window: the in-memory state still works for this page.
  }
}

function set(next: RecoveryState): void {
  if (state === next) return;
  state = next;
  save(next);
  listeners.forEach((l) => l());
}

if (typeof window !== 'undefined') {
  try {
    if (window.sessionStorage.getItem(KEY) === '1') state = 'confirmed';
  } catch {
    // ignore
  }
  if (recoveryFromUrl(window.location.hash)) state = 'link';
}

export const recovery = {
  get: (): RecoveryState => state,
  subscribe(listener: () => void): () => void {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  confirm: () => set('confirmed'),
  clear: () => set('none'),
};
