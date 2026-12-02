'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

// A sent Deal Room build, for its rep or an admin (2026-12-01). English (staff side). What the customer built and the
// indicative estimate exactly as they saw it, plus the contact details they typed (plain text). Never a minimum price,
// supplier or cost (the route sends none).
type B = {
  id: string; headcount: number; currency: string; sent_at: string; industry_key: string | null; marketing_opt_in: boolean;
  contact_name: string; contact_title: string | null; company: string | null; email: string; phone: string | null; renewal_date: string | null; notes: string | null; locale: string | null;
  lines: Array<{ family_id: string; per_person: number }>; program: Record<string, unknown>;
  estimate: { total: string; range: { low: string; high: string }; discount: { combined_pct: string }; lines: Array<{ family_id: string; units: number; price_on_quote: boolean; unit_price: string | null; line_total: string | null }>; options: { embroidery: { logos: number; charge: string; free: boolean }; name_tags: { charge: string }; fit_kit: { charge: string } }; shipping: string };
  customer: { company_name: string; customer_code: string } | null;
};
export default function DealBuildView({ id, back }: { id: string; back: string }) {
  const [b, setB] = useState<B | null>(null);
  const [fams, setFams] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    fetch(`/api/deal-room/builds/${id}`).then(async (r) => {
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setError(d.error ?? 'Not found'); return; }
      setB(d.build); setFams(Object.fromEntries((d.families as Array<{ id: string; code: string; name: string }>).map((f) => [f.id, `${f.name} (${f.code})`])));
    });
  }, [id]);
  if (error) return <p className="text-sm text-slate-500">{error}</p>;
  if (!b) return <p className="text-sm text-slate-400">Loading…</p>;
  const m = (v: string | null) => (v === null ? '–' : new Intl.NumberFormat('en-CA', { style: 'currency', currency: b.currency }).format(Number(v)));
  const p = b.program as { province?: string; sites?: number; term?: string; timeline?: string; logos?: number; name_tags?: boolean; colour?: string; fit_kit?: boolean };
  return (
    <div className="max-w-4xl mx-auto space-y-5" data-testid="deal-build-view">
      <Link href={back} className="text-sm font-bold text-rivix hover:underline">← Requests</Link>
      <div className="bg-white rounded-2xl border border-slate-100 p-5 space-y-1">
        <h1 className="text-xl font-black text-slate-900">Deal Room build · {b.customer?.company_name} <span className="text-sm text-slate-400">{b.customer?.customer_code}</span></h1>
        <p className="text-sm text-slate-500">Sent {new Date(b.sent_at).toLocaleString('en-CA')} · {b.headcount.toLocaleString('en-CA')} people{b.industry_key ? ` · ${b.industry_key}` : ''}{b.locale ? ` · page in ${b.locale}` : ''}</p>
      </div>
      <div className="bg-white rounded-2xl border border-slate-100 p-5 space-y-2">
        <h2 className="font-bold text-slate-900">Products (indicative, as the customer saw it)</h2>
        <ul className="text-sm space-y-1">{b.estimate.lines.map((l) => <li key={l.family_id} className="flex justify-between gap-2" data-testid="deal-build-line"><span translate="no">{fams[l.family_id] ?? l.family_id} · {l.units.toLocaleString('en-CA')} units{l.unit_price ? ` · ${m(l.unit_price)} each` : ''}</span><span className="font-semibold">{l.price_on_quote ? 'Price on quote' : m(l.line_total)}</span></li>)}</ul>
        <p className="text-sm">Embroidery: {p.logos ?? 0} logo(s) {b.estimate.options.embroidery.free ? '(free by promise)' : m(b.estimate.options.embroidery.charge)} · Name tags: {p.name_tags ? m(b.estimate.options.name_tags.charge) : 'no'} · Fit kit: {p.fit_kit ? m(b.estimate.options.fit_kit.charge) : 'no'}</p>
        <p className="text-lg font-black" data-testid="deal-build-total">Indicative {b.currency} {m(b.estimate.total)} <span className="text-sm font-normal text-slate-500">(likely {m(b.estimate.range.low)} to {m(b.estimate.range.high)}; discount {b.estimate.discount.combined_pct}%; shipping {b.estimate.shipping === 'free' ? 'free (promise)' : 'quoted separately'})</span></p>
        <p className="text-xs text-slate-500">Program: {p.term ?? 'one_time'} · province {p.province ?? '–'} · {p.sites ?? 1} site(s) · timeline {p.timeline ?? '–'} · colour <span translate="no">{p.colour ?? '–'}</span></p>
      </div>
      <div className="bg-white rounded-2xl border border-slate-100 p-5 space-y-1" data-testid="deal-build-contact">
        <h2 className="font-bold text-slate-900">Contact (as typed)</h2>
        <p className="text-sm" translate="no">{b.contact_name}{b.contact_title ? `, ${b.contact_title}` : ''}{b.company ? ` · ${b.company}` : ''}</p>
        <p className="text-sm" translate="no">{b.email}{b.phone ? ` · ${b.phone}` : ''}</p>
        <p className="text-sm">Renewal date: {b.renewal_date ?? '–'} · Marketing emails: {b.marketing_opt_in ? 'yes (consent recorded)' : 'no'}</p>
        {b.notes && <p className="text-sm whitespace-pre-line bg-slate-50 rounded-xl px-3 py-2" translate="no">{b.notes}</p>}
      </div>
    </div>
  );
}
