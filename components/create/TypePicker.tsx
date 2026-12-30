import React, { useRef, useState } from 'react';
import { Icon } from '../ui/icons';
import type { QrType } from '../../shared/qr/payloads';
import { GROUPS, TYPES, typeDef } from './constants';
import { Section } from './Field';
import { LockNote } from './PlanLock';
import { PLAN_NAMES, planAllowsType, planForType, type PlanCode } from '../../shared/billing/tiers';

import { t } from '../../shared/i18n';
export function TypePicker({
  value,
  onChange,
  allowed,
  locked,
  plan = null,
}: {
  value: QrType;
  onChange: (t: QrType) => void;
  /** null = every type */
  allowed: QrType[] | null;
  /** Edit mode: the type cannot change. */
  locked: boolean;
  /** Plan in force: its missing types are shown locked. null = no plan limits. */
  plan?: PlanCode | null;
}) {
  const cur = typeDef(value);
  const dyn = cur.dyn;
  const visible = TYPES.filter((t) => (locked ? t.id === value : !allowed || allowed.includes(t.id)));
  const planLocked = (t: QrType) => !locked && !planAllowsType(plan, t);
  const anyPlanLocked = visible.some((t) => planLocked(t.id));
  // After a pick by mouse or touch the long list folds into one line, so the
  // next step comes into view. Arrow keys change radios too, so a keyboard
  // pick never folds the list (it would jump away while the user browses).
  const [folded, setFolded] = useState(false);
  const pointerPick = useRef(false);
  const listRef = useRef<HTMLDivElement>(null);

  function pick(t: QrType) {
    onChange(t);
    if (!pointerPick.current) return;
    pointerPick.current = false;
    setFolded(true);
    requestAnimationFrame(() => {
      const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      document.getElementById('s2')?.scrollIntoView({ behavior: reduce ? 'auto' : 'smooth', block: 'start' });
    });
  }

  function unfold() {
    setFolded(false);
    requestAnimationFrame(() => listRef.current?.querySelector<HTMLInputElement>('input[name="qrtype"]:checked')?.focus());
  }

  if (!locked && folded && visible.length > 1) {
    return (
      <Section id="s1" step={1} title={t('Төрөл')}>
        <div className="cq-type-sum">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none' }}>
            <path d={cur.icon} />
          </svg>
          <span className="flex flex-col min-w-0 flex-1">
            <span className="font-semibold">{cur.label}</span>
            <span className="text-[13px] text-muted">
              {cur.desc}. {dyn ? t('Засварлах боломжтой QR.') : t('Шууд кодлогдох QR.')}
            </span>
          </span>
          <button type="button" className="btn btn-s" onClick={unfold}>
            <Icon name="edit" size={16} />
            {t('Төрөл солих')}
          </button>
        </div>
      </Section>
    );
  }

  return (
    <Section id="s1" step={1} title={locked ? t('Төрөл') : t('Төрөл сонгох')}>
      <div ref={listRef} className="contents" onKeyDown={() => { pointerPick.current = false; }}>
      {locked && <p className="hint" style={{ marginTop: -8 }}>{t('Хадгалсан QR-ын төрлийг солих боломжгүй.')}</p>}
      {!locked && visible.length === 0 && (
        <p role="alert" className="cq-alert cq-alert-danger">
          {t('Танд QR үүсгэх төрөл зөвшөөрөгдөөгүй байна. Админд хандана уу.')}
        </p>
      )}
      {anyPlanLocked && <LockNote text={t('Түгжээтэй төрлүүдийг ашиглахын тулд багцаа ахиулна уу.')} />}
      {GROUPS.map((label, gi) => {
        const items = visible.filter((t) => t.group === gi);
        if (!items.length) return null;
        return (
          <fieldset key={label} className="cq-fieldset">
            <legend className="cq-legend">{label}</legend>
            <div className="cq-type-grid">
              {items.map((def) => (
                <label className="opt" key={def.id} onPointerUp={() => { pointerPick.current = true; }} style={planLocked(def.id) ? { opacity: 0.6 } : undefined}>
                  <input
                    type="radio"
                    name="qrtype"
                    value={def.id}
                    checked={def.id === value}
                    onChange={() => pick(def.id)}
                    disabled={locked || planLocked(def.id)}
                    aria-describedby={`td-${def.id}`}
                  />
                  <span className="opt-b">
                    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="var(--color-primary)" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" style={{ flex: 'none', marginTop: 2 }}>
                      <path d={def.icon} />
                    </svg>
                    <span style={{ display: 'flex', flexDirection: 'column', gap: 2, minWidth: 0 }}>
                      <span style={{ fontWeight: 600 }}>{def.label}</span>
                      <span id={`td-${def.id}`} style={{ fontSize: 13, color: 'var(--color-muted)', lineHeight: 1.4 }}>
                        {def.desc}.{' '}
                        {planLocked(def.id) ? (
                          <span style={{ fontWeight: 600, color: 'var(--color-ink-2)', fontSize: 12 }}>
                            {t('{v} багцаас', { v: PLAN_NAMES[planForType(def.id)] })}
                          </span>
                        ) : (
                          <span style={{ fontWeight: 600, color: def.dyn ? 'var(--color-primary-hover)' : 'var(--color-ink-2)', fontSize: 12 }}>{def.dyn ? t('Засварлах боломжтой') : t('Шууд кодлогдоно')}</span>
                        )}
                      </span>
                    </span>
                  </span>
                </label>
              ))}
            </div>
          </fieldset>
        );
      })}
      </div>
      <div className="cq-kind-grid">
        <div className={dyn ? 'cq-kind cq-kind-on' : 'cq-kind'}>
          <p style={{ fontWeight: 700, color: 'var(--color-primary-hover)' }}>{t('Засварлах боломжтой QR')}</p>
          <p style={{ fontSize: 14, color: 'var(--color-ink-2)' }}>
            {t('Кодод богино холбоос бичигдэнэ. Хэвлэсний дараа ч очих хаягийг солих, уншилт тоолох, нууц үг, хугацаа, хязгаар тавих боломжтой. Уншуулахад интернэт хэрэгтэй.')}
          </p>
        </div>
        <div className={!dyn ? 'cq-kind cq-kind-static-on' : 'cq-kind'}>
          <p style={{ fontWeight: 700, color: 'var(--color-ink-2)' }}>{t('Шууд кодлогдох QR')}</p>
          <p style={{ fontSize: 14, color: 'var(--color-ink-2)' }}>
            {t('Мэдээлэл кодод шууд бичигдэнэ. Интернэтгүй ажиллана, гэхдээ хэвлэсний дараа өөрчлөх, уншилт тоолох, хамгаалалт тавих боломжгүй.')}
          </p>
        </div>
      </div>
    </Section>
  );
}
