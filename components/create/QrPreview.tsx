import React, { useEffect, useRef, useState } from 'react';
import type { QrStyle } from '../../lib/apiTypes';
import { loadQrStyling, qrModuleCount, quietZonePx, stylingOptions } from '../../lib/qrRender';
import { errorCorrectionFor } from '../../shared/qr/payloads';

/**
 * Live QR drawn by the same library and options as the saved image, so what
 * the person sees is what gets printed.
 */
export function QrPreview({
  data,
  style,
  size,
  label,
  showQuiet = false,
  dimmed = false,
  className,
}: {
  data: string;
  style: QrStyle;
  size: number;
  /** Accessible name; omit for a decorative copy. */
  label?: string;
  showQuiet?: boolean;
  dimmed?: boolean;
  className?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [failed, setFailed] = useState(false);
  const { fgColor, bgColor, dotsStyle, cornersStyle, logoSrc, logoSize } = style;

  useEffect(() => {
    let cancelled = false;
    const host = ref.current;
    if (!host) return;
    loadQrStyling()
      .then((QRCodeStyling) => {
        if (cancelled) return;
        let opts;
        try {
          opts = stylingOptions({ data, style: { fgColor, bgColor, dotsStyle, cornersStyle, logoSrc, logoSize }, size, format: 'svg', type: 'svg' });
        } catch {
          host.replaceChildren();
          setFailed(true);
          return;
        }
        setFailed(false);
        host.replaceChildren();
        new QRCodeStyling(opts).append(host);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [data, size, fgColor, bgColor, dotsStyle, cornersStyle, logoSrc, logoSize]);

  const modules = qrModuleCount(data, errorCorrectionFor(!!logoSrc));
  const quietPct = modules ? (quietZonePx(size, modules) / size) * 100 : 0;

  return (
    <div
      className={`cq-qr ${className ?? ''}`}
      role={label ? 'img' : undefined}
      aria-label={label}
      aria-hidden={label ? undefined : true}
      style={{ opacity: dimmed ? 0.35 : 1, background: bgColor }}
    >
      <div ref={ref} />
      {failed && (
        <span className="cq-qr-fail" aria-hidden="true">
          ✕
        </span>
      )}
      {showQuiet && modules && <span aria-hidden="true" className="cq-quiet" style={{ inset: `${quietPct}%` }} />}
    </div>
  );
}
