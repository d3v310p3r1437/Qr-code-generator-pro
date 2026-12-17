import { ROUTING_DEVICES, ROUTING_LIMITS, normalizeHttpUrl, type RoutingDevice, type RoutingRule } from '../../shared/qr/payloads';

/** One routing rule as typed in the form. Empty fields are conditions not used. */
export interface RuleState {
  id: string;
  url: string;
  startTime: string;
  endTime: string;
  devices: RoutingDevice[];
  /** Comma-separated language codes, like "en, zh". */
  langs: string;
  /** Comma-separated country codes, like "KR, CN". */
  countries: string;
  maxScans: string;
  percent: string;
}

export const DEVICE_LABELS: Record<RoutingDevice, string> = {
  ios: 'iPhone, iPad',
  android: 'Android',
  other: 'Компьютер, бусад',
};

export const LANG_HINTS: { code: string; label: string }[] = [
  { code: 'mn', label: 'Монгол' },
  { code: 'en', label: 'Англи' },
  { code: 'zh', label: 'Хятад' },
  { code: 'ru', label: 'Орос' },
  { code: 'ko', label: 'Солонгос' },
  { code: 'ja', label: 'Япон' },
];

export function emptyRule(id: string): RuleState {
  return { id, url: '', startTime: '', endTime: '', devices: [], langs: '', countries: '', maxScans: '', percent: '' };
}

export function ruleStateFrom(r: RoutingRule, id: string): RuleState {
  return {
    id,
    url: r.url,
    startTime: r.startTime ?? '',
    endTime: r.endTime ?? '',
    devices: (r.devices ?? []).filter((d) => (ROUTING_DEVICES as readonly string[]).includes(d)),
    langs: (r.langs ?? []).join(', '),
    countries: (r.countries ?? []).join(', '),
    maxScans: r.maxScans ? String(r.maxScans) : '',
    percent: r.percent ? String(r.percent) : '',
  };
}

const HHMM = /^([01]\d|2[0-3]):([0-5]\d)$/;

function splitCodes(text: string): string[] {
  return [...new Set(text.split(/[\s,;]+/).map((s) => s.trim()).filter(Boolean))];
}

/** Field ids: a start, b end, c url, d devices, l languages, n countries, m first scans, p percent. */
export function buildRoutingRules(rules: RuleState[]): { rules: RoutingRule[]; errors: Record<string, string> } {
  const errors: Record<string, string> = {};
  const out: RoutingRule[] = [];
  rules.forEach((r, i) => {
    const n = i + 1;
    const key = (k: string) => `r-${r.id}-${k}`;
    const rule: RoutingRule = { url: '' };
    let ok = true;
    const fail = (k: string, msg: string) => {
      errors[key(k)] ??= msg;
      ok = false;
    };

    const url = normalizeHttpUrl(r.url);
    if (!url) fail('c', r.url.trim() ? `${n}-р дүрмийн хаяг буруу байна.` : `${n}-р дүрмийн очих хаягийг бичнэ үү.`);
    else rule.url = url;

    const s = r.startTime.trim();
    const e = r.endTime.trim();
    if (s || e) {
      if (!HHMM.test(s)) fail('a', `${n}-р дүрмийн эхлэх цагийг оруулна уу.`);
      if (!HHMM.test(e)) fail('b', `${n}-р дүрмийн дуусах цагийг оруулна уу.`);
      else if (s === e) fail('b', `${n}-р дүрмийн эхлэх, дуусах цаг ижил байна.`);
      if (HHMM.test(s) && HHMM.test(e) && s !== e) {
        rule.startTime = s;
        rule.endTime = e;
      }
    }

    if (r.devices.length) {
      if (r.devices.length === ROUTING_DEVICES.length) fail('d', `${n}-р дүрэмд бүх төхөөрөмж сонгосон байна. Төхөөрөмжөөр ялгах бол заримыг нь сонгоно уу.`);
      else rule.devices = ROUTING_DEVICES.filter((d) => r.devices.includes(d));
    }

    const langs = splitCodes(r.langs.toLowerCase());
    if (langs.length) {
      if (langs.some((l) => !/^[a-z]{2,3}$/.test(l))) fail('l', `${n}-р дүрмийн хэлний код 2-3 латин үсэг байна (mn, en, zh).`);
      else if (langs.length > ROUTING_LIMITS.langs) fail('l', `${n}-р дүрэмд ${ROUTING_LIMITS.langs}-аас олон хэл байж болохгүй.`);
      else rule.langs = langs;
    }

    const countries = splitCodes(r.countries.toUpperCase());
    if (countries.length) {
      if (countries.some((c) => !/^[A-Z]{2}$/.test(c))) fail('n', `${n}-р дүрмийн улсын код 2 латин үсэг байна (MN, KR, CN).`);
      else if (countries.length > ROUTING_LIMITS.countries) fail('n', `${n}-р дүрэмд ${ROUTING_LIMITS.countries}-аас олон улс байж болохгүй.`);
      else rule.countries = countries;
    }

    if (r.maxScans.trim()) {
      const v = Number(r.maxScans);
      if (!Number.isInteger(v) || v < 1 || v > ROUTING_LIMITS.maxScans) fail('m', `${n}-р дүрмийн уншилтын тоо 1-ээс ${ROUTING_LIMITS.maxScans.toLocaleString('en-US')} хүртэл бүхэл тоо байна.`);
      else rule.maxScans = v;
    }

    if (r.percent.trim()) {
      const v = Number(r.percent);
      if (!Number.isInteger(v) || v < 1 || v > 99) fail('p', `${n}-р дүрмийн хувь 1-99 хооронд бүхэл тоо байна.`);
      else rule.percent = v;
    }

    const hasCondition = !!(rule.startTime || rule.devices || rule.langs || rule.countries || rule.maxScans || rule.percent);
    const hasTyped = !!(s || e || r.devices.length || langs.length || countries.length || r.maxScans.trim() || r.percent.trim());
    if (!hasTyped) fail('a', `${n}-р дүрэмд дор хаяж нэг нөхцөл сонгоно уу.`);
    if (ok && hasCondition) out.push(rule);
  });
  return { rules: out, errors };
}

/** One line in Mongolian that says when a rule applies. */
export function describeRule(r: RoutingRule): string {
  const parts: string[] = [];
  if (r.startTime && r.endTime) parts.push(`${r.startTime}–${r.endTime}`);
  if (r.devices?.length) parts.push(r.devices.map((d) => DEVICE_LABELS[d] ?? d).join(', '));
  if (r.langs?.length) parts.push(`хэл: ${r.langs.join(', ')}`);
  if (r.countries?.length) parts.push(`улс: ${r.countries.join(', ')}`);
  if (r.maxScans) parts.push(`эхний ${r.maxScans.toLocaleString('en-US')} уншилт`);
  if (r.percent) parts.push(`уншилтын ${r.percent}%`);
  return parts.join(' · ');
}
