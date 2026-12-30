/**
 * What each plan may use. Shared by the API (which refuses the rest) and the editor (which shows
 * it locked with a way to upgrade). Which plan an account is on is decided in the database
 * (migration 0016, profiles.plan_code); a null plan means no plan limits (admins, and accounts
 * that have not been through billing).
 */
import { STATIC_TYPES, type QrType } from '../qr/payloads.js';

import { t } from '../i18n';
import { translated } from '../i18n';
export type PlanCode = 'free' | 'basic' | 'business';
export const PLAN_ORDER: readonly PlanCode[] = ['free', 'basic', 'business'];
export const PLAN_NAMES: Record<PlanCode, string> = translated({ free: 'Үнэгүй', basic: 'Энгийн', business: 'Бизнес' });

export type Feature =
  | 'organize' // folders and tags
  | 'scan_limits' // scan limit and end date
  | 'password'
  | 'analytics' // detailed statistics (where, which device); every plan sees the scan count
  | 'routing'
  | 'once_per_device'
  | 'utm';

export const FEATURE_NAMES: Record<Feature, string> = translated({
  organize: 'Хавтас, шошго',
  scan_limits: 'Уншилтын хязгаар, дуусах огноо',
  password: 'Нууц үгтэй QR',
  analytics: 'Дэлгэрэнгүй статистик',
  routing: 'Ухаалаг чиглүүлэлт',
  once_per_device: 'Нэг төхөөрөмж нэг удаа',
  utm: 'UTM',
});

const FREE_TYPES: readonly QrType[] = [...STATIC_TYPES, 'url', 'vcard', 'file'];
const BASIC_TYPES: readonly QrType[] = [...FREE_TYPES, 'app', 'event', 'bio', 'feedback'];

/** null = every type */
const PLAN_TYPES: Record<PlanCode, readonly QrType[] | null> = { free: FREE_TYPES, basic: BASIC_TYPES, business: null };

const BASIC_FEATURES: readonly Feature[] = ['organize', 'scan_limits', 'password'];
const PLAN_FEATURES: Record<PlanCode, readonly Feature[]> = {
  free: [],
  basic: BASIC_FEATURES,
  business: [...BASIC_FEATURES, 'analytics', 'routing', 'once_per_device', 'utm'],
};

/** A plan code from the database, or null (no plan limits) for anything else. */
export function asPlan(code: unknown): PlanCode | null {
  return code === 'free' || code === 'basic' || code === 'business' ? code : null;
}

export function planAllowsType(plan: PlanCode | null, type: QrType): boolean {
  if (!plan) return true;
  const list = PLAN_TYPES[plan];
  return !list || list.includes(type);
}

export function planAllowsFeature(plan: PlanCode | null, feature: Feature): boolean {
  return !plan || PLAN_FEATURES[plan].includes(feature);
}

/** The cheapest plan that has this type. */
export function planForType(type: QrType): PlanCode {
  return PLAN_ORDER.find((p) => planAllowsType(p, type)) ?? 'business';
}

/** The cheapest plan that has this feature. */
export function planForFeature(feature: Feature): PlanCode {
  return PLAN_ORDER.find((p) => planAllowsFeature(p, feature)) ?? 'business';
}

/** "«Энгийн» багцаас эхэлнэ" style note for a locked type or feature. */
export function lockedMessage(what: string, plan: PlanCode): string {
  return t('{what} {plan} багцаас эхэлнэ.', { what, plan: PLAN_NAMES[plan] });
}

/** One line on what a plan adds, for the plan picker. */
export const PLAN_SUMMARY: Record<PlanCode, string> = translated({
  free: 'Холбоос, нэрийн хуудас, файл; 14 хоног засна',
  basic: '+ Апп, арга хэмжээ, мини вэб, санал; хавтас, хязгаар, нууц үг',
  business: 'Бүх төрөл; дэлгэрэнгүй статистик, ухаалаг чиглүүлэлт, UTM',
});
