import type { QrType } from '../../shared/qr/payloads';
import type { CornersStyle, DotsStyle } from '../../lib/apiTypes';

import { translated } from '../../shared/i18n';
/** SVG path data for the type icons (from the approved design). */
export const ICONS = {
  link: 'M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1',
  page: 'M4 4h16v16H4zM4 9h16M9 9v11',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6',
  app: 'M12 3v12M7 10l5 5 5-5M5 21h14',
  user: 'M20 21a8 8 0 0 0-16 0M12 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  userPlus: 'M16 21a6 6 0 0 0-12 0M10 13a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM19 8v6M16 11h6',
  phone: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  text: 'M4 6h16M4 12h16M4 18h10',
  wifi: 'M2 8.5a15 15 0 0 1 20 0M5 12a10 10 0 0 1 14 0M8.5 15.5a5 5 0 0 1 7 0M12 19h.01',
  cal: 'M8 2v4M16 2v4M3 10h18M5 4h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z',
  sheet: 'M3 3h18v18H3zM3 9h18M3 15h18M9 3v18',
  menu: 'M4 3v8a3 3 0 0 0 6 0V3M7 3v18M17 3c-2 2-3 5-3 8h3v10',
  star: 'M12 3l2.8 5.7 6.2.9-4.5 4.4 1.1 6.2L12 17.3 6.4 20.2l1.1-6.2L3 9.6l6.2-.9z',
  images: 'M8 3h12a1 1 0 0 1 1 1v12M4 7h12a1 1 0 0 1 1 1v12H4a1 1 0 0 1-1-1V8a1 1 0 0 1 1-1zM3 17l4-4 3 3 2-2 5 5',
} as const;

export const CHECK_ICONS = {
  ok: 'M20 6 9 17l-5-5',
  warn: 'M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z',
  bad: 'M18 6 6 18M6 6l12 12',
} as const;

export interface TypeDef {
  id: QrType;
  group: 0 | 1 | 2 | 3;
  label: string;
  desc: string;
  dyn: boolean;
  icon: string;
}

export const TYPES: TypeDef[] = translated([
  { id: 'url', group: 0, label: 'Вэб холбоос', desc: 'Вэб хуудас, бүртгэлийн маяг', dyn: true, icon: ICONS.link },
  { id: 'bio', group: 0, label: 'Мини вэб', desc: 'Танилцуулга ба холбоосууд нэг хуудсанд', dyn: true, icon: ICONS.page },
  { id: 'file', group: 0, label: 'Файл, зураг', desc: 'PDF, зураг, бичлэг', dyn: true, icon: ICONS.file },
  { id: 'image_sequence', group: 0, label: 'Ээлжит зураг', desc: 'Уншилт бүрт өөр зураг, лимиттэй', dyn: true, icon: ICONS.images },
  { id: 'menu', group: 0, label: 'Хоолны цэс', desc: 'Олон хэлтэй цэс, үнэ, зураг', dyn: true, icon: ICONS.menu },
  { id: 'app', group: 0, label: 'Апп татах', desc: 'App Store, Google Play', dyn: true, icon: ICONS.app },
  { id: 'vcard', group: 1, label: 'Нэрийн хуудас', desc: 'Утсанд харилцагчаар хадгалагдана', dyn: true, icon: ICONS.user },
  { id: 'mini_web_contact', group: 1, label: 'Мини вэб + харилцагч', desc: 'Хуудас ба «Хадгалах» товч', dyn: true, icon: ICONS.userPlus },
  { id: 'phone', group: 1, label: 'Утасны дугаар', desc: 'Уншуулахад шууд залгана', dyn: false, icon: ICONS.phone },
  { id: 'text', group: 2, label: 'Текст', desc: 'Богино мэдээлэл, заавар', dyn: false, icon: ICONS.text },
  { id: 'wifi', group: 2, label: 'Wi-Fi', desc: 'Нууц үг бичихгүйгээр холбогдоно', dyn: false, icon: ICONS.wifi },
  { id: 'event', group: 2, label: 'Арга хэмжээ', desc: 'Хуанлид нэмнэ', dyn: true, icon: ICONS.cal },
  { id: 'feedback', group: 2, label: 'Санал, үнэлгээ', desc: 'Одоор үнэлж, сэтгэгдэл үлдээнэ', dyn: true, icon: ICONS.star },
  { id: 'vcard_bulk', group: 3, label: 'Нэрийн хуудас', desc: 'Олон ажилтныг Excel-ээр нэг дор', dyn: true, icon: ICONS.sheet },
  { id: 'phone_bulk', group: 3, label: 'Утасны дугаар', desc: 'Олон дугаарыг Excel-ээр нэг дор', dyn: false, icon: ICONS.sheet },
]);

export const GROUPS = translated(['Холбоос ба хуудас', 'Хүн, холбоо барих', 'Мэдээлэл', 'Олноор нь үүсгэх'] as const);

export function typeDef(id: QrType): TypeDef {
  return TYPES.find((t) => t.id === id) ?? TYPES[0];
}

