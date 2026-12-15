import React from 'react';

/** Visible spinner with a text label for screen readers. */
export function Spinner({ label = 'Ачаалж байна…', size = 32 }: { label?: string; size?: number }) {
  return (
    <span role="status" className="inline-flex items-center gap-3 text-ink-2">
      <svg width={size} height={size} viewBox="0 0 24 24" className="animate-spin text-primary" aria-hidden="true">
        <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.2" strokeWidth="3" />
        <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
      </svg>
      <span className="sr-only">{label}</span>
    </span>
  );
}

export function PageLoader({ label }: { label?: string }) {
  return (
    <div className="min-h-[50vh] flex items-center justify-center">
      <Spinner label={label} />
    </div>
  );
}
