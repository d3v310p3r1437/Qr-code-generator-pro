import { z } from 'zod';
import { ALL_TYPES, ROUTING_DEVICES, ROUTING_LIMITS, isValidTimeZone, normalizeHttpUrl, ruleHasCondition } from '../../shared/qr/payloads.js';
import { MENU_LANGS, MENU_LIMITS } from '../../shared/qr/menu.js';
import { FOLDER_MAX, TAGS_MAX, TAG_MAX } from '../../shared/qr/organize.js';
import { FEEDBACK_LIMITS } from '../../shared/qr/feedback.js';
import { SEQ_LIMITS, SEQ_MIME } from '../../shared/qr/imageSequence.js';
import { bankAccountError, normalizeAccount } from '../../shared/billing/bankAccount.js';

const hex = z.string().regex(/^#[0-9a-fA-F]{6}$|^#[0-9a-fA-F]{3}$/);
const shortText = (max: number) => z.string().max(max);
const optText = (max: number) => z.string().max(max).optional();

export const uuidSchema = z.guid();
export const isoDateTime = z.iso.datetime({ offset: true });
export const tzSchema = z.string().max(64).refine(isValidTimeZone);

/** Visual settings, stored in qr_codes.config. */
export const styleSchema = z.strictObject({
  fgColor: hex,
  bgColor: hex,
  dotsStyle: z.enum(['square', 'dots', 'rounded', 'extra-rounded', 'classy', 'classy-rounded']),
  cornersStyle: z.enum(['square', 'dot', 'extra-rounded']),
  logoSrc: z.string().max(2048).nullable().optional(),
  logoSize: z.number().min(10).max(22).nullable().optional(),
  caption: z.string().max(40).nullable().optional(),
  frame: z
    .union([
      z.string().max(40),
      z.record(z.string().max(40), z.union([z.string().max(80), z.number(), z.boolean(), z.null()])).refine((r) => Object.keys(r).length <= 10),
    ])
    .nullable()
    .optional(),
});
export type StyleInput = z.infer<typeof styleSchema>;

const hhmmSchema = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);

export const routingRuleSchema = z
  .strictObject({
    url: z.string().max(2048).refine((u) => !!normalizeHttpUrl(u)),
    startTime: hhmmSchema.optional(),
    endTime: hhmmSchema.optional(),
    devices: z.array(z.enum(ROUTING_DEVICES)).min(1).max(ROUTING_DEVICES.length).optional(),
    langs: z.array(z.string().regex(/^[a-z]{2,3}$/)).min(1).max(ROUTING_LIMITS.langs).optional(),
    countries: z.array(z.string().regex(/^[A-Z]{2}$/)).min(1).max(ROUTING_LIMITS.countries).optional(),
    maxScans: z.number().int().min(1).max(ROUTING_LIMITS.maxScans).optional(),
    percent: z.number().int().min(1).max(99).optional(),
  })
  .refine((r) => (r.startTime === undefined) === (r.endTime === undefined) && (r.startTime === undefined || r.startTime !== r.endTime))
  .refine((r) => ruleHasCondition(r));

// ---------------------------------------------------------------------------
// content per type
// ---------------------------------------------------------------------------

export const urlContent = z.strictObject({ url: z.string().min(1).max(2048) });
export const textContent = z.strictObject({ text: z.string().min(1).max(2000) });
export const phoneContent = z.strictObject({ phone: z.string().min(1).max(40) });
export const wifiContent = z.strictObject({
  ssid: z.string().min(1).max(64),
  password: z.string().max(64).optional(),
  encryption: z.enum(['WPA', 'WEP', 'nopass']),
  hidden: z.boolean().optional(),
});
export const vcardContent = z.strictObject({
  firstName: optText(100),
  lastName: optText(100),
  organization: optText(200),
  department: optText(200),
  title: optText(200),
  phone: optText(40),
  personalPhone: optText(40),
  email: optText(254),
  website: optText(2048),
  address: optText(500),
  note: optText(1000),
});
export const eventContent = z.strictObject({
  title: z.string().min(1).max(200),
  description: optText(2000),
  location: optText(300),
  startDate: z.string().min(1).max(40),
  endDate: z.string().min(1).max(40),
  tz: tzSchema.optional(),
});
export const appContent = z.strictObject({
  iosUrl: z.string().min(1).max(2048),
  androidUrl: z.string().min(1).max(2048),
  fallbackUrl: z.string().max(2048).optional(),
});
export const fileContent = z.strictObject({
  fileName: z.string().min(1).max(200),
  size: z.number().int().min(0).max(30 * 1024 * 1024).optional(),
});
export const bioLinkSchema = z.strictObject({
  id: z.string().min(1).max(64),
  label: z.string().max(80),
  url: z.string().min(1).max(2048),
  icon: optText(40),
});
export const bioContent = z.strictObject({
  profile_image_url: z.string().max(2048).optional(),
  name: z.string().max(120),
  firstName: optText(100),
  lastName: optText(100),
  position: optText(200),
  company: optText(200),
  organization: optText(200),
  department: optText(200),
  title: optText(200),
  bio: optText(1000),
  phone: optText(40),
  personalPhone: optText(40),
  email: optText(254),
  website: optText(2048),
  address: optText(500),
  links: z.array(bioLinkSchema).max(30),
  theme_color: hex.optional(),
  text_color: hex.optional(),
  background_color: hex.optional(),
  button_color: hex.optional(),
  button_text_color: hex.optional(),
});

