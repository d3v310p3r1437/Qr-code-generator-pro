import React from 'react';
import { TEXT_MAX, type QrType } from '../../shared/qr/payloads';
import type { Me } from '../../lib/apiTypes';
import { TIME_ZONES, typeDef } from './constants';
import { describedBy, ErrorText, Section, SecretField, TextArea, TextField, useFieldCtx } from './Field';
import type { ContentState, VCardState } from './helpers';
import { BioEditor } from './BioEditor';
import { MenuEditor } from './MenuEditor';
import { FeedbackEditor } from './FeedbackEditor';
import { ImageSequenceEditor } from './ImageSequenceEditor';
import { FileField } from './FileField';
import { BulkForm, type BulkState } from './BulkForm';
import { OrganizeFields, UtmFields } from './OrganizeFields';
import { PlanGate } from './PlanLock';
import { asPlan } from '../../shared/billing/tiers';
import type { OrganizeState } from './organize';

import { t, translated } from '../../shared/i18n';
export type SetContent = (fn: (c: ContentState) => ContentState) => void;

export interface ContentFormProps {
  me: Me;
  qrId: string;
  ownerId: string;
  type: QrType;
  title: string;
  setTitle: (v: string) => void;
  content: ContentState;
  setContent: SetContent;
  bulk: BulkState;
  setBulk: React.Dispatch<React.SetStateAction<BulkState>>;
  onBusy: (key: string, busy: boolean) => void;
  titleRef: React.Ref<HTMLInputElement>;
  org: OrganizeState;
  setOrg: React.Dispatch<React.SetStateAction<OrganizeState>>;
  /** The scan limit typed in the protection step ('' when empty). */
  scanLimit?: string;
}

export function ContentForm(props: ContentFormProps) {
  const { type, content: c, setContent } = props;
  const isBulk = type === 'vcard_bulk' || type === 'phone_bulk';
  const plan = asPlan(props.me.plan);
  return (
    <Section id="s2" step={2} title={t('Агуулга оруулах: {label}{v}', { label: typeDef(type).label, v: isBulk ? ' (Excel)' : '' })} gap={18}>
      {!isBulk && <TitleField value={props.title} onChange={props.setTitle} inputRef={props.titleRef} />}
      {type === 'url' && (
        <TextField
          id="f-url"
          label={t('Очих вэб хаяг')}
          type="url"
          inputMode="url"
          autoComplete="url"
          placeholder="example.mn/burtgel"
          value={c.url}
          onChange={(url) => setContent((s) => ({ ...s, url }))}
          hint={t('https:// бичихгүй байж болно, автоматаар нэмнэ. Хадгалсны дараа ч хаягийг сольж болно.')}
        />
      )}
      {type === 'url' && (
        <PlanGate plan={plan} feature="utm">
          <UtmFields url={c.url} onChange={(url) => setContent((s) => ({ ...s, url }))} />
        </PlanGate>
      )}
      {type === 'text' && <TextForm value={c.text} onChange={(text) => setContent((s) => ({ ...s, text }))} />}
      {type === 'phone' && (
        <TextField
          id="f-phone"
          label={t('Утасны дугаар')}
          type="tel"
          inputMode="tel"
          autoComplete="tel"
          value={c.phone}
          onChange={(phone) => setContent((s) => ({ ...s, phone }))}
          hint={t('+976 кодтой бичвэл гадаад дугаараас ч залгана.')}
        />
      )}
      {type === 'wifi' && <WifiForm c={c} setContent={setContent} />}
      {type === 'vcard' && <VCardForm v={c.vcard} onChange={(vcard) => setContent((s) => ({ ...s, vcard }))} />}
      {type === 'event' && <EventForm c={c} setContent={setContent} />}
      {type === 'app' && <AppForm c={c} setContent={setContent} />}
      {(type === 'bio' || type === 'mini_web_contact') && (
        <BioEditor type={type} uid={props.ownerId} bio={c.bio} onChange={(fn) => setContent((s) => ({ ...s, bio: fn(s.bio) }))} onBusy={props.onBusy} />
      )}
      {type === 'menu' && (
        <MenuEditor uid={props.ownerId} menu={c.menu} onChange={(fn) => setContent((s) => ({ ...s, menu: fn(s.menu) }))} onBusy={props.onBusy} />
      )}
      {type === 'feedback' && <FeedbackEditor value={c.feedback} onChange={(fn) => setContent((s) => ({ ...s, feedback: fn(s.feedback) }))} />}
      {type === 'image_sequence' && (
        <ImageSequenceEditor
          uid={props.ownerId}
          qrId={props.qrId}
          value={c.seq}
          onChange={(fn) => setContent((s) => ({ ...s, seq: fn(s.seq) }))}
          onBusy={props.onBusy}
          scanLimit={props.scanLimit ?? ''}
        />
      )}
      {type === 'file' && (
        <FileField uid={props.ownerId} qrId={props.qrId} file={c.file} onChange={(file) => setContent((s) => ({ ...s, file }))} onBusy={props.onBusy} />
      )}
      {isBulk && <BulkForm type={type} bulk={props.bulk} setBulk={props.setBulk} me={props.me} />}
      <PlanGate plan={plan} feature="organize">
        <OrganizeFields org={props.org} setOrg={props.setOrg} />
      </PlanGate>
    </Section>
  );
}

