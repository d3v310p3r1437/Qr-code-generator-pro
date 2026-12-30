import type { QrType } from '../../shared/qr/payloads.js';
import {
  FEATURE_NAMES, PLAN_NAMES, planAllowsFeature, planAllowsType, planForFeature, planForType, type Feature, type PlanCode,
} from '../../shared/billing/tiers.js';
import { typeLabelFor } from '../../shared/qr/typeLabels.js';
import { effectiveRouting, effectiveScanLimit, type DbQrRow } from './qr.js';
import { HttpError } from './errors.js';

const UPGRADE = '«Миний багц» хэсгээс багцаа ахиулна уу.';

function locked(field: string, message: string): HttpError {
  return new HttpError('plan_locked', message, { [field]: message });
}

function featureError(field: string, feature: Feature): HttpError {
  return locked(field, `«${FEATURE_NAMES[feature]}» ${PLAN_NAMES[planForFeature(feature)]} багцаас эхэлнэ. ${UPGRADE}`);
}

/** Fields of a create or update request that a plan may lock. Undefined = not sent. */
export interface PlanInput {
  folder?: string | null;
  tags?: string[];
  scan_limit?: number | null;
  expires_at?: string | null;
  password?: string | null;
  once_per_device?: boolean;
  routing_rules?: unknown[] | null;
}

function sameTime(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return !a && !b;
  return Date.parse(a) === Date.parse(b);
}

function sameJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * Refuses a new code whose type or settings the plan does not include. A null plan (admins,
 * accounts outside billing) has no limits.
 */
export function checkPlanCreate(plan: PlanCode | null, type: QrType, input: PlanInput): void {
  if (!plan) return;
  if (!planAllowsType(plan, type)) {
    throw locked('type', `«${typeLabelFor(type)}» төрөл ${PLAN_NAMES[planForType(type)]} багцаас эхэлнэ. ${UPGRADE}`);
  }
  const can = (f: Feature) => planAllowsFeature(plan, f);
  if (!can('organize') && ((input.folder ?? null) !== null || (input.tags?.length ?? 0) > 0)) throw featureError('folder', 'organize');
  if (!can('scan_limits') && ((input.scan_limit ?? null) !== null || (input.expires_at ?? null) !== null)) throw featureError('scan_limit', 'scan_limits');
  if (!can('password') && input.password) throw featureError('password', 'password');
  if (!can('once_per_device') && input.once_per_device === true) throw featureError('once_per_device', 'once_per_device');
  if (!can('routing') && (input.routing_rules?.length ?? 0) > 0) throw featureError('routing_rules', 'routing');
}

/**
 * Refuses an edit of a code whose type the plan no longer includes, and turning on or changing a
 * locked setting. Settings saved under an earlier plan may stay as they are, and may be removed.
 * The code keeps scanning either way.
 */
export function checkPlanUpdate(plan: PlanCode | null, row: DbQrRow, input: PlanInput): void {
  if (!plan) return;
  const type = row.type as QrType;
  if (!planAllowsType(plan, type)) {
    throw locked(
      'type',
      `«${typeLabelFor(type)}» төрөл ${PLAN_NAMES[planForType(type)]} багцаас эхэлнэ. Код уншигдсаар байна, засахын тулд ${UPGRADE}`,
    );
  }
  const can = (f: Feature) => planAllowsFeature(plan, f);
  if (!can('organize')) {
    const folderChanged = input.folder !== undefined && input.folder !== null && input.folder !== (row.folder ?? null);
    const tagsChanged = input.tags !== undefined && input.tags.length > 0 && !sameJson([...input.tags].sort(), [...(row.tags ?? [])].sort());
    if (folderChanged || tagsChanged) throw featureError('folder', 'organize');
  }
  if (!can('scan_limits')) {
    const limitChanged = input.scan_limit !== undefined && input.scan_limit !== null && input.scan_limit !== effectiveScanLimit(row);
    const dateChanged = input.expires_at !== undefined && input.expires_at !== null && !sameTime(input.expires_at, row.expires_at);
    if (limitChanged || dateChanged) throw featureError('scan_limit', 'scan_limits');
  }
  if (!can('password') && typeof input.password === 'string' && input.password) throw featureError('password', 'password');
  if (!can('once_per_device') && input.once_per_device === true && row.once_per_device !== true) {
    throw featureError('once_per_device', 'once_per_device');
  }
  if (!can('routing') && input.routing_rules !== undefined && (input.routing_rules?.length ?? 0) > 0 && !sameJson(input.routing_rules, effectiveRouting(row))) {
    throw featureError('routing_rules', 'routing');
  }
}
