'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader2, Minus, Plus, Send, ShoppingCart } from 'lucide-react';
import { useLocale, useT } from '@/i18n/client';
import type { MessageKey } from '@/i18n/translate';
import type { FamilyDisplay } from '@/lib/family-translations';

// The Deal Room (2026-12-01, approved): a customer builds a uniform program and sees an INDICATIVE estimate, calculated
// by the server in code from admin-approved prices and rules (this page never calculates a price and never receives a
// minimum price, supplier or cost). Every change is saved to the customer's draft build and the estimate comes back.
// "Send this build" files it with the customer's rep; "Add to my quote cart" copies it to the quote cart.
type Fam = { id: string; code: string; name: string; imageIds: string[]; standards: string[]; from_price: string | null; industries: Array<{ key: string; sort: number }>; typicalColours: string[] };
type Line = { family_id: string; per_person: number };
type Program = { province: string | null; sites: number; term: 'one_time' | 'annual' | 'multi_year'; timeline: string | null; logos: number; name_tags: boolean; colour: string | null; fit_kit: boolean };
type Build = { industry_key: string | null; headcount: number; lines: Line[]; program: Program };
type ELine = { family_id: string; units: number; price_on_quote: boolean; from_price: string | null; unit_price: string | null; line_total: string | null };
type Estimate = {
  currency: string; total_units: number; discount: { tier_pct: string; term_pct: string; combined_pct: string };
  tier: { current: { min: number; pct: string } | null; next: { min: number; pct: string; more_needed: number } | null; basis: 'people' | 'units' };
  lines: ELine[]; options: { embroidery: { logos: number; charge: string; free: boolean }; name_tags: { charge: string }; fit_kit: { charge: string } };
  total: string; range: { low: string; high: string }; promises: Array<{ kind: string; min_units?: number; province?: string }>; shipping: 'free' | 'quoted_separately'; priced_lines: number;
};
type Rules = { basis: 'people' | 'units'; tiers: Array<{ min: number; pct: string }>; options: { max_logos: number } };
type Data = { currency: string; catalog: { industries: Array<{ key: string; name: string }>; families: Fam[]; displays: Record<string, FamilyDisplay> }; build: Build & Record<string, unknown>; estimate: Estimate | null; rules: Rules | null; handler: 'rep' | 'team' };
const PROVINCES = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT'] as const;
const TIMELINES: Array<[string, MessageKey]> = [['asap', 'dealRoom.timelineAsap'], ['1_3_months', 'dealRoom.timeline1to3'], ['3_6_months', 'dealRoom.timeline3to6'], ['over_6_months', 'dealRoom.timelineOver6']];
const TERMS: Array<[Program['term'], MessageKey]> = [['one_time', 'dealRoom.termOneTime'], ['annual', 'dealRoom.termAnnual'], ['multi_year', 'dealRoom.termMultiYear']];
const input = 'w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-rivix/20';