export const NOTES: Partial<Record<QrType, string>> = translated({
  bio: 'Уншуулахад таны мини вэб хуудас нээгдэнэ.',
  file: 'Уншуулахад таны файл нээгдэнэ.',
  app: 'Утасны төрлөөс хамааран App Store эсвэл Google Play нээгдэнэ.',
  vcard: 'Уншуулахад нэрийн хуудас нээгдэж, утсандаа хадгалах боломжтой.',
  mini_web_contact: 'Уншуулахад мини вэб хуудас нээгдэж, харилцагчаар хадгалах товч харагдана.',
  event: 'Уншуулахад арга хэмжээг хуанлидаа нэмэх хуудас нээгдэнэ.',
  image_sequence: 'Уншуулах бүрт таны оруулсан зургуудын нэг нь гарна. Хуудсыг дахин нээх эсвэл холбоосыг дамжуулахад шинэ зураг гарахгүй.',
  feedback: 'Уншуулахад үнэлгээний маягт нээгдэнэ. Ирсэн хариуг дэлгэрэнгүй хуудаснаас харна.',
  menu: 'Уншуулахад цэс зочны утасны хэлээр нээгдэнэ. Үнэ, «Дууссан» тэмдгийг хэвлэлтгүйгээр шинэчилнэ.',
  vcard_bulk: 'Мөр бүрт тусдаа богино холбоос үүснэ. Зураг дээр эхний мөрийн жишээ.',
  phone_bulk: 'Мөр бүрийн дугаар кодод шууд бичигдэнэ. Зураг дээр эхний мөрийн жишээ.',
});

export interface Preset {
  id: string;
  name: string;
  fg: string;
  bg: string;
}

/** The 8 fixed colour presets (all ≥ 4.5:1). */
export const PRESETS: Preset[] = translated([
  { id: 'classic', name: 'Сонгодог', fg: '#000000', bg: '#ffffff' },
  { id: 'ink', name: 'Бараан', fg: '#1e293b', bg: '#ffffff' },
  { id: 'blue', name: 'Хөх', fg: '#1d4ed8', bg: '#f0f9ff' },
  { id: 'forest', name: 'Ногоон', fg: '#064e3b', bg: '#f0fdf4' },
  { id: 'brick', name: 'Тоосгон', fg: '#9a3412', bg: '#fff7ed' },
  { id: 'violet', name: 'Нил ягаан', fg: '#6d28d9', bg: '#f5f3ff' },
  { id: 'rose', name: 'Улаан', fg: '#be123c', bg: '#fff1f2' },
  { id: 'teal', name: 'Далайн', fg: '#0f766e', bg: '#f0fdfa' },
]);

export const DOT_OPTIONS: { id: DotsStyle; label: string }[] = translated([
  { id: 'square', label: 'Дөрвөлжин' },
  { id: 'dots', label: 'Дугуй' },
  { id: 'rounded', label: 'Зөөлөн' },
]);

export const CORNER_OPTIONS: { id: CornersStyle; label: string }[] = translated([
  { id: 'square', label: 'Дөрвөлжин' },
  { id: 'extra-rounded', label: 'Зөөлөн' },
  { id: 'dot', label: 'Дугуй' },
]);

/** Used when the AI caption service is not available. */
export const FALLBACK_CAPTIONS = translated(['Уншуулаад бүртгүүлээрэй', 'Утсаараа уншуулж хөтөлбөрөө аваарай', 'Дэлгэрэнгүйг эндээс үзнэ үү']);

export const TIME_ZONES: { id: string; label: string }[] = translated([
  { id: 'Asia/Ulaanbaatar', label: 'Улаанбаатар (UTC+8)' },
  { id: 'Asia/Hovd', label: 'Ховд (UTC+7)' },
  { id: 'Asia/Shanghai', label: 'Бээжин (UTC+8)' },
  { id: 'Asia/Seoul', label: 'Сөүл (UTC+9)' },
  { id: 'Asia/Tokyo', label: 'Токио (UTC+9)' },
  { id: 'Europe/Moscow', label: 'Москва (UTC+3)' },
  { id: 'Europe/Berlin', label: 'Берлин (UTC+1/+2)' },
  { id: 'Europe/London', label: 'Лондон (UTC+0/+1)' },
  { id: 'America/New_York', label: 'Нью-Йорк (UTC−5/−4)' },
  { id: 'UTC', label: 'UTC' },
]);

export const FILE_MAX_BYTES = 10 * 1024 * 1024;
export const LOGO_MAX_BYTES = 1024 * 1024;
export const PROFILE_MAX_BYTES = 2 * 1024 * 1024;
export const BULK_MAX_BYTES = 2 * 1024 * 1024;
export const BULK_MAX_ROWS = 500;
export const ROUTING_MAX_RULES = 10;

/** MIME allowlist for the private `qrfiles` bucket, with extension fallback. */
export const FILE_MIME_BY_EXT: Record<string, string> = {
  pdf: 'application/pdf',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  gif: 'image/gif',
  mp4: 'video/mp4',
  mp3: 'audio/mpeg',
  docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  pptx: 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  zip: 'application/zip',
};

export const IMAGE_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
};
