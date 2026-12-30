import React, { useEffect, useId, useRef } from 'react';

import { t } from '../../shared/i18n';
const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface DialogProps {
  open: boolean;
  onClose: () => void;
  title: React.ReactNode;
  /** Short description read with the title by screen readers. */
  description?: React.ReactNode;
  children?: React.ReactNode;
  /** Buttons row; rendered at the bottom, right aligned. */
  footer?: React.ReactNode;
  /** Element to focus first. Defaults to the first focusable element. */
  initialFocusRef?: React.RefObject<HTMLElement | null>;
  /** While true, Esc and the backdrop do not close the dialog. */
  busy?: boolean;
  wide?: boolean;
}

/**
 * Accessible modal dialog on the native <dialog> element: showModal() makes the
 * rest of the page inert, Esc closes it, focus is kept inside with Tab/Shift+Tab
 * and returned to the element that opened it.
 */
export function Dialog({ open, onClose, title, description, children, footer, initialFocusRef, busy, wide }: DialogProps) {
  const ref = useRef<HTMLDialogElement>(null);
  const restoreRef = useRef<HTMLElement | null>(null);
  const titleId = useId();
  const descId = useId();

  useEffect(() => {
    const dlg = ref.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      restoreRef.current = document.activeElement as HTMLElement | null;
      dlg.showModal();
      const target = initialFocusRef?.current ?? dlg.querySelector<HTMLElement>(FOCUSABLE);
      target?.focus();
    } else if (!open && dlg.open) {
      dlg.close();
      restoreRef.current?.focus?.();
    }
  }, [open, initialFocusRef]);

  useEffect(() => () => {
    if (ref.current?.open) restoreRef.current?.focus?.();
  }, []);

  function onKeyDown(e: React.KeyboardEvent<HTMLDialogElement>) {
    if (e.key !== 'Tab') return;
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>(FOCUSABLE) ?? []).filter(
      (el) => el.offsetParent !== null || el === document.activeElement,
    );
    if (items.length === 0) {
      e.preventDefault();
      return;
    }
    const first = items[0];
    const last = items[items.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  return (
    <dialog
      ref={ref}
      className={`dlg${wide ? ' dlg-wide' : ''}`}
      aria-labelledby={titleId}
      aria-describedby={description ? descId : undefined}
      aria-modal="true"
      onKeyDown={onKeyDown}
      onCancel={(e) => {
        e.preventDefault();
        if (!busy) onClose();
      }}
      onClick={(e) => {
        // A click on the backdrop lands on the <dialog> element itself.
        if (e.target === ref.current && !busy) onClose();
      }}
    >
      {open && (
        <div className="flex flex-col gap-3 p-6 max-h-[85vh] overflow-y-auto">
          <h2 id={titleId} className="text-xl font-bold leading-tight m-0">{title}</h2>
          {description && <div id={descId} className="text-ink-2">{description}</div>}
          {children}
          {footer && <div className="flex flex-wrap justify-end gap-2 mt-2">{footer}</div>}
        </div>
      )}
    </dialog>
  );
}

export interface ConfirmDialogProps {
  open: boolean;
  title: React.ReactNode;
  description: React.ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  danger?: boolean;
  /** Return a promise; the dialog shows a busy state and any error inline. */
  onConfirm: () => Promise<void> | void;
  onClose: () => void;
  error?: string | null;
}

/** Yes/no dialog. Focus starts on Cancel so Enter never destroys anything by accident. */
export function ConfirmDialog({ open, title, description, confirmLabel, cancelLabel = t('Болих'), danger, onConfirm, onClose, error }: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const [busy, setBusy] = React.useState(false);

  useEffect(() => {
    if (!open) setBusy(false);
  }, [open]);

  async function confirm() {
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
    }
  }

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={title}
      description={description}
      initialFocusRef={cancelRef}
      busy={busy}
      footer={
        <>
          <button ref={cancelRef} type="button" className="btn btn-s" onClick={onClose} disabled={busy}>
            {cancelLabel}
          </button>
          <button type="button" className={`btn ${danger ? 'btn-d' : 'btn-p'}`} onClick={confirm} disabled={busy} aria-busy={busy}>
            {busy ? t('Түр хүлээнэ үү…') : confirmLabel}
          </button>
        </>
      }
    >
      {error && (
        <p role="alert" className="err m-0">
          {error}
        </p>
      )}
    </Dialog>
  );
}
