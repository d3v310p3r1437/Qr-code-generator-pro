import type { PlanCode } from './shared/billing/tiers';
/**
 * App-wide types. The API shapes live in lib/apiTypes.ts and the QR type list
 * in shared/qr/payloads.ts; this file re-exports them and adds the few
 * client-only shapes.
 */
export type {
  Me, QrRow, QrInput, QrStyle, QrContent, BioContent, BioLink, Analytics, PublicQr,
  QrType, RoutingRule, WifiEncryption, VCardContent, EventContent, DotsStyle, CornersStyle,
} from './lib/apiTypes';

import type { QrType } from './lib/apiTypes';

/** @deprecated use QrType */
export type QRDataType = QrType;

/** GET /api/admin/users row */
export interface AdminUser {
  id: string;
  email: string;
  role: 'admin' | 'user';
  qr_limit: number;
  qr_count: number;
  allowed_qr_types: QrType[] | null;
  expires_at: string | null;
  created_at?: string;
  /** Plan in force; null for admins, missing on older servers. */
  plan?: PlanCode | null;
}
