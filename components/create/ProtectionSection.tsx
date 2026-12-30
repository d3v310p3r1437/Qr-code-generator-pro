import React, { useState } from 'react';
import type { QrType } from '../../shared/qr/payloads';
import { Checkbox, Section, SecretField, TextField, TileGroup } from './Field';
import { todayLocal, type PasswordMode, type ProtectionState } from './helpers';
import { RoutingRules } from './RoutingRules';
import { emptyRule } from './routingState';
import { PlanGate } from './PlanLock';
import type { PlanCode } from '../../shared/billing/tiers';

import { t } from '../../shared/i18n';
export function ProtectionSection({
  type,
  dynamic,
  mode,
  hadPassword,
  scanCount,
  p,
  setP,
  plan = null,
}: {
  type: QrType;
  dynamic: boolean;
  mode: 'create' | 'edit';
  hadPassword: boolean;
  scanCount: number | null;
  p: ProtectionState;
  setP: (fn: (p: ProtectionState) => ProtectionState) => void;
  /** Plan in force; null = no plan limits. */
  plan?: PlanCode | null;
}) {
  const set = (patch: Partial<ProtectionState>) => setP((s) => ({ ...s, ...patch }));
  const [announce, setAnnounce] = useState('');

  if (!dynamic) {
    return (
      <Section id="s4" step={4} title={t('Хамгаалалт ба хугацаа')} gap={18}>
        <div className="cq-panel" style={{ gap: 4 }}>
          <p style={{ fontWeight: 600 }}>{t('Энэ төрөлд хамгаалалт, хугацаа тавих боломжгүй')}</p>
          <p style={{ fontSize: 14, color: 'var(--color-ink-2)' }}>
            {t('Мэдээлэл кодод шууд бичигддэг тул уншилтыг сервер дамжихгүй. Нууц үг, хугацаа, уншилтын хязгаар хэрэгтэй бол «Засварлах боломжтой» төрөл сонгоно уу.')}
          </p>
        </div>
      </Section>
    );
  }

  return (
    <Section id="s4" step={4} title={t('Хамгаалалт ба хугацаа')} gap={18}>
      <PlanGate plan={plan} feature="scan_limits">
      <div className="cq-grid-220">
        <TextField
          id="f-exp"
          label={t('Дуусах огноо')}
          type="date"
          min={mode === 'create' ? todayLocal() : undefined}
          value={p.expiresDate}
          onChange={(expiresDate) => set({ expiresDate })}
          hint={t('Хоосон бол хугацаагүй. Сонгосон өдрийн 23:59 хүртэл (таны цагаар) ажиллана. Дууссаны дараа уншуулахад мэдэгдэл харагдана.')}
        />
        <TextField
          id="f-lim"
          label={t('Уншилтын хязгаар')}
          type="number"
          min={1}
          step={1}
          inputMode="numeric"
          value={p.scanLimit}
          onChange={(scanLimit) => set({ scanLimit })}
          hint={`${type === 'image_sequence' ? t('Хоосон бол: давхардахгүй горимд зургийн тоо, давхардах горимд хязгааргүй.') : t('Хоосон бол хязгааргүй.')}${scanCount !== null ? t(' Одоогоор {scanCount} удаа уншуулсан.', { scanCount }) : ''}`}
        />
      </div>
      </PlanGate>

      <PlanGate plan={plan} feature="once_per_device">
      <Checkbox checked={p.oncePerDevice} onChange={(oncePerDevice) => set({ oncePerDevice })}>
        <strong>{t('Нэг төхөөрөмж нэг удаа')}</strong>
        <span style={{ display: 'block', fontSize: 14, color: 'var(--color-ink-2)' }}>
          {t('Нэг утас эсвэл компьютераас дахин уншуулахад «Та энэ кодыг өмнө уншуулсан байна» гэж харуулна, уншилтын хязгаараас хасахгүй. Хөтөч дээр хадгалсан тэмдгээр таньдаг тул нууц цонх, өөр хөтөч ашиглах эсвэл cookie цэвэрлэвэл дахин нээж чадна.')}
        </span>
      </Checkbox>
      </PlanGate>

      <PlanGate plan={plan} feature="password">
      <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
        {mode === 'edit' && hadPassword ? (
          <>
            <TileGroup<PasswordMode>
              legend={t('Нууц үг')}
              name="pwmode"
              value={p.pwMode}
              onChange={(pwMode) => set({ pwMode, password: '' })}
              options={[
                { id: 'keep', label: t('Хэвээр үлдээх') },
                { id: 'change', label: t('Шинэ нууц үг') },
                { id: 'remove', label: t('Нууц үгийг арилгах') },
              ]}
            />
            {p.pwMode === 'change' && (
              <div style={{ maxWidth: 420 }}>
                <SecretField id="f-pw" label={t('Шинэ нууц үг')} autoComplete="new-password" value={p.password} onChange={(password) => set({ password })} hint={t('4-128 тэмдэгт. Уншуулсан хүн энэ нууц үгийг оруулж байж нээнэ.')} />
              </div>
            )}
            {p.pwMode === 'remove' && <p className="hint" style={{ margin: 0 }}>{t('Хадгалсны дараа хэн ч нууц үггүйгээр нээнэ.')}</p>}
          </>
        ) : (
          <>
            <Checkbox checked={p.usePw} onChange={(usePw) => set({ usePw, password: usePw ? p.password : '' })}>
              <strong>{t('Нууц үгээр хамгаалах')}</strong>
            </Checkbox>
            {p.usePw && (
              <div style={{ maxWidth: 420 }}>
                <SecretField id="f-pw" label={t('Нууц үг')} autoComplete="new-password" value={p.password} onChange={(password) => set({ password })} hint={t('4-128 тэмдэгт. Уншуулсан хүн энэ нууц үгийг оруулж байж нээнэ. Хүмүүст тусад нь хэлнэ үү.')} />
              </div>
            )}
          </>
        )}
      </div>
      </PlanGate>

      {type === 'url' && (
        <PlanGate plan={plan} feature="routing">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          <Checkbox
            checked={p.routing}
            onChange={(routing) => {
              setP((s) => ({ ...s, routing, rules: routing && !s.rules.length ? [emptyRule(crypto.randomUUID().slice(0, 8))] : s.rules }));
            }}
          >
            <strong>{t('Ухаалаг чиглүүлэлт')}</strong>
            <span style={{ display: 'block', fontSize: 14, color: 'var(--color-ink-2)' }}>
              {t('Цаг, төхөөрөмж, хэл, улс, уншилтын тоогоор эсвэл A/B туршилтаар өөр хаяг руу илгээнэ.')}
            </span>
          </Checkbox>
          {p.routing && <RoutingRules rules={p.rules} setRules={(fn) => setP((s) => ({ ...s, rules: fn(s.rules) }))} announce={setAnnounce} />}
        </div>
        </PlanGate>
      )}
      <p className="cq-sr" aria-live="polite">
        {announce}
      </p>
    </Section>
  );
}
