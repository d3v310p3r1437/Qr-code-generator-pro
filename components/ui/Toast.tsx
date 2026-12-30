import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';

import { t } from '../../shared/i18n';
type Kind = 'info' | 'success' | 'error';
interface ToastItem { id: number; kind: Kind; text: string }

interface ToastApi {
  show: (text: string, kind?: Kind) => void;
  success: (text: string) => void;
  error: (text: string) => void;
}

const ToastContext = createContext<ToastApi | null>(null);

/**
 * Toasts in two live regions that always exist in the DOM: role="status"
 * (polite) for confirmations and role="alert" (assertive) for errors.
 */
export function ToastProvider({ children }: { children: React.ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([]);
  const nextId = useRef(1);
  const timers = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setItems((list) => list.filter((t) => t.id !== id));
    const t = timers.current.get(id);
    if (t) clearTimeout(t);
    timers.current.delete(id);
  }, []);

  const show = useCallback((text: string, kind: Kind = 'info') => {
    const id = nextId.current++;
    setItems((list) => [...list.slice(-2), { id, kind, text }]);
    timers.current.set(id, setTimeout(() => dismiss(id), kind === 'error' ? 7000 : 4000));
  }, [dismiss]);

  useEffect(() => () => timers.current.forEach(clearTimeout), []);

  const api = useMemo<ToastApi>(() => ({
    show,
    success: (t) => show(t, 'success'),
    error: (t) => show(t, 'error'),
  }), [show]);

  const polite = items.filter((t) => t.kind !== 'error');
  const assertive = items.filter((t) => t.kind === 'error');

  return (
    <ToastContext.Provider value={api}>
      {children}
      <div className="fixed left-1/2 bottom-6 -translate-x-1/2 z-[70] flex flex-col items-center gap-2 pointer-events-none">
        <div role="status" aria-live="polite" className="flex flex-col items-center gap-2">
          {polite.map((t) => <ToastView key={t.id} item={t} onDismiss={dismiss} />)}
        </div>
        <div role="alert" aria-live="assertive" className="flex flex-col items-center gap-2">
          {assertive.map((t) => <ToastView key={t.id} item={t} onDismiss={dismiss} />)}
        </div>
      </div>
    </ToastContext.Provider>
  );
}

function ToastView({ item, onDismiss }: { item: ToastItem; onDismiss: (id: number) => void }) {
  return (
    <div className={`toast flex items-center gap-3${item.kind === 'error' ? ' toast-error' : ''}`}>
      <span>{item.text}</span>
      <button
        type="button"
        onClick={() => onDismiss(item.id)}
        className="ml-1 inline-grid place-items-center w-11 h-11 -my-2 -mr-3 rounded-md bg-transparent border-0 text-inherit cursor-pointer hover:bg-current/15"
        aria-label={t('Мэдэгдлийг хаах')}
      >
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M18 6 6 18M6 6l12 12" /></svg>
      </button>
    </div>
  );
}

export function useToast(): ToastApi {
  const ctx = useContext(ToastContext);
  if (!ctx) throw new Error('useToast must be used inside <ToastProvider>');
  return ctx;
}
