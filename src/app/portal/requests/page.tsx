'use client';

import { Suspense, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { Plus, Clock, CheckCircle2, XCircle, ClipboardList } from 'lucide-react';
import OrderRequestForm from '@/components/OrderRequestForm';
import { formatDate, formatNumber } from '@/lib/format';
import { useT, useLocale, useErrorText } from '@/i18n/client';
import type { FamilyDisplay } from '@/lib/family-translations';
import { MAX_OPEN_REQUESTS } from '@/lib/order-requests-shared';
import SpecText from '@/components/catalog/SpecText';
import SampleRequests from '@/components/catalog/SampleRequests';
import { ONE_SIZE, type Spec } from '@/lib/catalog-families';

interface Req {
  id: string; kind: 'reorder' | 'quote' | 'deal_room'; status: 'open' | 'converted' | 'declined'; note: string | null; decline_reason: string | null;
  decided_at: string | null; created_at: string; items: { product_name: string; family_id?: string; sizes: { size: string; qty: number }[]; branding?: string | null; spec?: Partial<Spec> | null }[];
  source: { batch_number: string } | null; order: { batch_number: string } | null;
}

// The customer's reorders and quote requests, and what happened to each. "Request a quote" opens the same form empty.
function RequestsInner() {
  const sent = useSearchParams().get('sent') === '1';
  const t = useT(), locale = useLocale(), errText = useErrorText();
  const [display, setDisplay] = useState<Record<string, FamilyDisplay>>({});
  const [requests, setRequests] = useState<Req[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [quoting, setQuoting] = useState(false);

  useEffect(() => {
    (async () => {
      const res = await fetch('/api/portal/order-requests');
      const data = await res.json().catch(() => ({}));
      if (!res.ok) setError(errText(data.error, t('portal.requests.couldNotLoad')));
      setRequests(data.requests || []); setDisplay(data.display ?? {});
      setLoading(false);
    })();
  }, [t, errText]);

  const open = requests.filter((r) => r.status === 'open').length;

  return (
    <div className="space-y-8 max-w-3xl">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">{t('portal.requests.title')}</h1>
          <p className="text-slate-500">{t('portal.requests.subtitle')}</p>
        </div>
        {!quoting && (
          <button onClick={() => setQuoting(true)} disabled={open >= MAX_OPEN_REQUESTS} className="bg-rivix text-white px-5 py-2.5 rounded-xl font-bold text-sm shadow-lg shadow-rivix/30 hover:bg-rivix-dark transition-all inline-flex items-center justify-center gap-2 disabled:opacity-50">
            <Plus size={16} />{t('portal.requests.requestQuote')}
          </button>
        )}
      </div>
      {sent && <div className="bg-emerald-50 border border-emerald-100 text-emerald-700 text-sm font-semibold rounded-2xl px-4 py-3">{t('portal.requests.sent')}</div>}
      {open >= MAX_OPEN_REQUESTS && <p className="text-xs text-amber-700 bg-amber-50 border border-amber-100 rounded-xl px-3 py-2">{t('portal.requests.limit', { count: open })}</p>}
      {quoting && <OrderRequestForm kind="quote" onCancel={() => setQuoting(false)} />}
      {error && <p className="text-sm font-semibold text-red-500">{error}</p>}

      {!loading && !error && requests.length === 0 && !quoting && (
        <div className="bg-white rounded-3xl border border-slate-100 shadow-sm p-10 text-center space-y-3">
          <div className="mx-auto w-14 h-14 rounded-full bg-slate-50 flex items-center justify-center text-slate-300"><ClipboardList size={28} /></div>
          <p className="font-bold text-slate-900">{t('portal.requests.none')}</p>
          <p className="text-sm text-slate-500">{t('portal.requests.noneHint')}</p>
        </div>
      )}

      <div className="space-y-3">
        {requests.map((r) => (
          <div key={r.id} className="bg-white rounded-2xl border border-slate-100 shadow-sm p-4 sm:p-5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="font-bold text-slate-900">{r.kind === 'reorder' ? (r.source ? t('portal.requests.reorderOf', { batch: r.source.batch_number }) : t('portal.requests.reorder')) : r.kind === 'deal_room' ? t('portal.requests.dealRoom') : t('portal.requests.quote')}</p>
              <span className="text-[11px] text-slate-400">{t('portal.requests.sentOn', { date: formatDate(r.created_at, undefined, locale) })}</span>
            </div>
            <ul className="text-sm text-slate-600 space-y-0.5">
              {r.items.map((it, i) => (
                <li key={i}><span data-family-text>{(it.family_id && display[it.family_id]?.name) || it.product_name}</span>: <span translate="no">{it.sizes.map((s) => `${s.size === ONE_SIZE ? t('catalog.oneSize') : s.size} x${formatNumber(s.qty, locale)}`).join(', ')}</span>{it.spec ? <SpecText spec={it.spec} display={it.family_id ? display[it.family_id] : null} className="text-xs text-slate-500 pl-3" /> : null}</li>
              ))}
            </ul>
            {r.note && <p className="text-xs text-slate-500 whitespace-pre-line break-words">{t('portal.requests.yourNote')} <span translate="no">{r.note}</span></p>}
            {r.kind === 'quote' && r.status === 'open' && <p className="text-xs text-slate-400">{t('catalog.priceOnQuote')}</p>}
            {r.status === 'open' && <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700"><Clock size={14} />{t('portal.requests.waiting')}</p>}
            {r.status === 'converted' && (
              <p className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                <CheckCircle2 size={14} />{t('portal.requests.turnedInto')}{' '}
                {r.order ? <Link href={`/portal/orders/${r.order.batch_number}`} className="underline" translate="no">{r.order.batch_number}</Link> : t('portal.requests.removed')}
              </p>
            )}
            {r.status === 'declined' && <p className="inline-flex items-start gap-1.5 text-xs font-semibold text-red-600"><XCircle size={14} className="shrink-0 mt-px" />{r.decided_at ? t('portal.requests.declinedOn', { date: formatDate(r.decided_at, undefined, locale) }) : t('portal.requests.declined')}{r.decline_reason ? <>: <span translate="no">{r.decline_reason}</span></> : null}</p>}
          </div>
        ))}
      </div>
      <SampleRequests endpoint="/api/portal/sample-requests" canDecide={false} title={t('catalog.samples.yourTitle')} />
    </div>
  );
}

export default function PortalRequestsPage() {
  return <Suspense><RequestsInner /></Suspense>;
}
