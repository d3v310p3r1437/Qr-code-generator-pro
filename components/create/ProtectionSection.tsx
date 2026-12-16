import React, { useState } from 'react';
import type { QrType } from '../../shared/qr/payloads';
import { ROUTING_MAX_RULES } from './constants';
import { Checkbox, ErrorText, Section, SecretField, TextField, TileGroup, useFieldCtx, describedBy } from './Field';
import { todayLocal, type PasswordMode, type ProtectionState, type RuleState } from './helpers';

export function ProtectionSection({
  type,
  dynamic,
  mode,
  hadPassword,
  scanCount,
  p,
  setP,
}: {
  type: QrType;
  dynamic: boolean;
  mode: 'create' | 'edit';
  hadPassword: boolean;
  scanCount: number | null;
  p: ProtectionState;
  setP: (fn: (p: ProtectionState) => ProtectionState) => void;
}) {
  const set = (patch: Partial<ProtectionState>) => setP((s) => ({ ...s, ...patch }));
  const [announce, setAnnounce] = useState('');

  if (!dynamic) {
    return (
      <Section id="s4" step={4} title="Хамгаалалт ба хугацаа" gap={18}>
        <div className="cq-panel" style={{ gap: 4 }}>
          <p style={{ fontWeight: 600 }}>Энэ төрөлд хамгаалалт, хугацаа тавих боломжгүй</p>
          <p style={{ fontSize: 14, color: 'var(--color-ink-2)' }}>
            Мэдээлэл кодод шууд бичигддэг тул уншилтыг сервер дамжихгүй. Нууц үг, хугацаа, уншилтын хязгаар хэрэгтэй бол «Засварлах боломжтой» төрөл сонгоно уу.
          </p>
        </div>
      </Section>
    );
  }

  const addRule = () => {
    const id = crypto.randomUUID().slice(0, 8);
    setP((s) => ({ ...s, rules: [...s.rules, { id, startTime: '', endTime: '', url: '' }] }));
    setAnnounce('Шинэ дүрэм нэмэгдлээ.');
    requestAnimationFrame(() => document.getElementById(`r-${id}-a`)?.focus());
  };
  const updateRule = (id: string, patch: Partial<RuleState>) => setP((s) => ({ ...s, rules: s.rules.map((r) => (r.id === id ? { ...r, ...patch } : r)) }));
  const removeRule = (i: number) => {
    setP((s) => ({ ...s, rules: s.rules.filter((_, j) => j !== i) }));
    setAnnounce(`${i + 1}-р дүрэм устлаа.`);
    requestAnimationFrame(() => document.getElementById('r-add')?.focus());
  };

  return (
    <Section id="s4" step={4} title="Хамгаалалт ба хугацаа" gap={18}>
      <div className="cq-grid-220">
        <TextField
          id="f-exp"
          label="Дуусах огноо"
          type="date"
          min={mode === 'create' ? todayLocal() : undefined}
          value={p.expiresDate}
          onChange={(expiresDate) => set({ expiresDate })}
          hint="Хоосон бол хугацаагүй. Сонгосон өдрийн 23:59 хүртэл (таны цагаар) ажиллана. Дууссаны дараа уншуулахад мэдэгдэл харагдана."
        />
        <TextField
          id="f-lim"
          label="Уншилтын хязгаар"
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          value={p.scanLimit}
          onChange={(scanLimit) => set({ scanLimit })}
          hint={scanCount !== null ? `Хоосон бол хязгааргүй. Одоогоор ${scanCount} удаа уншуулсан.` : 'Хоосон бол хязгааргүй.'}
        />
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {mode === 'edit' && hadPassword ? (
          <>
            <TileGroup<PasswordMode>
              legend="Нууц үг"
              name="pwmode"
              value={p.pwMode}
              onChange={(pwMode) => set({ pwMode, password: '' })}
              options={[
                { id: 'keep', label: 'Хэвээр үлдээх' },
                { id: 'change', label: 'Шинэ нууц үг' },
                { id: 'remove', label: 'Нууц үгийг арилгах' },
              ]}
            />
            {p.pwMode === 'change' && (
              <div style={{ maxWidth: 420 }}>
                <SecretField id="f-pw" label="Шинэ нууц үг" autoComplete="new-password" value={p.password} onChange={(password) => set({ password })} hint="4-128 тэмдэгт. Уншуулсан хүн энэ нууц үгийг оруулж байж нээнэ." />
              </div>
            )}
            {p.pwMode === 'remove' && <p className="hint" style={{ margin: 0 }}>Хадгалсны дараа хэн ч нууц үггүйгээр нээнэ.</p>}
          </>
        ) : (
          <>
            <Checkbox checked={p.usePw} onChange={(usePw) => set({ usePw, password: usePw ? p.password : '' })}>
              <strong>Нууц үгээр хамгаалах</strong>
            </Checkbox>
            {p.usePw && (
              <div style={{ maxWidth: 420 }}>
                <SecretField id="f-pw" label="Нууц үг" autoComplete="new-password" value={p.password} onChange={(password) => set({ password })} hint="4-128 тэмдэгт. Уншуулсан хүн энэ нууц үгийг оруулж байж нээнэ. Хүмүүст тусад нь хэлнэ үү." />
              </div>
            )}
          </>
        )}
      </div>

      {type === 'url' && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Checkbox
            checked={p.routing}
            onChange={(routing) => {
              setP((s) => ({ ...s, routing, rules: routing && !s.rules.length ? [{ id: crypto.randomUUID().slice(0, 8), startTime: '', endTime: '', url: '' }] : s.rules }));
            }}
          >
            <strong>Цагаас хамаарч өөр хаяг руу илгээх</strong>
          </Checkbox>
          {p.routing && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
                {p.rules.map((r, i) => (
                  <li key={r.id} className="cq-rule">
                    <RuleInput id={`r-${r.id}-a`} label={`${i + 1}. Эхлэх цаг`} type="time" value={r.startTime} onChange={(startTime) => updateRule(r.id, { startTime })} />
                    <RuleInput id={`r-${r.id}-b`} label="Дуусах цаг" type="time" value={r.endTime} onChange={(endTime) => updateRule(r.id, { endTime })} />
                    <RuleInput id={`r-${r.id}-c`} label="Энэ хугацаанд очих хаяг" type="url" placeholder="example.mn/ugluu" value={r.url} onChange={(url) => updateRule(r.id, { url })} />
                    <button type="button" className="btn btn-s cq-icon-btn" style={{ alignSelf: 'end' }} onClick={() => removeRule(i)} aria-label={`${i + 1}-р дүрмийг устгах`}>
                      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                        <path d="M18 6 6 18M6 6l12 12" />
                      </svg>
                    </button>
                  </li>
                ))}
              </ol>
              <button type="button" id="r-add" className="btn btn-s" onClick={addRule} disabled={p.rules.length >= ROUTING_MAX_RULES} style={{ alignSelf: 'flex-start' }}>
                Дүрэм нэмэх
              </button>
              <p className="hint" style={{ margin: 0 }}>
                Аль ч дүрэмд тохирохгүй үед үндсэн хаяг руу очно. Цагийг Улаанбаатарын цагаар тооцно. 22:00-06:00 шиг шөнө дамнасан хүрээ болно. {ROUTING_MAX_RULES} хүртэл дүрэм.
              </p>
            </div>
          )}
        </div>
      )}
      <p className="cq-sr" aria-live="polite">
        {announce}
      </p>
    </Section>
  );
}

function RuleInput({ id, label, value, onChange, type, placeholder }: { id: string; label: string; value: string; onChange: (v: string) => void; type: string; placeholder?: string }) {
  const { err, touch } = useFieldCtx();
  const error = err(id);
  return (
    <div style={{ minWidth: 0 }}>
      <label className="lbl" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="in"
        type={type}
        value={value}
        placeholder={placeholder}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => touch(id)}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy(error && `${id}-e`)}
      />
      <ErrorText id={id} error={error} />
    </div>
  );
}