export default function DealRoom() {
  const t = useT(), locale = useLocale();
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [build, setBuild] = useState<Build | null>(null);
  const [est, setEst] = useState<Estimate | null>(null);
  const [tab, setTab] = useState<string>('all');
  const [saving, setSaving] = useState(false);
  const [sendOpen, setSendOpen] = useState(false);
  const [sent, setSent] = useState<string | null>(null);
  const [quoteMsg, setQuoteMsg] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const money = useCallback((v: string | null) => (v === null ? '–' : new Intl.NumberFormat(locale, { style: 'currency', currency: data?.currency ?? 'CAD' }).format(Number(v))), [locale, data?.currency]);
  useEffect(() => {
    fetch('/api/deal-room').then(async (r) => {
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setError(d.code === 'not_live' ? t('dealRoom.notLive') : t('dealRoom.error')); return; }
      setData(d); setEst(d.estimate);
      const b = d.build as Build; setBuild({ industry_key: b.industry_key, headcount: b.headcount, lines: b.lines ?? [], program: b.program });
      if (b.industry_key && d.catalog.industries.some((i: { key: string }) => i.key === b.industry_key)) setTab(b.industry_key);
    });
  }, [t]);
  const save = (next: Build) => {
    setBuild(next);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(async () => {
      setSaving(true);
      const r = await fetch('/api/deal-room', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(next) });
      const d = await r.json().catch(() => ({}));
      setSaving(false);
      if (r.ok) { setEst(d.estimate); setError(null); } else setError(d.error ?? t('dealRoom.error'));
    }, 350);
  };
  if (error && !data) return <p className="text-sm text-slate-500" data-testid="dr-not-live">{error}</p>;
  if (!data || !build) return <p className="text-sm text-slate-400">{t('dealRoom.loading')}</p>;
  const fams = data.catalog.families;
  const shown = tab === 'all' ? fams : fams.filter((f) => f.industries.some((i) => i.key === tab)).sort((a, b) => (a.industries.find((i) => i.key === tab)!.sort - b.industries.find((i) => i.key === tab)!.sort));
  const name = (f: { id: string; name: string }) => data.catalog.displays[f.id]?.name ?? f.name;
  const inBuild = (id: string) => build.lines.find((l) => l.family_id === id);
  const setLine = (id: string, per: number | null) => save({ ...build, lines: per === null ? build.lines.filter((l) => l.family_id !== id) : inBuild(id) ? build.lines.map((l) => (l.family_id === id ? { ...l, per_person: per } : l)) : [...build.lines, { family_id: id, per_person: per }] });
  const setProg = (p: Partial<Program>) => save({ ...build, program: { ...build.program, ...p } });
  const basis = (b: 'people' | 'units') => t(b === 'people' ? 'dealRoom.basisPeople' : 'dealRoom.basisUnits');
  const onQuote = est?.lines.filter((l) => l.price_on_quote).map((l) => name(fams.find((f) => f.id === l.family_id) ?? { id: l.family_id, name: '' })) ?? [];
  const toQuote = async () => {
    const r = await fetch('/api/deal-room/to-quote', { method: 'POST' }); const d = await r.json().catch(() => ({}));
    setQuoteMsg(r.ok ? t('dealRoom.toQuoteDone') : d.error ?? t('dealRoom.error'));
  };
  return (
    <div className="max-w-6xl mx-auto space-y-6" data-testid="deal-room">
      <div>
        <h1 className="text-2xl font-black text-slate-900">{t('dealRoom.title')}</h1>
        <p className="text-sm text-slate-500">{t('dealRoom.intro')}</p>
      </div>

      <div className="flex flex-wrap gap-2" role="tablist" aria-label={t('dealRoom.industry')}>
        {[{ key: 'all', name: t('dealRoom.all') }, ...data.catalog.industries].map((i) => (
          <button key={i.key} role="tab" aria-selected={tab === i.key} data-testid="dr-industry-tab" data-key={i.key}
            onClick={() => { setTab(i.key); save({ ...build, industry_key: i.key === 'all' ? null : i.key }); }}
            className={`px-3 py-1.5 rounded-xl text-sm font-bold border ${tab === i.key ? 'bg-slate-950 text-white border-slate-950' : 'bg-white text-slate-600 border-slate-200'}`}>{i.name}</button>
        ))}
      </div>

      <div className="bg-white rounded-2xl border border-slate-100 p-5 space-y-2">
        <label className="text-sm font-bold text-slate-900 flex flex-wrap items-center justify-between gap-2">
          <span>{t('dealRoom.headcount')}</span>
          <span data-testid="dr-headcount-value">{t('dealRoom.headcountValue', { count: build.headcount.toLocaleString(locale) })}</span>
        </label>
        <input type="range" min={10} max={2000} step={10} value={Math.min(build.headcount, 2000)} onChange={(e) => save({ ...build, headcount: Number(e.target.value) })} className="w-full accent-rivix" data-testid="dr-headcount" aria-label={t('dealRoom.headcount')} />
        <div className="flex items-center gap-2 text-xs text-slate-500"><span>10</span><span className="flex-1" /><span>2,000+</span>
          <label className="flex items-center gap-1">{t('dealRoom.headcountExact')}<input type="number" min={1} max={100000} value={build.headcount} onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 1 && n <= 100000) save({ ...build, headcount: n }); }} className="w-24 px-2 py-1 border border-slate-200 rounded-lg" data-testid="dr-headcount-exact" /></label>
        </div>
        {data.rules && data.rules.tiers.length > 0 && <p className="text-xs text-slate-500" data-testid="dr-tiers">{t('dealRoom.tiers')}: {data.rules.tiers.map((x) => `${x.min.toLocaleString(locale)}+ ${basis(data.rules!.basis)}: ${x.pct}%`).join(' · ')}</p>}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <div className="lg:col-span-2 grid sm:grid-cols-2 gap-4">
          {shown.map((f) => {
            const l = inBuild(f.id);
            return (
              <div key={f.id} className={`bg-white rounded-2xl border p-4 space-y-2 ${l ? 'border-rivix' : 'border-slate-100'}`} data-testid="dr-family-card" data-code={f.code}>
                <div className="aspect-[4/3] bg-slate-50 rounded-xl overflow-hidden">{f.imageIds[0] ? (
                  // eslint-disable-next-line @next/next/no-img-element -- our own image route, as the catalogue
                  <img src={`/api/catalog/images/${f.imageIds[0]}`} alt={name(f)} className="w-full h-full object-cover" />) : null}</div>
                <p className="font-bold text-slate-900" data-family-text>{name(f)}</p>
                <p className="text-sm font-semibold text-slate-700" data-testid="dr-from">{f.from_price ? t('dealRoom.from', { price: money(f.from_price) }) : t('dealRoom.priceOnQuote')}</p>
                <p className="text-xs text-slate-500" data-testid="dr-badge">{f.standards.length ? f.standards.map((s) => t('certification.availableCertified', { standard: s })).join(' · ') : t('certification.askRep')}</p>
                <div className="flex items-center gap-2">
                  <span className="text-xs text-slate-500">{t('dealRoom.perPerson')}</span>
                  <button aria-label="-" className="p-1 rounded-lg border border-slate-200" disabled={!l} onClick={() => l && setLine(f.id, l.per_person > 1 ? l.per_person - 1 : null)}><Minus size={14} /></button>
                  <span className="w-6 text-center text-sm font-bold" data-testid="dr-per-person">{l?.per_person ?? 0}</span>
                  <button aria-label="+" className="p-1 rounded-lg border border-slate-200" data-testid="dr-add" onClick={() => setLine(f.id, Math.min(50, (l?.per_person ?? 0) + 1))}><Plus size={14} /></button>
                  {l && <button className="ml-auto text-xs font-bold text-slate-500 hover:text-red-600" onClick={() => setLine(f.id, null)}>{t('dealRoom.remove')}</button>}
                </div>
              </div>
            );
          })}
        </div>

        <aside className="space-y-4">
          <div className="bg-white rounded-2xl border border-slate-100 p-5 space-y-3 sticky top-4" data-testid="dr-summary">
            <div className="flex items-center justify-between"><h2 className="font-bold text-slate-900">{t('dealRoom.inBuild')}</h2>{saving ? <Loader2 size={14} className="animate-spin text-slate-400" /> : <Check size={14} className="text-emerald-600" aria-label={t('dealRoom.saved')} />}</div>
            {!build.lines.length || !est ? <p className="text-sm text-slate-400">{t('dealRoom.empty')}</p> : (
              <>
                <ul className="text-sm space-y-1">{est.lines.map((x) => (
                  <li key={x.family_id} className="flex justify-between gap-2"><span>{name(fams.find((f) => f.id === x.family_id) ?? { id: x.family_id, name: '' })} · {t('dealRoom.units', { units: x.units.toLocaleString(locale) })}{x.unit_price && <span className="text-slate-400"> · {t('dealRoom.unitPrice', { price: money(x.unit_price) })}</span>}</span><span className="font-semibold">{x.price_on_quote ? t('dealRoom.priceOnQuote') : money(x.line_total)}</span></li>
                ))}</ul>
                {est.options.embroidery.logos > 0 && <p className="text-xs text-slate-600">{est.options.embroidery.free ? t('dealRoom.embroideryFree', { min: (est.promises.find((p) => p.kind === 'free_embroidery')?.min_units ?? 0).toLocaleString(locale) }) : t('dealRoom.embroidery', { charge: money(est.options.embroidery.charge) })}</p>}
                {build.program.name_tags && <p className="text-xs text-slate-600">{t('dealRoom.nameTagsCharge', { charge: money(est.options.name_tags.charge) })}</p>}
                {build.program.fit_kit && <p className="text-xs text-slate-600">{t('dealRoom.fitKitCharge', { charge: money(est.options.fit_kit.charge) })}</p>}
                <div className="border-t border-slate-100 pt-2">
                  <p className="text-xs text-slate-500">{t('dealRoom.total')}</p>
                  <p className="text-2xl font-black text-slate-900" data-testid="dr-total">{money(est.total)}</p>
                  <p className="text-xs text-slate-600" data-testid="dr-range">{t('dealRoom.range', { low: money(est.range.low), high: money(est.range.high) })}</p>
                  {Number(est.discount.combined_pct) > 0 && <p className="text-xs text-slate-600">{t('dealRoom.discount', { pct: est.discount.combined_pct })}</p>}
                  {est.tier.current && <p className="text-xs text-emerald-700" data-testid="dr-tier">{t('dealRoom.tierReached', { min: est.tier.current.min.toLocaleString(locale), basis: basis(est.tier.basis), pct: est.tier.current.pct })}</p>}
                  {est.tier.next && <p className="text-xs text-slate-500" data-testid="dr-tier-next">{t('dealRoom.tierNext', { more: est.tier.next.more_needed.toLocaleString(locale), basis: basis(est.tier.basis), pct: est.tier.next.pct })}</p>}
                  <p className="text-xs text-slate-600">{est.shipping === 'free' ? t('dealRoom.shippingFree', { province: t(`dealRoom.prov${est.promises.find((p) => p.kind === 'free_shipping')?.province}` as MessageKey) }) : t('dealRoom.shippingQuoted')}</p>
                  {onQuote.length > 0 && <p className="text-xs text-slate-500">{t('dealRoom.onQuoteLines', { names: onQuote.join(', ') })}</p>}
                  <p className="text-[11px] text-slate-400 mt-2" data-testid="dr-label">{t('dealRoom.label', { currency: est.currency })}</p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={() => { setSendOpen(true); setSent(null); }} className="px-4 py-2 rounded-xl bg-rivix text-white text-sm font-bold inline-flex items-center gap-1.5" data-testid="dr-send-open"><Send size={14} />{t('dealRoom.send')}</button>
                  <button onClick={toQuote} className="px-4 py-2 rounded-xl border border-slate-200 text-slate-700 text-sm font-bold inline-flex items-center gap-1.5" data-testid="dr-to-quote"><ShoppingCart size={14} />{t('dealRoom.toQuote')}</button>
                </div>
                {quoteMsg && <p className="text-xs text-slate-600" data-testid="dr-quote-msg">{quoteMsg}</p>}
              </>
            )}
            {error && <p className="text-xs font-semibold text-red-600" role="alert">{error}</p>}
          </div>

          <div className="bg-white rounded-2xl border border-slate-100 p-5 space-y-3" data-testid="dr-program">
            <h2 className="font-bold text-slate-900">{t('dealRoom.program')}</h2>
            <label className="block text-xs text-slate-600 space-y-1">{t('dealRoom.province')}<select className={input} value={build.program.province ?? ''} onChange={(e) => setProg({ province: e.target.value || null })} data-testid="dr-province"><option value="">{t('dealRoom.choose')}</option>{PROVINCES.map((p) => <option key={p} value={p}>{t(`dealRoom.prov${p}` as MessageKey)}</option>)}</select></label>
            <label className="block text-xs text-slate-600 space-y-1">{t('dealRoom.sites')}<input type="number" min={1} max={500} className={input} value={build.program.sites} onChange={(e) => { const n = Math.round(Number(e.target.value)); if (n >= 1 && n <= 500) setProg({ sites: n }); }} /></label>
            <label className="block text-xs text-slate-600 space-y-1">{t('dealRoom.term')}<select className={input} value={build.program.term} onChange={(e) => setProg({ term: e.target.value as Program['term'] })} data-testid="dr-term">{TERMS.map(([k, key]) => <option key={k} value={k}>{t(key)}</option>)}</select></label>
            <label className="block text-xs text-slate-600 space-y-1">{t('dealRoom.timeline')}<select className={input} value={build.program.timeline ?? ''} onChange={(e) => setProg({ timeline: e.target.value || null })}><option value="">{t('dealRoom.choose')}</option>{TIMELINES.map(([k, key]) => <option key={k} value={k}>{t(key)}</option>)}</select></label>
            {(data.rules?.options.max_logos ?? 0) > 0 && <label className="block text-xs text-slate-600 space-y-1">{t('dealRoom.logos')}<select className={input} value={build.program.logos} onChange={(e) => setProg({ logos: Number(e.target.value) })} data-testid="dr-logos">{Array.from({ length: (data.rules?.options.max_logos ?? 0) + 1 }, (_, i) => <option key={i} value={i}>{i}</option>)}</select></label>}
            <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={build.program.name_tags} onChange={(e) => setProg({ name_tags: e.target.checked })} />{t('dealRoom.nameTags')}</label>
            <label className="block text-xs text-slate-600 space-y-1">{t('dealRoom.colour')}<input className={input} maxLength={60} value={build.program.colour ?? ''} onChange={(e) => setProg({ colour: e.target.value || null })} /></label>
            <label className="flex items-center gap-2 text-xs text-slate-600"><input type="checkbox" checked={build.program.fit_kit} onChange={(e) => setProg({ fit_kit: e.target.checked })} />{t('dealRoom.fitKit')}</label>
          </div>
        </aside>
      </div>

      {sendOpen && <SendForm t={t} handler={data.handler} onSent={(who) => { setSent(who); setSendOpen(false); }} />}
      {sent && <p className="text-sm font-semibold text-emerald-700" data-testid="dr-sent">{t('dealRoom.sent', { who: sent })}</p>}
    </div>
  );
}

