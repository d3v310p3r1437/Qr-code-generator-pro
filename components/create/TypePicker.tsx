import React from 'react';
import type { QrType } from '../../shared/qr/payloads';
import { GROUPS, TYPES, typeDef } from './constants';
import { Section } from './Field';

export function TypePicker({
  value,
  onChange,
  allowed,
  locked,
}: {
  value: QrType;
  onChange: (t: QrType) => void;
  /** null = every type */
  allowed: QrType[] | null;
  /** Edit mode: the type cannot change. */
  locked: boolean;
}) {
  const cur = typeDef(value);
  const dyn = cur.dyn;
  const visible = TYPES.filter((t) => (locked ? t.id === value : !allowed || allowed.includes(t.id)));

  return (
    <Section id="s1" step={1} title={locked ? 'Төрөл' : 'Төрөл сонгох'}>
      {locked && <p className="hint" style={{ marginTop: -8 }}>Хадгалсан QR-ын төрлийг солих боломжгүй.</p>}
      {!locked && visible.length === 0 && (
        <p role="alert" className="cq-alert cq-alert-danger">
          Танд QR үүсгэх төрөл зөвшөөрөгдөөгүй байна. Админд хандана уу.
        </p>
      )}
      {GROUPS.map((label, gi) => {
        const items = visible.filter((t) => t.group === gi);
        if (!items.length) return null;
        return (
          <fieldset key={label} className="cq-fieldset">
            <legend className="cq-legend">{label}</legend>
            <div className="cq-type-grid">
              {items.map((t) => (
                <label className="opt" key={t.id}>
                  <input
                    type="radio"
                    name="qrtype"
                    value={t.id}
                    checked={t.id === value}
                    onChange={() => onChange(t.id)}
                    disabled={locked}
                    aria-describedby={`td-${t.id}`}
                  />
                  <span className="opt-b">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none', marginTop: 2 }}>
                      <path d={t.icon} />
                    </svg>
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                      <span style={{ fontWeight: 600 }}>{t.label}</span>
                      <span id={`td-${t.id}`} style={{ fontSize: 13, color: 'var(--color-muted)', lineHeight: 1.4 }}>
                        {t.desc}. <span style={{ fontWeight: 600, color: t.dyn ? 'var(--color-primary-hover)' : 'var(--color-ink-2)', fontSize: 12 }}>{t.dyn ? 'Засварлах боломжтой' : 'Шууд кодлогдоно'}</span>
                      </span>
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
      <div className="cq-kind-grid">
        <div className={dyn ? 'cq-kind cq-kind-on' : 'cq-kind'}>
          <p style={{ fontWeight: 700, color: 'var(--color-primary-hover)' }}>Засварлах боломжтой QR</p>
          <p style={{ fontSize: 14, color: 'var(--color-ink-2)' }}>
            Кодод богино холбоос бичигдэнэ. Хэвлэсний дараа ч очих хаягийг солих, уншилт тоолох, нууц үг, хугацаа, хязгаар тавих боломжтой. Уншуулахад интернэт хэрэгтэй.
          </p>
        </div>
        <div className={!dyn ? 'cq-kind cq-kind-static-on' : 'cq-kind'}>
          <p style={{ fontWeight: 700, color: 'var(--color-ink-2)' }}>Шууд кодлогдох QR</p>
          <p style={{ fontSize: 14, color: 'var(--color-ink-2)' }}>
            Мэдээлэл кодод шууд бичигдэнэ. Интернэтгүй ажиллана, гэхдээ хэвлэсний дараа өөрчлөх, уншилт тоолох, хамгаалалт тавих боломжгүй.
          </p>
        </div>
      </div>
    </Section>
  );
}
