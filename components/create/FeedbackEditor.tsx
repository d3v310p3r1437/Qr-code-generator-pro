import React from 'react';
import { DEFAULT_THANKS, FEEDBACK_LIMITS } from '../../shared/qr/feedback';
import { Checkbox, TextArea, TextField } from './Field';
import type { FeedbackState } from './feedbackState';

export function FeedbackEditor({ value, onChange }: { value: FeedbackState; onChange: (fn: (f: FeedbackState) => FeedbackState) => void }) {
  const set = (patch: Partial<FeedbackState>) => onChange((f) => ({ ...f, ...patch }));
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16 }}>
      <TextField
        id="fb-name"
        label="Газар эсвэл арга хэмжээний нэр"
        placeholder="Жишээ нь: Хангай кофе"
        maxLength={FEEDBACK_LIMITS.name}
        value={value.name}
        onChange={(name) => set({ name })}
      />
      <TextField
        id="fb-question"
        label="Асуулт"
        maxLength={FEEDBACK_LIMITS.question}
        value={value.question}
        onChange={(question) => set({ question })}
        hint="Одны дээр харагдана. Хоосон бол «Манай үйлчилгээг хэрхэн үнэлэх вэ?» гэж гарна."
      />
      <TextArea
        id="fb-intro"
        label="Нэмэлт тайлбар (заавал биш)"
        rows={2}
        maxLength={FEEDBACK_LIMITS.intro}
        value={value.intro}
        onChange={(intro) => set({ intro })}
      />
      <fieldset style={{ border: 0, margin: 0, padding: 0 }}>
        <legend className="cq-legend">Одоос гадна асуух зүйл</legend>
        <Checkbox checked={value.ask_comment} onChange={(ask_comment) => set({ ask_comment })}>
          Сэтгэгдэл бичих талбар
        </Checkbox>
        <Checkbox checked={value.ask_contact} onChange={(ask_contact) => set({ ask_contact })}>
          Холбоо барих утас эсвэл имэйл (заавал биш)
        </Checkbox>
      </fieldset>
      <TextField
        id="fb-thanks"
        label="Илгээсний дараах талархлын үг"
        placeholder={DEFAULT_THANKS}
        maxLength={FEEDBACK_LIMITS.thanks}
        value={value.thanks}
        onChange={(thanks) => set({ thanks })}
      />
      <p className="hint" style={{ margin: 0 }}>
        Ирсэн үнэлгээ, сэтгэгдлийг кодын дэлгэрэнгүй хуудаснаас харж, CSV файлаар татна.
      </p>
    </div>
  );
}
