import { sanitizeMenu } from '../../shared/qr/menu.js';
import { sanitizeFeedback } from '../../shared/qr/feedback.js';
import { publicSequence } from '../../shared/qr/imageSequence.js';
import { isEmail, normalizeHttpUrl, normalizePhone, type VCardContent } from '../../shared/qr/payloads.js';

type Obj = Record<string, unknown>;

function pickStrings(src: unknown, keys: readonly string[], max = 2000): Obj {
  const o = (src && typeof src === 'object' ? src : {}) as Obj;
  const out: Obj = {};
  for (const k of keys) {
    const v = o[k];
    if (typeof v === 'string' && v.trim()) out[k] = v.slice(0, max);
  }
  return out;
}

const VCARD_KEYS = ['firstName', 'lastName', 'organization', 'department', 'title', 'phone', 'personalPhone', 'email', 'website', 'address', 'note'] as const;
const EVENT_KEYS = ['title', 'description', 'location', 'startDate', 'endDate', 'tz'] as const;
const BIO_TEXT_KEYS = ['name', 'firstName', 'lastName', 'position', 'company', 'organization', 'department', 'title', 'bio', 'phone', 'personalPhone', 'email', 'address'] as const;
const BIO_COLOR_KEYS = ['theme_color', 'text_color', 'background_color', 'button_color', 'button_text_color'] as const;

function safeLinkUrl(raw: unknown): string | null {
  if (typeof raw !== 'string') return null;
  const v = raw.trim();
  if (/^tel:/i.test(v)) {
    const p = normalizePhone(v.slice(4));
    return p ? `tel:${p}` : null;
  }
  if (/^mailto:/i.test(v)) {
    const e = v.slice(7);
    return isEmail(e) ? `mailto:${e}` : null;
  }
  return normalizeHttpUrl(v);
}

/** The content a public page may show: known fields only, links re-validated (legacy rows included). */
export function publicContent(type: string, bioData: unknown): Obj {
  const src = (bioData && typeof bioData === 'object' ? bioData : {}) as Obj;
  switch (type) {
    case 'vcard':
      return pickStrings(src, VCARD_KEYS);
    case 'event':
      return pickStrings(src, EVENT_KEYS);
    case 'file': {
      const out = pickStrings(src, ['fileName'], 200);
      if (typeof src.size === 'number') out.size = src.size;
      return out;
    }
    case 'app': {
      const out: Obj = {};
      for (const k of ['iosUrl', 'androidUrl', 'fallbackUrl']) {
        const u = normalizeHttpUrl(src[k] as string);
        if (u) out[k] = u;
      }
      return out;
    }
    case 'bio':
    case 'mini_web_contact': {
      const out = pickStrings(src, BIO_TEXT_KEYS);
      if (!out.name) out.name = '';
      const website = normalizeHttpUrl(src.website as string);
      if (website) out.website = website;
      const img = typeof src.profile_image_url === 'string' ? normalizeHttpUrl(src.profile_image_url) : null;
      if (img && img.startsWith('https://')) out.profile_image_url = img;
      for (const k of BIO_COLOR_KEYS) {
        const v = src[k];
        if (typeof v === 'string' && /^#[0-9a-fA-F]{3}([0-9a-fA-F]{3})?$/.test(v)) out[k] = v;
      }
      const links = Array.isArray(src.links) ? src.links : [];
      out.links = links
        .slice(0, 30)
        .map((l, i) => {
          const link = (l && typeof l === 'object' ? l : {}) as Obj;
          const url = safeLinkUrl(link.url);
          if (!url) return null;
          return {
            id: typeof link.id === 'string' ? link.id.slice(0, 64) : String(i),
            label: typeof link.label === 'string' ? link.label.slice(0, 80) : '',
            url,
            ...(typeof link.icon === 'string' ? { icon: link.icon.slice(0, 40) } : {}),
          };
        })
        .filter(Boolean);
      return out;
    }
    case 'menu':
      return sanitizeMenu(src) as unknown as Obj;
    case 'feedback':
      return sanitizeFeedback(src) as unknown as Obj;
    case 'image_sequence':
      return publicSequence(src) as unknown as Obj;
    default:
      return {};
  }
}

/** vCard fields for a contact or mini-web page. */
export function vcardSource(type: string, bioData: unknown): VCardContent {
  const c = publicContent(type, bioData) as Record<string, string>;
  if (type === 'vcard') return c as VCardContent;
  return {
    firstName: c.firstName || c.name || '',
    lastName: c.lastName || '',
    organization: c.organization || c.company,
    department: c.department,
    title: c.title || c.position,
    phone: c.phone,
    personalPhone: c.personalPhone,
    email: c.email,
    website: c.website,
    address: c.address,
    note: c.bio,
  };
}

function rfc5987(value: string): string {
  return encodeURIComponent(value).replace(/['()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`);
}

/** Content-Disposition with an ASCII fallback and an RFC 5987 UTF-8 filename. */
export function attachmentHeader(fileName: string, fallback: string): string {
  const ascii = fileName.replace(/[^\x20-\x7e]/g, '_').replace(/[";]/g, '_');
  const useFallback = !/[A-Za-z0-9]/.test(ascii.replace(/\.[^.]*$/, ''));
  return `attachment; filename="${useFallback ? fallback : ascii}"; filename*=UTF-8''${rfc5987(fileName)}`;
}
