import React, { useEffect, useState } from 'react';
import { useParams } from 'react-router-dom';
import {
  MENU_LANG_LABELS, formatPrice, localizedText, pickMenuLang, sanitizeMenu, type MenuLang,
} from '../../shared/qr/menu';
import { normalizePhone } from '../../shared/qr/payloads';
import { usePublicQr } from './usePublicQr';
import { PublicError, PublicLoading, useTitle } from './PublicBits';
import { hex, readable } from './colors';
import { PAPER, useTheme } from '../../lib/theme';

/** The page's own words, in each menu language. */
const UI: Record<MenuLang, { soldOut: string; hours: string; address: string; call: string; language: string; sections: string; empty: string }> = {
  mn: { soldOut: 'Дууссан', hours: 'Цагийн хуваарь', address: 'Хаяг', call: 'Залгах', language: 'Хэл', sections: 'Ангилал', empty: 'Цэс хоосон байна.' },
  en: { soldOut: 'Sold out', hours: 'Opening hours', address: 'Address', call: 'Call', language: 'Language', sections: 'Sections', empty: 'The menu is empty.' },
  zh: { soldOut: '已售完', hours: '营业时间', address: '地址', call: '致电', language: '语言', sections: '分类', empty: '菜单为空。' },
  ru: { soldOut: 'Нет в наличии', hours: 'Часы работы', address: 'Адрес', call: 'Позвонить', language: 'Язык', sections: 'Разделы', empty: 'Меню пустое.' },
};

