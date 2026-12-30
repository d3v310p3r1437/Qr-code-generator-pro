import React from 'react';
import { DEFAULT_THANKS, FEEDBACK_LIMITS } from '../../shared/qr/feedback';
import { Checkbox, TextArea, TextField } from './Field';
import type { FeedbackState } from './feedbackState';

import { t } from '../../shared/i18n';
export function FeedbackEditor({ value, onChange }: { value: FeedbackState; onChange: (fn: (f: FeedbackState) => FeedbackState) => void }) {
  const set = (patch: Partial<FeedbackState>) => onChange((f) => ({ ...f, ...patch }));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <TextField
        id="fb-name"
        label={t('Газар эсвэл арга хэмжээний нэр')}
        placeholder={t('Жишээ нь: Хангай кофе')}
        maxLength={FEEDBACK_LIMITS.name}
        value={value.name}
        onChange={(name) => set({ name })}
      />
      <TextField
        id="fb-question"
        label={t('Асуулт')}
        maxLength={FEEDBACK_LIMITS.question}
        value={value.question}
        onChange={(question) => set({ question })}
        hint={t('Одны дээр харагдана. Хоосон бол «Манай үйлчилгээг хэрхэн үнэлэх вэ?» гэж гарна.')}
      />
      <TextArea
        id="fb-intro"
        label={t('Нэмэлт тайлбар (заавал биш)')}
        rows={2}
        maxLength={FEEDBACK_LIMITS.intro}
        value={value.intro}
        onChange={(intro) => set({ intro })}
      />
      <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className="cq-legend">{t('Одоос гадна асуух зүйл')}</legend>
        <Checkbox checked={value.ask_comment} onChange={(ask_comment) => set({ ask_comment })}>
          {t('Сэтгэгдэл бичих талбар')}
        </Checkbox>
        <Checkbox checked={value.ask_contact} onChange={(ask_contact) => set({ ask_contact })}>
          {t('Холбоо барих утас эсвэл имэйл (заавал биш)')}
        </Checkbox>
      </fieldset>
      <TextField
        id="fb-thanks"
        label={t('Илгээсний дараах талархлын үг')}
        placeholder={t(DEFAULT_THANKS)}
        maxLength={FEEDBACK_LIMITS.thanks}
        value={value.thanks}
        onChange={(thanks) => set({ thanks })}
      />
      <p className="hint" style={{ margin: 0 }}>
        {t('Ирсэн үнэлгээ, сэтгэгдлийг кодын дэлгэрэнгүй хуудаснаас харж, CSV файлаар татна.')}
      </p>
    </div>
  );
}