function TitleField({ value, onChange, inputRef }: { value: string; onChange: (v: string) => void; inputRef: React.Ref<HTMLInputElement> }) {
  const { err, touch } = useFieldCtx();
  const error = err('f-title');
  return (
    <div>
      <label className="lbl" htmlFor="f-title">
        {t('QR-ын нэр')}
      </label>
      <input
        id="f-title"
        ref={inputRef}
        className="in"
        value={value}
        maxLength={120}
        onChange={(e) => onChange(e.target.value)}
        onBlur={() => touch('f-title')}
        aria-invalid={error ? true : undefined}
        aria-describedby={describedBy('f-title-h', error && 'f-title-e')}
      />
      <p id="f-title-h" className="hint">
        {t('Зөвхөн танд жагсаалтад харагдана.')}
      </p>
      <ErrorText id="f-title" error={error} />
    </div>
  );
}

function TextForm({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const count = [...value].length;
  return (
    <TextArea
      id="f-text"
      label={t('Текст')}
      rows={4}
      maxLength={TEXT_MAX}
      value={value}
      onChange={onChange}
      hint={
        <>
          <span aria-live="polite">
            {t('{count} / {TEXT_MAX} тэмдэгт.', { count, TEXT_MAX })}
          </span>{' '}{t('Текст урт байх тусам код нягт болж, жижиг хэвлэхэд уншигдахад хэцүү болно.')}
        </>
      }
    />
  );
}

function WifiForm({ c, setContent }: { c: ContentState; setContent: SetContent }) {
  const w = c.wifi;
  const set = (patch: Partial<ContentState['wifi']>) => setContent((s) => ({ ...s, wifi: { ...s.wifi, ...patch } }));
  return (
    <div className="cq-grid-220">
      <TextField id="f-ssid" label={t('Сүлжээний нэр')} value={w.ssid} onChange={(ssid) => set({ ssid })} autoComplete="off" />
      {w.encryption !== 'nopass' ? (
        <SecretField id="f-wpass" label={t('Нууц үг')} value={w.password} onChange={(password) => set({ password })} hint={w.encryption === 'WPA' ? t('8-63 тэмдэгт.') : undefined} />
      ) : (
        <div />
      )}
      <div>
        <label className="lbl" htmlFor="f-wenc">
          {t('Хамгаалалтын төрөл')}
        </label>
        <select id="f-wenc" className="in" value={w.encryption} onChange={(e) => set({ encryption: e.target.value as ContentState['wifi']['encryption'] })}>
          <option value="WPA">WPA / WPA2 / WPA3</option>
          <option value="WEP">{t('WEP (хуучин)')}</option>
          <option value="nopass">{t('Нууц үггүй')}</option>
        </select>
      </div>
      <label className="cq-check" style={{ alignSelf: 'end' }}>
        <input type="checkbox" checked={w.hidden} onChange={(e) => set({ hidden: e.target.checked })} />
        <span>{t('Нуугдмал сүлжээ')}</span>
      </label>
    </div>
  );
}

const VCARD_FIELDS: { key: keyof VCardState; label: string; type?: string; auto?: string; placeholder?: string; wide?: boolean; inputMode?: React.HTMLAttributes<HTMLInputElement>['inputMode'] }[] = translated([
  { key: 'lastName', label: 'Овог', auto: 'family-name' },
  { key: 'firstName', label: 'Нэр', auto: 'given-name' },
  { key: 'organization', label: 'Байгууллага', auto: 'organization', placeholder: 'Жишээ нь: Хангай Кофе ХХК' },
  { key: 'department', label: 'Хэлтэс' },
  { key: 'title', label: 'Албан тушаал', auto: 'organization-title' },
  { key: 'phone', label: 'Ажлын утас', type: 'tel', auto: 'tel', inputMode: 'tel' },
  { key: 'personalPhone', label: 'Гар утас', type: 'tel', auto: 'tel', inputMode: 'tel' },
  { key: 'email', label: 'Имэйл', type: 'email', auto: 'email', inputMode: 'email' },
  { key: 'website', label: 'Вэб хаяг', type: 'url', auto: 'url', inputMode: 'url' },
  { key: 'address', label: 'Хаяг', auto: 'street-address', wide: true },
  { key: 'note', label: 'Тэмдэглэл', wide: true },
]);

function VCardForm({ v, onChange }: { v: VCardState; onChange: (v: VCardState) => void }) {
  return (
    <>
      <p className="hint" style={{ margin: 0 }}>
        {t('Нэр эсвэл байгууллагын нэрийн аль нэг заавал хэрэгтэй. Бусад талбар заавал биш.')}
      </p>
      <div className="cq-grid-220">
        {VCARD_FIELDS.map((f) => (
          <TextField
            key={f.key}
            id={`v-${f.key}`}
            label={f.label}
            type={f.type}
            inputMode={f.inputMode}
            autoComplete={f.auto}
            placeholder={f.placeholder}
            value={v[f.key]}
            onChange={(val) => onChange({ ...v, [f.key]: val })}
            className={f.wide ? 'cq-span-all' : undefined}
          />
        ))}
      </div>
    </>
  );
}

function EventForm({ c, setContent }: { c: ContentState; setContent: SetContent }) {
  const e = c.event;
  const set = (patch: Partial<ContentState['event']>) => setContent((s) => ({ ...s, event: { ...s.event, ...patch } }));
  return (
    <div className="cq-grid-220">
      <TextField id="e-title" className="cq-span-all" label={t('Арга хэмжээний нэр')} placeholder={t('Жишээ нь: Жилийн эцсийн хурал')} value={e.title} onChange={(title) => set({ title })} />
      <TextField id="e-start" label={t('Эхлэх')} type="datetime-local" value={e.startDate} onChange={(startDate) => set({ startDate })} />
      <TextField id="e-end" label={t('Дуусах')} type="datetime-local" value={e.endDate} min={e.startDate || undefined} onChange={(endDate) => set({ endDate })} />
      <div className="cq-span-all">
        <label className="lbl" htmlFor="e-tz">
          {t('Цагийн бүс')}
        </label>
        <select id="e-tz" className="in" value={e.tz} onChange={(ev) => set({ tz: ev.target.value })} aria-describedby="e-tz-h">
          {TIME_ZONES.some((z) => z.id === e.tz) ? null : <option value={e.tz}>{e.tz}</option>}
          {TIME_ZONES.map((z) => (
            <option key={z.id} value={z.id}>
              {z.label}
            </option>
          ))}
        </select>
        <p id="e-tz-h" className="hint">
          {t('Эхлэх, дуусах цагийг энэ бүсийн цагаар уншина. Хуанлид хүн бүрийн өөрийн цагаар харагдана.')}
        </p>
      </div>
      <TextField id="e-location" className="cq-span-all" label={t('Байршил')} placeholder={t('Жишээ нь: Их танхим, 2 давхар')} value={e.location} onChange={(location) => set({ location })} />
      <TextArea id="e-description" className="cq-span-all" label={t('Тайлбар (заавал биш)')} rows={3} value={e.description} onChange={(description) => set({ description })} />
    </div>
  );
}

function AppForm({ c, setContent }: { c: ContentState; setContent: SetContent }) {
  const a = c.app;
  const set = (patch: Partial<ContentState['app']>) => setContent((s) => ({ ...s, app: { ...s.app, ...patch } }));
  return (
    <div className="cq-grid-220">
      <TextField id="a-ios" label={t('App Store холбоос')} type="url" inputMode="url" placeholder="apps.apple.com/..." value={a.iosUrl} onChange={(iosUrl) => set({ iosUrl })} />
      <TextField id="a-android" label={t('Google Play холбоос')} type="url" inputMode="url" placeholder="play.google.com/..." value={a.androidUrl} onChange={(androidUrl) => set({ androidUrl })} />
      <TextField
        id="a-fallback"
        className="cq-span-all"
        label={t('Бусад төхөөрөмжид нээх хаяг (заавал биш)')}
        type="url"
        inputMode="url"
        value={a.fallbackUrl}
        onChange={(fallbackUrl) => set({ fallbackUrl })}
        hint={t('Компьютерээс уншуулбал энэ хаяг нээгдэнэ. Хоосон бол сонгох хуудас харагдана.')}
      />
    </div>
  );
}