const localized = (max: number) =>
  z.strictObject({ mn: optText(max), en: optText(max), zh: optText(max), ru: optText(max) });
export const menuItemSchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: localized(MENU_LIMITS.itemName),
  description: localized(MENU_LIMITS.itemDescription).optional(),
  price: z.number().int().min(0).max(MENU_LIMITS.price).optional(),
  image_url: z.string().max(2048).optional(),
  sold_out: z.boolean().optional(),
});
export const menuSectionSchema = z.strictObject({
  id: z.string().min(1).max(64),
  name: localized(MENU_LIMITS.sectionName),
  items: z.array(menuItemSchema).max(MENU_LIMITS.items),
});
export const menuContent = z.strictObject({
  name: z.string().max(MENU_LIMITS.name),
  intro: localized(MENU_LIMITS.intro).optional(),
  phone: optText(MENU_LIMITS.phone),
  address: optText(MENU_LIMITS.address),
  hours: optText(MENU_LIMITS.hours),
  languages: z.array(z.enum(MENU_LANGS)).min(1).max(MENU_LANGS.length),
  theme_color: hex.optional(),
  sections: z.array(menuSectionSchema).max(MENU_LIMITS.sections),
});

export const feedbackContent = z.strictObject({
  name: z.string().max(FEEDBACK_LIMITS.name),
  question: optText(FEEDBACK_LIMITS.question),
  intro: optText(FEEDBACK_LIMITS.intro),
  ask_comment: z.boolean(),
  ask_contact: z.boolean(),
  thanks: optText(FEEDBACK_LIMITS.thanks),
  theme_color: hex.optional(),
});

/** Image sequence: pictures in the private bucket, shown one per counted scan. */
export const seqImageSchema = z.strictObject({
  id: uuidSchema,
  path: z.string().min(1).max(400),
  name: z.string().max(SEQ_LIMITS.name),
  mime: z.enum(SEQ_MIME),
  size: z.number().int().min(0).max(SEQ_LIMITS.bytes).optional(),
});
export const imageSequenceContent = z.strictObject({
  heading: optText(SEQ_LIMITS.heading),
  caption: optText(SEQ_LIMITS.caption),
  images: z.array(seqImageSchema).max(SEQ_LIMITS.images),
  repeat: z.boolean(),
  order: z.enum(['shuffle', 'sequence']),
});

/** One answer from the public feedback page. Longer text is cut, not refused. */
export const feedbackAnswerSchema = z.strictObject({
  rating: z.number().int().min(1).max(5),
  comment: z.string().max(FEEDBACK_LIMITS.comment * 2).optional(),
  contact: z.string().max(FEEDBACK_LIMITS.contact * 2).optional(),
});

export const feedbackListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(FEEDBACK_LIMITS.page).optional(),
});

// ---------------------------------------------------------------------------
// request bodies
// ---------------------------------------------------------------------------

export const qrTypeSchema = z.enum(ALL_TYPES);

const commonFields = {
  title: z.string().trim().min(1).max(120),
  description: shortText(500).nullable().optional(),
  style: styleSchema,
  expires_at: isoDateTime.nullable().optional(),
  scan_limit: z.number().int().min(1).max(100_000_000).nullable().optional(),
  /** Migration 0012: refuse a second scan from the same browser. */
  once_per_device: z.boolean().optional(),
  routing_rules: z.array(routingRuleSchema).max(ROUTING_LIMITS.rules).nullable().optional(),
  tz: tzSchema.optional(),
  qr_image_url: z.string().max(2048).nullable().optional(),
  file_url: z.string().max(2048).nullable().optional(),
  file_type: z.string().max(120).nullable().optional(),
  folder: z.string().max(FOLDER_MAX * 2).nullable().optional(),
  tags: z.array(z.string().max(TAG_MAX * 2)).max(TAGS_MAX * 2).optional(),
};

