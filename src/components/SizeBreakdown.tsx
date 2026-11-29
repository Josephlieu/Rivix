'use client';
import type { SizeQty } from '@/lib/sizes';
import { useT, useLocale } from '@/i18n/client';
import { formatNumber } from '@/lib/format';

// Read-only display of an item's sizes. Older orders only have the free-text
// `sizing`, so that's shown when there's no structured breakdown.
export default function SizeBreakdown({ sizes, fallbackText }: { sizes?: SizeQty[] | null; fallbackText?: string | null }) {
  const t = useT(), locale = useLocale();
  if (sizes && sizes.length > 0) {
    return (
      <div className="flex flex-wrap gap-2 pt-1">
        {sizes.map((s) => (
          <span key={s.size} className="inline-flex items-center gap-1.5 bg-slate-50 rounded-lg px-2.5 py-1 text-xs">
            <span translate="no" className="font-black text-slate-500 uppercase">{s.size}</span>
            <span className="font-bold text-slate-900">{formatNumber(s.qty, locale)}</span>
          </span>
        ))}
      </div>
    );
  }
  if (!fallbackText) return null;
  const [before, after] = t('portal.order.sizing', { text: '\u0000' }).split('\u0000');
  return <p className="text-slate-500">{before}<span translate="no">{fallbackText}</span>{after}</p>;
}
