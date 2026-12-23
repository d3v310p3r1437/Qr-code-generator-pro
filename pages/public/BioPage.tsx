import React from 'react';
import { useParams } from 'react-router-dom';
import { isEmail, normalizeHttpUrl, normalizePhone } from '../../shared/qr/payloads';
import type { BioContent, BioLink } from '../../lib/apiTypes';
import { Icon, type IconName } from '../../components/ui/icons';
import { usePublicQr } from './usePublicQr';
import { httpsUrl, PublicError, PublicLoading, text, useTitle } from './PublicBits';
import { hex, readable } from './colors';
import { useForcedTheme } from '../../lib/theme';

/** Only http(s), tel: and mailto: links survive; anything else is dropped. */
export function safeHref(raw: unknown, icon?: string): string | null {
  const v = text(raw);
  if (!v) return null;
  const lower = v.toLowerCase();
  if (lower.startsWith('tel:')) {
    const p = normalizePhone(v.slice(4));
    return p ? `tel:${p}` : null;
  }
  if (lower.startsWith('mailto:')) {
    const e = v.slice(7);
    return isEmail(e) ? `mailto:${e}` : null;
  }
  if (icon === 'phone' || icon === 'tel') {
    const p = normalizePhone(v);
    if (p) return `tel:${p}`;
  }
  if ((icon === 'mail' || icon === 'email') && isEmail(v)) return `mailto:${v}`;
  return normalizeHttpUrl(v);
}

function iconFor(href: string, icon?: string): IconName {
  if (href.startsWith('tel:')) return 'phone';
  if (href.startsWith('mailto:')) return 'mail';
  if (icon === 'globe' || icon === 'website') return 'globe';
  return 'link';
}

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]!.toUpperCase()).join('') || '?';
}