export const createQrSchema = z.strictObject({
  id: uuidSchema.optional(),
  type: qrTypeSchema,
  content: z.unknown(),
  password: z.string().min(4).max(128).nullable().optional(),
  ...commonFields,
});
export type CreateQrInput = z.infer<typeof createQrSchema>;

export const patchQrSchema = z.strictObject({
  type: qrTypeSchema.optional(),
  content: z.unknown().optional(),
  password: z.string().min(4).max(128).nullable().optional(),
  is_active: z.boolean().optional(),
  ...commonFields,
  title: commonFields.title.optional(),
  style: styleSchema.optional(),
});
export type PatchQrInput = z.infer<typeof patchQrSchema>;

export const bulkSchema = z.strictObject({
  type: z.enum(['vcard_bulk', 'phone_bulk']),
  items: z
    .array(z.strictObject({ title: z.string().max(200).optional(), content: z.unknown() }))
    .min(1)
    .max(500),
  style: styleSchema,
  folder: z.string().max(FOLDER_MAX * 2).nullable().optional(),
  tags: z.array(z.string().max(TAG_MAX * 2)).max(TAGS_MAX * 2).optional(),
});

export const unlockSchema = z.strictObject({ password: z.string().min(1).max(128) });

export const captionSchema = z.strictObject({
  type: qrTypeSchema,
  title: z.string().max(120).optional(),
  hint: z.string().max(200).optional(),
});

export const adminCreateUserSchema = z.strictObject({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(8).max(128),
  role: z.enum(['user', 'admin']).default('user'),
  qr_limit: z.number().int().min(0).max(1_000_000).default(10),
  allowed_qr_types: z.array(qrTypeSchema).max(ALL_TYPES.length).nullable().optional(),
  expires_at: isoDateTime.nullable().optional(),
});

export const adminPatchUserSchema = z.strictObject({
  role: z.enum(['user', 'admin']).optional(),
  qr_limit: z.number().int().min(0).max(1_000_000).optional(),
  allowed_qr_types: z.array(qrTypeSchema).max(ALL_TYPES.length).nullable().optional(),
  expires_at: isoDateTime.nullable().optional(),
});

export const bulkDeleteSchema = z.strictObject({ ids: z.array(uuidSchema).min(1).max(500) });

export const analyticsQuerySchema = z.object({
  days: z.coerce.number().int().min(1).max(365).default(30),
});

// ------------------------------------------------------------------ billing
const billingNote = z.string().trim().max(500).optional();

export const billingClaimSchema = z.strictObject({
  kind: z.enum(['renew', 'upgrade']),
  plan_code: z.enum(['basic', 'business']),
  months: z.number().int().min(1).max(24).optional(),
});

export const adminApproveClaimSchema = z.strictObject({
  paid_mnt: z.number().int().min(0).max(100_000_000).optional(),
  months: z.number().int().min(1).max(24).optional(),
  note: billingNote,
});

export const adminRejectClaimSchema = z.strictObject({ note: billingNote });

export const adminBonusSchema = z.strictObject({
  days: z.number().int().min(1).max(366),
  note: billingNote,
});

export const adminBlockSchema = z.strictObject({
  action: z.enum(['suspend', 'resume', 'revoke', 'restore']),
  note: billingNote,
});

export const claimsListQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected', 'cancelled', 'all']).default('pending'),
});

const billingText = (max: number) => z.string().trim().max(max).nullable().optional();

export const billingConfigSchema = z.strictObject({
  bank_name: billingText(80),
  // A plain account number or a Mongolian IBAN (MN + 18 digits, checksum verified).
  account_number: z
    .string()
    .max(60)
    .refine((v) => bankAccountError(v) === null)
    .transform(normalizeAccount)
    .nullable()
    .optional(),
  account_holder: billingText(120),
  support_phone: z.string().trim().regex(/^\+?[0-9][0-9 -]{5,20}$/).nullable().optional(),
  /** Path of the bank's QR picture in the public image bucket; the upload itself comes with the admin screen. */
  bank_qr_path: z.string().regex(/^billing\/[A-Za-z0-9._-]{1,120}$/).nullable().optional(),
  trial_days: z.number().int().min(0).max(90).optional(),
  /** Anyone may create an account (email, Google, Facebook) and gets a trial. Off by default. */
  signup_open: z.boolean().optional(),
});