function SendForm({ t, handler, onSent }: { t: ReturnType<typeof useT>; handler: 'rep' | 'team'; onSent: (who: string) => void }) {
  const [f, setF] = useState({ contact_name: '', contact_title: '', company: '', email: '', phone: '', renewal_date: '', notes: '' });
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const send = async () => {
    setBusy(true); setError(null);
    const r = await fetch('/api/deal-room/send', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...f, renewal_date: f.renewal_date || null, privacy_ack: true, marketing_opt_in: consent }) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setError(d.error ?? t('dealRoom.error')); return; }
    onSent(t(handler === 'rep' ? 'dealRoom.toRep' : 'dealRoom.toTeam'));
  };
  const field = (k: keyof typeof f, label: MessageKey, type = 'text') => (
    <label className="block text-xs text-slate-600 space-y-1">{t(label)}<input type={type} className={input} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} data-testid={`dr-${k}`} /></label>
  );
  return (
    <div className="bg-white rounded-2xl border border-slate-200 p-5 space-y-3" data-testid="dr-send-form">
      <h2 className="font-bold text-slate-900">{t('dealRoom.sendTitle')}</h2>
      <div className="grid sm:grid-cols-2 gap-3">
        {field('contact_name', 'dealRoom.contactName')}{field('contact_title', 'dealRoom.contactTitle')}{field('company', 'dealRoom.company')}{field('email', 'dealRoom.email', 'email')}{field('phone', 'dealRoom.phone', 'tel')}{field('renewal_date', 'dealRoom.renewalDate', 'date')}
      </div>
      <label className="block text-xs text-slate-600 space-y-1">{t('dealRoom.notes')}<textarea className={input} rows={3} maxLength={2000} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} data-testid="dr-notes" /></label>
      <p className="text-xs text-slate-500" data-testid="dr-privacy">{t('dealRoom.privacy')} <a href="/privacy" className="underline">/privacy</a></p>
      <label className="flex items-start gap-2 text-xs text-slate-600"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} data-testid="dr-consent" className="mt-0.5" />{t('dealRoom.consent')}</label>
      {error && <p className="text-xs font-semibold text-red-600" role="alert">{error}</p>}
      <button onClick={send} disabled={busy || !f.contact_name.trim() || !f.email.trim()} className="px-4 py-2 rounded-xl bg-rivix text-white text-sm font-bold disabled:opacity-40" data-testid="dr-send">{busy ? t('dealRoom.sending') : t('dealRoom.send')}</button>
    </div>
  );
}