export default function BioPage() {
  const { id } = useParams<{ id: string }>();
  const { qr, error, loading, retry } = usePublicQr(id, ['bio', 'mini_web_contact']);
  const c = (qr?.content ?? null) as BioContent | null;
  useTitle(c?.name || qr?.title);
  // The owner picked every colour on this page, so it shows as designed in dark mode too.
  useForcedTheme('light');

  if (error) return <PublicError text={error} retry={retry} />;
  if (loading || !qr || !c) return <PublicLoading />;

  const bg = hex(c.background_color, '#F4F5F7');
  const theme = hex(c.theme_color, '#2F3BB0');
  const headText = readable('#FFFFFF', theme);
  const bodyText = readable(c.text_color, bg);
  const btnBg = hex(c.button_color, '#FFFFFF');
  const btnText = readable(c.button_text_color, btnBg);
  const saveBg = readable(c.text_color, bg) === '#FFFFFF' ? '#FFFFFF' : readable(c.text_color, bg);
  const saveText = readable('#FFFFFF', saveBg);
  const name = text(c.name) || qr.title;
  const avatar = httpsUrl(c.profile_image_url);
  const subtitle = [text(c.position), text(c.company)].filter(Boolean).join(', ');

  const links = (Array.isArray(c.links) ? c.links : [])
    .map((l: BioLink) => ({ ...l, href: safeHref(l?.url, l?.icon) }))
    .filter((l): l is BioLink & { href: string } => !!l.href && !!text(l.label));

  const phone = normalizePhone(c.phone);
  const mobile = normalizePhone(c.personalPhone);
  const email = text(c.email) && isEmail(text(c.email)) ? text(c.email) : null;
  const website = normalizeHttpUrl(c.website);
  const address = text(c.address);
  const hasContact = !!(phone || mobile || email || website || address);

  return (
    <div className="min-h-screen" style={{ background: bg, color: bodyText }}>
      <div className="max-w-[480px] mx-auto min-h-screen flex flex-col">
        <header className="text-center px-6 pt-10 pb-14" style={{ background: theme, color: headText }}>
          {avatar ? (
            <img src={avatar} alt="" width={84} height={84} className="inline-block w-[84px] h-[84px] rounded-full object-cover border-[3px] border-white bg-white" />
          ) : (
            <span aria-hidden="true" className="inline-flex w-[84px] h-[84px] rounded-full items-center justify-center font-bold text-[28px] border-[3px] border-white" style={{ background: bg, color: readable(theme, bg, 3) }}>
              {initials(name)}
            </span>
          )}
          <h1 className="text-[26px] font-bold mt-3.5 mb-0 break-words">{name}</h1>
          {subtitle && <p className="mt-1 mb-0 font-semibold">{subtitle}</p>}
          {text(c.bio) && <p className="mt-1 mb-0 whitespace-pre-line break-words opacity-95">{text(c.bio)}</p>}
        </header>

        <main id="main" className="flex-1 px-5 pb-6 -mt-7 flex flex-col gap-3">
          {qr.type === 'mini_web_contact' && (
            <a
              href={`/api/public/qr-codes/${encodeURIComponent(qr.id)}/vcard`}
              className="flex items-center justify-center gap-2.5 min-h-14 rounded-xl font-bold no-underline shadow-[0_6px_16px_rgba(21,23,28,0.25)]"
              style={{ background: saveBg, color: saveText }}
            >
              <Icon name="userPlus" size={20} />
              Холбоо барих мэдээлэл хадгалах
            </a>
          )}

          {links.length > 0 && (
            <nav aria-label="Холбоосууд" className="flex flex-col gap-2.5 mt-1">
              {links.map((l, i) => (
                <a
                  key={l.id || i}
                  href={l.href}
                  rel="noopener noreferrer"
                  className="flex items-center gap-3 min-h-14 px-4 rounded-xl border no-underline font-semibold"
                  style={{ background: btnBg, color: btnText, borderColor: 'rgba(21,23,28,0.12)' }}
                >
                  <Icon name={iconFor(l.href, l.icon)} size={20} />
                  <span className="break-words min-w-0">{text(l.label)}</span>
                </a>
              ))}
            </nav>
          )}

          {hasContact && (
            <section aria-labelledby="bio-contact" className="rounded-xl border p-4 mt-1" style={{ background: '#FFFFFF', color: '#15171C', borderColor: 'rgba(21,23,28,0.12)' }}>
              <h2 id="bio-contact" className="text-[15px] font-bold mt-0 mb-2">Холбоо барих</h2>
              <ul className="list-none m-0 p-0 flex flex-col gap-1 text-sm">
                {mobile && <li><a className="inline-flex items-center gap-2 min-h-11 font-semibold" href={`tel:${mobile}`}><Icon name="phone" size={16} />{c.personalPhone}</a></li>}
                {phone && <li><a className="inline-flex items-center gap-2 min-h-11 font-semibold" href={`tel:${phone}`}><Icon name="phone" size={16} />{c.phone} <span className="font-normal text-ink-2">(ажлын)</span></a></li>}
                {email && <li><a className="inline-flex items-center gap-2 min-h-11 font-semibold break-all" href={`mailto:${email}`}><Icon name="mail" size={16} />{email}</a></li>}
                {website && <li><a className="inline-flex items-center gap-2 min-h-11 font-semibold break-all" href={website} rel="noopener noreferrer"><Icon name="globe" size={16} />{website.replace(/^https?:\/\//, '').replace(/\/$/, '')}</a></li>}
                {address && (
                  <li>
                    <a className="inline-flex items-center gap-2 min-h-11 font-semibold" href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(address)}`} rel="noopener noreferrer">
                      <Icon name="pin" size={16} />{address}
                    </a>
                  </li>
                )}
              </ul>
            </section>
          )}
        </main>
        <footer className="text-center px-5 pt-2 pb-7 text-[13px]" style={{ color: bodyText }}>QR Код Үүсгэгчээр бүтээв</footer>
      </div>
    </div>
  );
}
