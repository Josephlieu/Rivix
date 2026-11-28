'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { useLocale, useT } from '@/i18n/client';
import LocalDate from '@/components/LocalDate';
import { sapi } from '@/components/supplier/ui';
import type { MessageKey } from '@/i18n/translate';

type Row = { id: string; number: string; title: string; quantity: number; unit: string; closesAt: string; outcome: string; myBid: { revision: number } | null };
// The supplier's RFQs (2026-11-27): only those they are invited to. Never how many others were invited or bid.
export default function SupplierHome() {
  const t = useT();
  useLocale();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { sapi<{ rfqs: Row[] }>('/api/supplier/rfqs').then((r) => { if (r.ok) setRows(r.data.rfqs); else { setError(t(`supplier.errors.${r.code}` as MessageKey)); setRows([]); } }); }, [t]);
  return (
    <div className="space-y-5">
      <h1 className="text-2xl font-bold text-slate-900">{t('supplier.dashboard.title')}</h1>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {rows === null && <p className="text-sm text-slate-400">{t('supplier.loading')}</p>}
      {rows !== null && !rows.length && !error && <p className="text-sm text-slate-500">{t('supplier.dashboard.empty')}</p>}
      <div className="space-y-3">
        {(rows ?? []).map((r) => (
          <Link key={r.id} href={`/supplier/rfqs/${r.id}`} className="block bg-white rounded-2xl border border-slate-100 shadow-sm p-4 hover:border-rivix/30" data-testid="supplier-rfq">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-slate-900"><span translate="no">{r.number}</span> · <span translate="no">{r.title}</span></p>
              <span className={`text-xs font-bold ${r.outcome === 'open' ? 'text-emerald-700' : r.outcome === 'awarded' ? 'text-rivix' : 'text-slate-500'}`}>{t(`supplier.outcome.${r.outcome}` as MessageKey)}</span>
            </div>
            <p className="text-sm text-slate-500">{t('supplier.dashboard.quantity')}: {r.quantity} × {t(`supplier.unit.${r.unit}` as MessageKey)} · {t('supplier.dashboard.closes')}: <LocalDate value={r.closesAt} time /></p>
            <p className="text-xs text-slate-400">{r.myBid && r.myBid.revision > 0 ? t('supplier.dashboard.myBid', { revision: r.myBid.revision }) : t('supplier.dashboard.noBid')}</p>
          </Link>
        ))}
      </div>
    </div>
  );
}
