import React from 'react';
import { ROUTING_DEVICES, type RoutingDevice } from '../../shared/qr/payloads';
import { ROUTING_MAX_RULES } from './constants';
import { Checkbox, ErrorText, TextField, describedBy, useFieldCtx } from './Field';
import { DEVICE_LABELS, LANG_HINTS, emptyRule, type RuleState } from './routingState';

/** The rule list of smart routing. Rules are checked from the top, and the first match wins. */
export function RoutingRules({
  rules,
  setRules,
  announce,
}: {
  rules: RuleState[];
  setRules: (fn: (rules: RuleState[]) => RuleState[]) => void;
  announce: (text: string) => void;
}) {
  const add = () => {
    const id = crypto.randomUUID().slice(0, 8);
    setRules((rs) => [...rs, emptyRule(id)]);
    announce('Шинэ дүрэм нэмэгдлээ.');
    requestAnimationFrame(() => document.getElementById(`r-${id}-c`)?.focus());
  };
  const update = (id: string, patch: Partial<RuleState>) => setRules((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const remove = (i: number) => {
    setRules((rs) => rs.filter((_, j) => j !== i));
    announce(`${i + 1}-р дүрэм устлаа.`);
    requestAnimationFrame(() => document.getElementById('r-add')?.focus());
  };
  const moveUp = (i: number) => {
    if (i === 0) return;
    const id = rules[i].id;
    setRules((rs) => {
      const next = [...rs];
      [next[i - 1], next[i]] = [next[i], next[i - 1]];
      return next;
    });
    announce(`${i + 1}-р дүрэм ${i}-р байрт шилжлээ.`);
    requestAnimationFrame(() => document.getElementById(`r-${id}-up`)?.focus());
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
      <ol style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
        {rules.map((r, i) => (
          <li key={r.id} className="cq-rule-card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
              <h4 style={{ margin: 0, fontSize: 15, fontWeight: 700, flex: 1 }}>{i + 1}-р дүрэм</h4>
              {i > 0 && (
                <button type="button" id={`r-${r.id}-up`} className="btn btn-s" onClick={() => moveUp(i)} aria-label={`${i + 1}-р дүрмийг дээш зөөх`}>
                  Дээш
                </button>
              )}
              <button type="button" className="btn btn-s cq-icon-btn" onClick={() => remove(i)} aria-label={`${i + 1}-р дүрмийг устгах`}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
                  <path d="M18 6 6 18M6 6l12 12" />
                </svg>
              </button>
            </div>
            <TextField
              id={`r-${r.id}-c`}
              label="Очих хаяг"
              type="url"
              inputMode="url"
              placeholder="example.mn/en"
              value={r.url}
              onChange={(url) => update(r.id, { url })}
            />
            <p className="hint" style={{ margin: 0 }}>
              Доорх нөхцлүүдээс хэрэгтэйгээ бөглөнө үү. Бөглөсөн бүх нөхцөл таарвал энэ хаяг руу очно.
            </p>
            <div className="cq-grid-220">
              <TextField id={`r-${r.id}-a`} label="Эхлэх цаг" type="time" value={r.startTime} onChange={(startTime) => update(r.id, { startTime })} />
              <TextField id={`r-${r.id}-b`} label="Дуусах цаг" type="time" value={r.endTime} onChange={(endTime) => update(r.id, { endTime })} />
            </div>
            <DeviceChoice rule={r} onChange={(devices) => update(r.id, { devices })} />
            <div className="cq-grid-220">
              <TextField
                id={`r-${r.id}-l`}
                label="Утасны хэл"
                placeholder="en, zh"
                autoCapitalize="none"
                spellCheck={false}
                value={r.langs}
                onChange={(langs) => update(r.id, { langs })}
                hint={`Хэлний код, таслалаар: ${LANG_HINTS.map((l) => `${l.code} ${l.label.toLowerCase()}`).join(', ')}.`}
              />
              <TextField
                id={`r-${r.id}-n`}
                label="Улс"
                placeholder="KR, CN"
                autoCapitalize="characters"
                spellCheck={false}
                value={r.countries}
                onChange={(countries) => update(r.id, { countries })}
                hint="Улсын 2 үсэгт код: MN Монгол, KR Солонгос, CN Хятад, JP Япон, US Америк."
              />
              <TextField
                id={`r-${r.id}-m`}
                label="Эхний хэдэн уншилт"
                type="number"
                min={1}
                step={1}
                inputMode="numeric"
                value={r.maxScans}
                onChange={(maxScans) => update(r.id, { maxScans })}
                hint="Жишээ нь 100 гэвэл эхний 100 уншилт энэ хаяг руу очно."
              />
              <TextField
                id={`r-${r.id}-p`}
                label="A/B туршилт, хувь"
                type="number"
                min={1}
                max={99}
                step={1}
                inputMode="numeric"
                value={r.percent}
                onChange={(percent) => update(r.id, { percent })}
                hint="Жишээ нь 50 гэвэл уншилтын тал нь энэ хаяг руу, үлдсэн нь дараагийн дүрэм эсвэл үндсэн хаяг руу очно."
              />
            </div>
          </li>
        ))}
      </ol>
      <button type="button" id="r-add" className="btn btn-s" onClick={add} disabled={rules.length >= ROUTING_MAX_RULES} style={{ alignSelf: 'flex-start' }}>
        Дүрэм нэмэх
      </button>
      <p className="hint" style={{ margin: 0 }}>
        Дүрмийг дээрээс нь доош шалгаж, эхэлж таарсан дүрмийн хаяг руу илгээнэ. Аль ч дүрэмд таарахгүй бол үндсэн хаяг руу очно. Цагийг Улаанбаатарын цагаар тооцно, 22:00-06:00 шиг шөнө дамнасан хүрээ болно. Хэлийг утасны эхний хэлээр, улсыг уншуулсан газрын IP хаягаар тодорхойлно. {ROUTING_MAX_RULES} хүртэл дүрэм.
      </p>
    </div>
  );
}

function DeviceChoice({ rule, onChange }: { rule: RuleState; onChange: (devices: RoutingDevice[]) => void }) {
  const { err } = useFieldCtx();
  const id = `r-${rule.id}-d`;
  const error = err(id);
  return (
    <fieldset style={{ border: 0, margin: 0, padding: 0, minWidth: 0 }}>
      <legend className="cq-legend">Төхөөрөмж</legend>
      <div style={{ display: 'flex', flexWrap: 'wrap', columnGap: 18 }}>
        {ROUTING_DEVICES.map((d, i) => (
          <Checkbox
            key={d}
            id={i === 0 ? id : `${id}-${d}`}
            checked={rule.devices.includes(d)}
            onChange={(on) => onChange(on ? [...rule.devices, d] : rule.devices.filter((x) => x !== d))}
            describedby={describedBy(error && `${id}-e`)}
          >
            {DEVICE_LABELS[d]}
          </Checkbox>
        ))}
      </div>
      <ErrorText id={id} error={error} />
    </fieldset>
  );
}
