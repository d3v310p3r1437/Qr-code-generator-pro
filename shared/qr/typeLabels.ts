import type { QrType } from './payloads.js';

import { translated } from '../i18n';
/** Mongolian names of the QR types, as the app shows them. */
export const TYPE_LABELS: Record<QrType, string> = translated({
  url: 'Вэб холбоос',
  bio: 'Мини вэб',
  file: 'Файл, зураг',
  app: 'Апп татах',
  vcard: 'Нэрийн хуудас',
  mini_web_contact: 'Мини вэб + харилцагч',
  phone: 'Утасны дугаар',
  text: 'Текст',
  wifi: 'Wi-Fi',
  event: 'Арга хэмжээ',
  menu: 'Хоолны цэс',
  feedback: 'Санал, үнэлгээ',
  image_sequence: 'Ээлжит зураг',
  vcard_bulk: 'Нэрийн хуудас (Excel)',
  phone_bulk: 'Утасны дугаар (Excel)',
});

export function typeLabelFor(type: string): string {
  return (TYPE_LABELS as Record<string, string>)[type] ?? type;
}
