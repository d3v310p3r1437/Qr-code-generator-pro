import React, { createContext, useContext } from 'react';

/** Which field errors are visible (after blur or a failed save). */
export interface FieldCtx {
  err: (id: string) => string | undefined;
  touch: (id: string) => void;
}

export const FieldContext = createContext<FieldCtx>({ err: () => undefined, touch: () => {} });

export function useFieldCtx() {
  return useContext(FieldContext);
}

export function describedBy(...ids: unknown[]): string | undefined {
  const out = ids.filter((v): v is string => typeof v === 'string' && v.length > 0).join(' ');
  return out || undefined;
}

export function ErrorText({ id, error }: { id: string; error?: string }) {
  if (!error) return null;
  return (
    <p id={`${id}-e`} className="err">
      {error}
    </p>
  );
}

type InputProps = Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'id'>;

export function TextField({
  id,
  label,
  value,
  onChange,
  hint,
  className,
  ...rest
}: InputProps & { id: string; label: React.ReactNode; value: string; onChange: (v: string) => void; hint?: React.ReactNode }) {
  const { err, touch } = useFieldCtx();
  const error = err(id);
  return (
    <div className={className}>
      <label className="lbl" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="in"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => touch(id)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(hint && `${id}-h`, error && `${id}-e`)}
        {...rest}
      />
      {hint && (
        <p id={`${id}-h`} className="hint">
          {hint}
        </p>
      )}
      <ErrorText id={id} error={error} />
    </div>
  );
}

export function TextArea({
  id,
  label,
  value,
  onChange,
  hint,
  className,
  ...rest
}: Omit<React.TextareaHTMLAttributes<HTMLTextAreaElement>, 'onChange' | 'value' | 'id'> & {
  id: string;
  label: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  hint?: React.ReactNode;
}) {
  const { err, touch } = useFieldCtx();
  const error = err(id);
  return (
    <div className={className}>
      <label className="lbl" htmlFor={id}>
        {label}
      </label>
      <textarea
        id={id}
        className="in"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => touch(id)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(hint && `${id}-h`, error && `${id}-e`)}
        style={{ resize: 'vertical' }}
        {...rest}
      />
      {hint && (
        <p id={`${id}-h`} className="hint">
          {hint}
        </p>
      )}
      <ErrorText id={id} error={error} />
    </div>
  );
}

export function Checkbox({ checked, onChange, children, id, describedby }: { checked: boolean; onChange: (v: boolean) => void; children: React.ReactNode; id?: string; describedby?: string }) {
  return (
    <label className="cq-check">
      <input id={id} type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} aria-describedby={describedby} />
      <span>{children}</span>
    </label>
  );
}

/** A radio group drawn as option tiles, inside a fieldset with a legend. */
export function TileGroup<T extends string>({
  legend,
  name,
  value,
  options,
  onChange,
  columns = 3,
  legendClass = 'cq-legend',
}: {
  legend: React.ReactNode;
  name: string;
  value: T;
  options: { id: T; label: React.ReactNode; desc?: React.ReactNode }[];
  onChange: (v: T) => void;
  columns?: number;
  legendClass?: string;
}) {
  return (
    <fieldset className="cq-fieldset">
      <legend className={legendClass}>{legend}</legend>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`, gap: 8 }}>
        {options.map((o) => (
          <label className="opt" key={o.id}>
            <input type="radio" name={name} value={o.id} checked={value === o.id} onChange={() => onChange(o.id)} />
            <span className="opt-b" style={o.desc ? { flexDirection: 'column', gap: 0, padding: '8px 10px' } : { justifyContent: 'center', alignItems: 'center', padding: 8, fontSize: 14, fontWeight: 600 }}>
              {o.desc ? (
                <>
                  <span style={{ fontWeight: 600 }}>{o.label}</span>
                  <span style={{ fontSize: 12, color: 'var(--color-muted)', lineHeight: 1.35 }}>{o.desc}</span>
                </>
              ) : (
                o.label
              )}
            </span>
          </label>
        ))}
      </div>
    </fieldset>
  );
}

export function Section({ id, step, title, children, gap = 20 }: { id: string; step: number; title: React.ReactNode; children: React.ReactNode; gap?: number }) {
  return (
    <section className="card cq-section" aria-labelledby={id} style={{ gap }}>
      <div className="cq-step-head">
        <span aria-hidden="true" className="cq-step">
          {step}
        </span>
        <h2 id={id} className="cq-h2">
          {title}
        </h2>
      </div>
      {children}
    </section>
  );
}

/** Password input with a show/hide toggle button. */
export function SecretField({
  id,
  label,
  value,
  onChange,
  hint,
  autoComplete = 'off',
}: {
  id: string;
  label: React.ReactNode;
  value: string;
  onChange: (v: string) => void;
  hint?: React.ReactNode;
  autoComplete?: string;
}) {
  const [show, setShow] = React.useState(false);
  const { err, touch } = useFieldCtx();
  const error = err(id);
  return (
    <div>
      <label className="lbl" htmlFor={id}>
        {label}
      </label>
      <div style={{ display: 'flex', gap: 8 }}>
        <input
          id={id}
          className="in"
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          onBlur={() => touch(id)}
          autoComplete={autoComplete}
          aria-invalid={error ? true : undefined}
          aria-describedby={describedBy(hint && `${id}-h`, error && `${id}-e`)}
        />
        <button type="button" className="btn btn-s" style={{ flex: 'none' }} aria-pressed={show} aria-controls={id} onClick={() => setShow((s) => !s)}>
          {show ? 'Нуух' : 'Харуулах'}
        </button>
      </div>
      {hint && (
        <p id={`${id}-h`} className="hint">
          {hint}
        </p>
      )}
      <ErrorText id={id} error={error} />
    </div>
  );
}
