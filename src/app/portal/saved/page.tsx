'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { Heart } from 'lucide-react';
import type { FamilyView } from '@/lib/catalog-public';
import type { FamilyDisplay } from '@/lib/family-translations';
import { useT, useErrorText } from '@/i18n/client';

// The customer's saved list (2026-11-26): their own saved families that are still published.
export default function SavedPage() {
  const t = useT(), errText = useErrorText();
  const [display, setDisplay] = useState<Record<string, FamilyDisplay>>({});
  const [rows, setRows] = useState<FamilyView[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(async () => {
    const r = await fetch('/api/portal/saved'); const d = await r.json().catch(() => ({}));
    if (!r.ok) { setError(errText(d.error, t('portal.saved.couldNotLoad'))); setRows([]); return; }
    setRows(d.families || []); setDisplay(d.display ?? {});
  }, [t, errText]);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-6 max-w-4xl">
      <div>
        <h1 className="text-2xl font-bold text-slate-900">{t('portal.saved.title')}</h1>
        <p className="text-slate-500">{t('portal.saved.subtitle', { price: t('catalog.priceOnQuote') })}</p>
      </div>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {rows === null && <p className="text-sm text-slate-400">{t('portal.common.loading')}</p>}
      {rows !== null && !rows.length && !error && <p className="text-sm text-slate-500">{t('portal.saved.empty')} <Link className="text-rivix font-semibold" href="/portal/browse">{t('catalog.browse.title')}</Link>.</p>}
      <div className="space-y-2">
        {(rows ?? []).map((f) => (
          <div key={f.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 flex items-center justify-between gap-3">
            <Link href={`/portal/browse/${f.id}`} className="font-bold text-slate-900"><span data-family-text>{display[f.id]?.name ?? f.name}</span> <span translate="no" className="text-xs font-semibold text-slate-400">{f.code}</span> <span className="block text-xs font-normal text-slate-500">{display[f.id]?.categoryLabel ?? f.categoryLabel}</span></Link>
            <button onClick={async () => { const r = await fetch(`/api/portal/saved/${f.id}`, { method: 'DELETE' }); if (r.ok) load(); else setError(t('portal.saved.couldNotRemove')); }} className="px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 border border-slate-200 inline-flex items-center gap-1"><Heart size={14} className="fill-rivix text-rivix" />{t('portal.saved.remove')}</button>
          </div>
        ))}
      </div>
    </div>
  );
}
