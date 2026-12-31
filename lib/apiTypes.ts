import type { PlanCode } from '../shared/billing/tiers';
import type { QrType, RoutingRule, WifiEncryption, VCardContent, EventContent } from '../shared/qr/payloads';
import type { MenuContent } from '../shared/qr/menu';
import type { FeedbackContent, FeedbackResponse, FeedbackSummary } from '../shared/qr/feedback';

export type { FeedbackContent, FeedbackResponse, FeedbackSummary };

export type { QrType, RoutingRule, WifiEncryption, VCardContent, EventContent };

/** GET /api/me */
export interface Me {
  id: string;
  email: string;
  role: 'admin' | 'user';
  qr_limit: number;
  qr_count: number;
  allowed_qr_types: QrType[] | null;
  expires_at: string | null;
  /** Plan in force; null or missing = no plan limits (admins, older servers). */
  plan?: PlanCode | null;
}

export type DotsStyle = 'square' | 'dots' | 'rounded';
export type CornersStyle = 'square' | 'dot' | 'extra-rounded';

/** Stored in qr_codes.config. Visual only, never secrets. */
export interface QrStyle {
  fgColor: string;
  bgColor: string;
  dotsStyle: DotsStyle;
  cornersStyle: CornersStyle;
  /** https URL in our storage, under the owner's folder */
  logoSrc?: string | null;
  /** Logo width as % of the code, 10–22 */
  logoSize?: number | null;
  /** Text printed under the code, ≤ 40 chars */
  caption?: string | null;
}

export interface BioLink { id: string; label: string; url: string; icon?: string }

export interface BioContent {
  profile_image_url?: string;
  name: string;
  position?: string;
  company?: string;
  bio?: string;
  phone?: string;
  personalPhone?: string;
  email?: string;
  website?: string;
  address?: string;
  links: BioLink[];
  theme_color?: string;
  text_color?: string;
  background_color?: string;
  button_color?: string;
  button_text_color?: string;
}

export type QrContent =
  | { url: string }
  | { text: string }
  | { phone: string }
  | { ssid: string; password?: string; encryption: WifiEncryption; hidden?: boolean }
  | VCardContent
  | EventContent
  | { iosUrl: string; androidUrl: string; fallbackUrl?: string }
  | { fileName: string; size?: number }
  | BioContent
  | MenuContent
  | FeedbackContent;

/** A QR row as the API returns it. */
export interface QrRow {
  id: string;
  user_id: string;
  owner_email?: string;
  title: string;
  description: string | null;
  type: QrType;
  target_url: string | null;
  content: any;
  style: QrStyle;
  expires_at: string | null;
  scan_limit: number | null;
  scan_count: number;
  is_active: boolean;
  tz: string;
  routing_rules: RoutingRule[] | null;
  has_password: boolean;
  created_at: string;
  qr_image_url: string | null;
  file_url: string | null;
  file_type: string | null;
  folder: string | null;
  tags: string[];
  /** One scan per device (migration 0012). */
  once_per_device?: boolean;
}

export interface QrInput {
  id?: string;
  title: string;
  description?: string | null;
  type: QrType;
  content: unknown;
  style: QrStyle;
  expires_at?: string | null;
  scan_limit?: number | null;
  once_per_device?: boolean;
  /** undefined = keep (PATCH), null = remove, string = set */
  password?: string | null;
  routing_rules?: RoutingRule[] | null;
  tz?: string;
  qr_image_url?: string | null;
  file_url?: string | null;
  file_type?: string | null;
  /** undefined = keep (PATCH), null = none */
  folder?: string | null;
  tags?: string[];
}

export interface Analytics {
  total: number;
  today: number;
  byDay: { date: string; count: number }[];
  byCountry: Record<string, number>;
  byCity: Record<string, number>;
  byDevice: Record<string, number>;
  byOs: Record<string, number>;
  byBrowser: Record<string, number>;
  recent: { scanned_at: string; country: string | null; city: string | null; device_type: string | null; os_name: string | null; browser_name: string | null }[];
  /** The plan shows the scan count only (detailed statistics are a Бизнес feature). */
  locked?: boolean;
}

/** GET /api/public/qr-codes/:id */
export interface PublicQr {
  id: string;
  type: QrType;
  title: string;
  content: any;
  file_url?: string | null;
  file_type?: string | null;
  /** Image sequence: the picture of this scan, null when opened without a valid scan token. */
  image?: { url: string; mime: string } | null;
  /** The owner is on Үнэгүй: the page shows a small «QR Manager» mark. */
  badge?: boolean;
}

// ------------------------------------------------------------------ billing (GET /api/billing)
export type BillingStatus = 'unlimited' | 'trial' | 'active' | 'bonus' | 'expired' | 'suspended' | 'revoked' | 'free';
export type ClaimStatus = 'pending' | 'approved' | 'rejected' | 'cancelled';

export interface BillingPlan {
  code: string;
  name: string;
  price_mnt: number;
  dynamic_limit: number;
}

export interface BillingSubscription {
  plan_code: string;
  plan_name: string;
  status: BillingStatus;
  access_until: string | null;
  days_left: number | null;
  trial_ends_at: string | null;
  paid_until: string | null;
  bonus_until: string | null;
  unlimited: boolean;
  qr_limit: number | null;
  reference: string;
}

export interface BillingClaim {
  id: string;
  kind: 'renew' | 'upgrade';
  plan_code: string;
  months: number;
  amount_mnt: number;
  reference: string;
  status: ClaimStatus;
  paid_mnt: number | null;
  decision_note: string | null;
  decided_at: string | null;
  created_at: string;
}

export interface BillingPayment {
  bank_name: string | null;
  account_number: string;
  account_holder: string | null;
  support_phone: string | null;
  bank_qr_url: string | null;
}

export interface BillingInfo {
  role: 'user' | 'admin';
  plans: BillingPlan[];
  subscription: BillingSubscription | null;
  open_claim: BillingClaim | null;
  claims: BillingClaim[];
  payment: BillingPayment | null;
  renew_options: { plan_code: string; months: number; amount_mnt: number }[];
}

/** GET /api/admin/billing/claims */
export interface AdminBillingClaim extends BillingClaim {
  user_id: string;
  email: string | null;
}

/** GET /api/admin/billing/users/:id */
export interface AdminBillingEvent {
  id: number;
  type: 'start' | 'trial' | 'claim' | 'cancel' | 'approve' | 'reject' | 'bonus' | 'suspend' | 'resume' | 'revoke' | 'restore' | 'manual';
  plan_code: string | null;
  months: number | null;
  amount_mnt: number | null;
  access_until: string | null;
  note: string | null;
  created_at: string;
}

export interface AdminUserBilling {
  subscription: (BillingSubscription & { suspended: boolean; revoked: boolean; custom_price_mnt: number | null; note: string | null; last_paid_at: string | null }) | null;
  events: AdminBillingEvent[];
}

/** GET/PUT /api/admin/billing/config */
export interface BillingConfig {
  bank_name: string | null;
  account_number: string | null;
  account_holder: string | null;
  bank_qr_path: string | null;
  bank_qr_url: string | null;
  support_phone: string | null;
  trial_days: number;
  updated_at?: string;
  signup_open?: boolean;
  /** TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID are set on the server. */
  telegram_configured?: boolean;
  /** RESEND_API_KEY and EMAIL_FROM are set on the server (plan reminder emails). */
  email_configured?: boolean;
}