export default function MenuPage() {
  const { id } = useParams<{ id: string }>();
  const { qr, error, loading, retry } = usePublicQr(id, ['menu']);
  const menu = sanitizeMenu(qr?.content);
  const [lang, setLang] = useState<MenuLang | null>(null);
  const mode = useTheme().theme;
  useTitle(menu.name || qr?.title);

  useEffect(() => {
    if (qr && !lang) setLang(pickMenuLang(typeof navigator !== 'undefined' ? navigator.languages : undefined, menu.languages));
  }, [qr, lang, menu.languages]);

  if (error) return <PublicError text={error} retry={retry} />;
  if (loading || !qr || !lang) return <PublicLoading />;

  const ui = UI[lang];
  const theme = hex(menu.theme_color, '#B4442C');
  const onTheme = readable('#FFFFFF', theme);
  const intro = localizedText(menu.intro, lang);
  const phone = menu.phone ? normalizePhone(menu.phone) : null;
  const sections = menu.sections.filter((s) => s.items.length);

  return (
    <div lang={lang === 'zh' ? 'zh-Hans' : lang} className="min-h-screen flex flex-col bg-paper">
      <header style={{ background: theme, color: onTheme }} className="px-5 pt-8 pb-6">
        <div className="max-w-[640px] mx-auto flex flex-col gap-3">
          <h1 className="text-[26px] font-bold leading-tight m-0 break-words">{menu.name || qr.title}</h1>
          {intro && <p className="m-0 whitespace-pre-line break-words opacity-95">{intro}</p>}
          {menu.languages.length > 1 && (
            <div role="group" aria-label={ui.language} className="flex flex-wrap gap-2">
              {menu.languages.map((l) => (
                <button
                  key={l}
                  type="button"
                  lang={l === 'zh' ? 'zh-Hans' : l}
                  aria-pressed={l === lang}
                  onClick={() => setLang(l)}
                  className="min-h-10 px-3 rounded-full text-[14px] font-semibold border"
                  style={l === lang ? { background: onTheme, color: theme, borderColor: onTheme } : { background: 'transparent', color: onTheme, borderColor: onTheme }}
                >
                  {MENU_LANG_LABELS[l]}
                </button>
              ))}
            </div>
          )}
        </div>
      </header>

      {sections.length > 1 && (
        <SectionNav label={ui.sections} theme={theme} onTheme={onTheme} items={sections.map((s) => ({ id: s.id, name: localizedText(s.name, lang) }))} />
      )}

      <main id="main" className="flex-1 w-full max-w-[640px] mx-auto px-4 py-6 box-border flex flex-col gap-8">
        {!sections.length && <p className="text-ink-2 m-0">{ui.empty}</p>}
        {sections.map((s) => (
          <section key={s.id} id={`sec-${s.id}`} aria-labelledby={`sec-${s.id}-h`} className="scroll-mt-16 flex flex-col gap-3">
            <h2 id={`sec-${s.id}-h`} className="text-[20px] font-bold m-0" style={{ color: readable(theme, PAPER[mode], 3) }}>
              {localizedText(s.name, lang)}
            </h2>
            <ul className="m-0 p-0 list-none flex flex-col gap-3">
              {s.items.map((it) => {
                const description = localizedText(it.description, lang);
                return (
                  <li key={it.id} className={`card p-4 flex gap-3 items-start ${it.sold_out ? 'bg-paper' : ''}`}>
                    {it.image_url && (
                      <img src={it.image_url} alt="" loading="lazy" decoding="async" width={84} height={84} className={`w-[84px] h-[84px] rounded-lg object-cover flex-none ${it.sold_out ? 'grayscale opacity-60' : ''}`} />
                    )}
                    <div className="flex-1 min-w-0 flex flex-col gap-1">
                      <div className="flex gap-3 items-baseline justify-between">
                        <h3 className="text-[17px] font-semibold m-0 break-words">{localizedText(it.name, lang)}</h3>
                        {typeof it.price === 'number' && <span className={`font-bold whitespace-nowrap ${it.sold_out ? 'line-through text-ink-2' : ''}`}>{formatPrice(it.price)}</span>}
                      </div>
                      {description && <p className="m-0 text-[14px] text-ink-2 whitespace-pre-line break-words">{description}</p>}
                      {it.sold_out && <span className="chip chip-bad self-start">{ui.soldOut}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}

        {(menu.hours || menu.address || phone) && (
          <dl className="card p-4 m-0 flex flex-col gap-3">
            {menu.hours && (
              <div>
                <dt className="text-[13px] font-semibold text-ink-2">{ui.hours}</dt>
                <dd className="m-0 break-words">{menu.hours}</dd>
              </div>
            )}
            {menu.address && (
              <div>
                <dt className="text-[13px] font-semibold text-ink-2">{ui.address}</dt>
                <dd className="m-0 break-words">{menu.address}</dd>
              </div>
            )}
            {phone && (
              <a className="btn btn-p min-h-12" href={`tel:${phone}`}>
                {ui.call}: {menu.phone}
              </a>
            )}
          </dl>
        )}
      </main>
      <footer className="text-center text-[13px] text-muted px-5 pb-7">QR Код Үүсгэгчээр бүтээв</footer>
    </div>
  );
}

/**
 * Sticky chips for the menu's sections. The chip of the section being read
 * is highlighted and kept in view, so a long menu always shows where you are.
 */
function SectionNav({ label, items, theme, onTheme }: { label: string; items: { id: string; name: string }[]; theme: string; onTheme: string }) {
  const [active, setActive] = useState(items[0]?.id ?? '');
  const navRef = React.useRef<HTMLElement>(null);
  const key = items.map((i) => i.id).join('|');

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined') return;
    const seen = new Map<string, boolean>();
    const obs = new IntersectionObserver(
      (entries) => {
        entries.forEach((e) => seen.set(e.target.id.slice(4), e.isIntersecting));
        const first = items.find((i) => seen.get(i.id));
        if (first) setActive(first.id);
      },
      { rootMargin: '-64px 0px -55% 0px' },
    );
    items.forEach((i) => {
      const el = document.getElementById(`sec-${i.id}`);
      if (el) obs.observe(el);
    });
    return () => obs.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  useEffect(() => {
    const chip = navRef.current?.querySelector<HTMLElement>(`[data-sec="${CSS.escape(active)}"]`);
    const nav = navRef.current;
    if (!chip || !nav) return;
    const left = chip.offsetLeft - nav.clientWidth / 2 + chip.offsetWidth / 2;
    nav.scrollTo?.({ left: Math.max(0, left), behavior: 'smooth' });
  }, [active]);

  return (
    <nav ref={navRef} aria-label={label} className="sticky top-0 z-10 bg-surface border-b border-line overflow-x-auto">
      <ul className="max-w-[640px] mx-auto flex gap-2 px-4 py-2 m-0 list-none whitespace-nowrap">
        {items.map((s) => {
          const on = s.id === active;
          return (
            <li key={s.id}>
              <a
                href={`#sec-${s.id}`}
                data-sec={s.id}
                aria-current={on ? 'location' : undefined}
                onClick={() => setActive(s.id)}
                className="inline-flex min-h-10 items-center px-3 rounded-full text-[14px] font-semibold no-underline"
                style={on ? { background: theme, color: onTheme } : { background: 'var(--color-paper)', color: 'var(--color-ink)' }}
              >
                {s.name}
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
