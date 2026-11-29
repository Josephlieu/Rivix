'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { ArrowLeft, Heart, ShieldCheck, ShoppingCart, Package } from 'lucide-react';
import { MAX_SAMPLE_QTY, ONE_SIZE, OTHER_PREFIX, SPEC_LIMITS, minimumCheck, type Settings } from '@/lib/catalog-families';
import type { FamilyView } from '@/lib/catalog-public';
import type { FamilyDisplay } from '@/lib/family-translations';
import { useT, useLocale, useErrorText } from '@/i18n/client';
import { formatNumber } from '@/lib/format';

const input = 'w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm';
const label = 'text-[10px] font-black text-slate-400 uppercase tracking-widest';

// One product family (2026-11-26). Customers: their spec, "How many do you need?" by size, Add to quote, Save, Request a
// sample. Reps: the same page, read-only. Standards: "Available certified to <standard>" plus the note that certification
// depends on the exact fabric and design, or "Ask your rep about certification".
// French (2026-11-29): option labels are DISPLAY ONLY. Every <option> keeps the canonical English value, so the cart, the
// request, samples, orders and RFQs store English; only the text the customer reads is French. What they type is kept.
export default function FamilyPage({ mode, backHref }: { mode: 'customer' | 'rep'; backHref: string }) {
  const t = useT(), locale = useLocale(), errText = useErrorText();
  const [display, setDisplay] = useState<FamilyDisplay | null>(null);
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const [f, setF] = useState<FamilyView | null>(null);
  const [settings, setSettings] = useState<Settings>({ min_order_qty: 50, note_below_qty: 300 });
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [image, setImage] = useState(0);
  // The spec form.
  const [opts, setOpts] = useState<Record<string, string>>({});
  const [other, setOther] = useState<Record<string, string>>({});
  const [colour, setColour] = useState('');
  const [standard, setStandard] = useState('');
  const [branding, setBranding] = useState('');
  const [details, setDetails] = useState('');
  const [qty, setQty] = useState<Record<string, string>>({});
  const [extra, setExtra] = useState<Array<{ size: string; qty: string }>>([]);
  const [sampleQty, setSampleQty] = useState('1');
  const [sampleNote, setSampleNote] = useState('');
  const [sampling, setSampling] = useState(false);

  useEffect(() => {
    (async () => {
      const r = await fetch(`/api/catalog/families/${id}`); const d = await r.json().catch(() => ({}));
      if (!r.ok) { setError(errText(d.error, t('catalog.family.couldNotLoad'))); return; }
      setF(d.family); setSettings(d.settings); setSaved(Boolean(d.saved)); setDisplay(d.display ?? null);
    })();
  }, [id, t, errText]);

  const sizes = useMemo(() => {
    if (!f) return [];
    const base = f.typicalSizes.length ? f.typicalSizes.map((s) => ({ size: s, qty: Number(qty[s] || 0) })) : [{ size: ONE_SIZE, qty: Number(qty[ONE_SIZE] || 0) }];
    return [...base, ...extra.map((e) => ({ size: e.size.trim(), qty: Number(e.qty || 0) }))].filter((s) => s.size && s.qty > 0);
  }, [f, qty, extra]);
  const total = sizes.reduce((n, s) => n + (Number.isFinite(s.qty) ? s.qty : 0), 0);
  const min = total ? minimumCheck(total, settings) : null;

  if (error && !f) return <div className="space-y-4"><Link href={backHref} className="text-sm text-slate-500 inline-flex items-center gap-1"><ArrowLeft size={14} />{t('catalog.family.back')}</Link><p className="text-sm text-red-600">{error}</p></div>;
  if (!f) return <p className="text-sm text-slate-400">{t('portal.common.loading')}</p>;
  const groupLabel = (g: string) => display?.options[g]?.label ?? g;
  const choiceLabel = (g: string, c: string) => display?.options[g]?.choices[c] ?? c;
  const name = display?.name ?? f.name, description = display?.description ?? f.description;

  const spec = () => ({
    options: Object.fromEntries(Object.entries(opts).filter(([, v]) => v).map(([k, v]) => [k, v === '__other' ? `${OTHER_PREFIX}${other[k] ?? ''}` : v])),
    colour, standard, branding, details,
  });
  const post = async (url: string, body: unknown, method = 'POST') => {
    setBusy(true); setError(null); setDone(null);
    const r = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    setBusy(false);
    if (!r.ok) { setError(errText(d.error, t('portal.common.somethingWrong'))); return null; }
    return d;
  };

  return (
    <div className="space-y-6 max-w-5xl">
      <Link href={backHref} className="text-sm text-slate-500 inline-flex items-center gap-1"><ArrowLeft size={14} />{t('catalog.family.allProducts')}</Link>
      <div className="grid gap-6 lg:grid-cols-2">
        <div className="space-y-3">
          <div className="aspect-[4/3] bg-slate-50 rounded-2xl overflow-hidden flex items-center justify-center">
            {/* eslint-disable-next-line @next/next/no-img-element -- a short-lived signed link from our own route */}
            {f.imageIds.length ? <img src={`/api/catalog/images/${f.imageIds[image] ?? f.imageIds[0]}`} alt={name} className="w-full h-full object-contain" /> : <Package size={48} className="text-slate-200" />}
          </div>
          {f.imageIds.length > 1 && (
            <div className="flex gap-2 flex-wrap">
              {f.imageIds.map((img, i) => (
                <button key={img} onClick={() => setImage(i)} className={`w-16 h-16 rounded-xl overflow-hidden border ${i === image ? 'border-rivix' : 'border-slate-200'}`} aria-label={t('catalog.family.image', { n: i + 1 })}>
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img src={`/api/catalog/images/${img}`} alt="" className="w-full h-full object-cover" />
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="space-y-4">
          <div>
            <p className="text-xs font-black uppercase tracking-widest text-slate-400">{display?.categoryLabel ?? f.categoryLabel}</p>
            <h1 className="text-2xl font-bold text-slate-900"><span data-family-text>{name}</span> <span translate="no" className="text-sm font-semibold text-slate-400">{f.code}</span></h1>
            <p className="text-sm font-semibold text-slate-500">{t('catalog.priceOnQuote')}</p>
          </div>
          {description && <p data-family-text className="text-sm text-slate-700 whitespace-pre-line">{description}</p>}
          {f.typicalOptions.length > 0 && (
            <div className="space-y-1">
              <p className={label}>{t('catalog.family.typicalOptions')}</p>
              <ul data-family-text className="text-sm text-slate-600 space-y-0.5">{f.typicalOptions.map((g) => <li key={g.label}><span className="font-semibold">{groupLabel(g.label)}:</span> {g.choices.map((c) => choiceLabel(g.label, c)).join(', ')}</li>)}</ul>
            </div>
          )}
          {(f.typicalSizes.length > 0 || f.typicalColours.length > 0) && (
            <div className="text-sm text-slate-600 space-y-0.5">
              {f.typicalSizes.length > 0 && <p><span className="font-semibold">{t('catalog.family.sizes')}</span> <span translate="no">{f.typicalSizes.join(', ')}</span></p>}
              {f.typicalColours.length > 0 && <p><span className="font-semibold">{t('catalog.family.colours')}</span> <span translate="no">{f.typicalColours.join(', ')}</span></p>}
            </div>
          )}
          <div className="rounded-2xl bg-slate-50 p-3 space-y-1" data-testid="certification">
            {f.standards.length ? (
              <>
                {f.standards.map((s) => <p key={s} className="text-sm font-semibold text-emerald-700 inline-flex items-center gap-1.5 w-full"><ShieldCheck size={14} />{t('certification.availableCertified', { standard: '\u0000' }).split('\u0000')[0]}<span translate="no">{s}</span>{t('certification.availableCertified', { standard: '\u0000' }).split('\u0000')[1]}</p>)}
                <p className="text-xs text-slate-500">{t('certification.note')}</p>
              </>
            ) : <p className="text-sm text-slate-500">{t('certification.askRep')}</p>}
          </div>
        </div>
      </div>

      {mode === 'customer' && (
        <div className="bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-5">
          <h2 className="text-lg font-bold text-slate-900">{t('catalog.family.yourSpec')}</h2>
          <div className="grid gap-4 sm:grid-cols-2">
            {f.typicalOptions.map((g) => (
              <label key={g.label} className="space-y-1">
                <span className={label} data-family-text>{groupLabel(g.label)}</span>
                <select className={input} value={opts[g.label] ?? ''} onChange={(e) => setOpts({ ...opts, [g.label]: e.target.value })}>
                  <option value="">{t('catalog.family.noPreference')}</option>
                  {g.choices.map((c) => <option key={c} value={c} data-family-text>{choiceLabel(g.label, c)}</option>)}
                  <option value="__other">{t('catalog.family.otherDescribe')}</option>
                </select>
                {opts[g.label] === '__other' && <input className={input} maxLength={SPEC_LIMITS.other} placeholder={t('catalog.family.yourOwn', { option: groupLabel(g.label).toLowerCase() })} value={other[g.label] ?? ''} onChange={(e) => setOther({ ...other, [g.label]: e.target.value })} />}
              </label>
            ))}
            <label className="space-y-1"><span className={label}>{t('catalog.family.colour')}</span>
              <input className={input} list={`colours-${f.id}`} maxLength={SPEC_LIMITS.colour} value={colour} onChange={(e) => setColour(e.target.value)} placeholder={t('catalog.family.colourPlaceholder')} />
              <datalist id={`colours-${f.id}`}>{f.typicalColours.map((c) => <option key={c} value={c} />)}</datalist>
            </label>
            <label className="space-y-1"><span className={label}>{t('catalog.family.standardNeeded')}</span>
              <select className={input} value={standard} onChange={(e) => setStandard(e.target.value)}>
                <option value="">{t('catalog.family.standardNone')}</option>
                {f.standards.map((s) => <option key={s} value={s} translate="no">{s}</option>)}
              </select>
            </label>
            <label className="space-y-1 sm:col-span-2"><span className={label}>{t('catalog.family.branding')}</span>
              <input className={input} maxLength={SPEC_LIMITS.branding} value={branding} onChange={(e) => setBranding(e.target.value)} placeholder={t('catalog.family.brandingPlaceholder')} />
            </label>
            <label className="space-y-1 sm:col-span-2"><span className={label}>{t('catalog.family.details')}</span>
              <textarea className={input} rows={3} maxLength={SPEC_LIMITS.details} value={details} onChange={(e) => setDetails(e.target.value)} placeholder={t('catalog.family.detailsPlaceholder')} />
            </label>
          </div>

          <div className="space-y-2">
            <h3 className="font-bold text-slate-900">{t('catalog.family.howMany')}</h3>
            <div className="flex flex-wrap gap-3">
              {(f.typicalSizes.length ? f.typicalSizes : [ONE_SIZE]).map((s) => (
                <label key={s} className="space-y-1 w-24"><span className={label} translate="no">{s === ONE_SIZE ? t('catalog.oneSize') : s}</span>
                  <input type="number" min={0} inputMode="numeric" className={input} value={qty[s] ?? ''} onChange={(e) => setQty({ ...qty, [s]: e.target.value })} />
                </label>
              ))}
              {f.typicalSizes.length > 0 && extra.map((x, i) => (
                <div key={i} className="space-y-1 w-36">
                  <input className={input} placeholder={t('catalog.family.size')} maxLength={30} value={x.size} onChange={(e) => setExtra(extra.map((y, j) => (j === i ? { ...y, size: e.target.value } : y)))} />
                  <input type="number" min={0} className={input} placeholder={t('catalog.family.howManyShort')} value={x.qty} onChange={(e) => setExtra(extra.map((y, j) => (j === i ? { ...y, qty: e.target.value } : y)))} />
                </div>
              ))}
            </div>
            {f.typicalSizes.length > 0 && <button type="button" onClick={() => setExtra([...extra, { size: '', qty: '' }])} className="text-xs font-bold text-rivix">{t('catalog.family.addSize')}</button>}
            <p className="text-sm text-slate-600">{t('catalog.family.total')} <b>{formatNumber(total, locale)}</b> {min && !min.ok && <span className="text-red-600">· {errText(min.error)}</span>}{min && min.ok && min.note && <span className="text-amber-700">· {errText(min.note)}</span>}</p>
          </div>

          {error && <p className="text-sm text-red-600">{error}</p>}
          {done && <p className="text-sm text-emerald-700 font-semibold">{done}</p>}
          <div className="flex flex-wrap gap-2">
            <button disabled={busy || !total || Boolean(min && !min.ok)} onClick={async () => {
              const d = await post('/api/portal/quote-cart/lines', { family_id: f.id, spec: spec(), sizes, quantity: total });
              if (d) setDone(`${t('catalog.family.added')}${d.note ? ` ${errText(d.note)}` : ''}`);
            }} className="px-5 py-2.5 rounded-xl bg-rivix text-white text-sm font-bold inline-flex items-center gap-2 disabled:opacity-50"><ShoppingCart size={16} />{t('catalog.family.addToQuote')}</button>
            <button disabled={busy} onClick={async () => {
              const d = saved ? await post(`/api/portal/saved/${f.id}`, undefined, 'DELETE') : await post('/api/portal/saved', { family_id: f.id });
              if (d) setSaved(!saved);
            }} className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-600 inline-flex items-center gap-2"><Heart size={16} className={saved ? 'fill-rivix text-rivix' : ''} />{saved ? t('catalog.family.saved') : t('catalog.family.save')}</button>
            <button disabled={busy} onClick={() => setSampling(!sampling)} className="px-4 py-2.5 rounded-xl border border-slate-200 text-sm font-bold text-slate-600">{t('catalog.family.requestSample')}</button>
            <button onClick={() => router.push('/portal/quote')} className="px-4 py-2.5 text-sm font-bold text-slate-500">{t('catalog.family.goToCart')}</button>
          </div>
          {sampling && (
            <div className="rounded-2xl bg-slate-50 p-4 space-y-3">
              <p className="text-sm text-slate-600">{t('catalog.family.samplesUseSpec')}</p>
              <div className="flex flex-wrap gap-3">
                <label className="space-y-1 w-28"><span className={label}>{t('catalog.family.samplesCount', { max: MAX_SAMPLE_QTY })}</span><input type="number" min={1} max={MAX_SAMPLE_QTY} className={input} value={sampleQty} onChange={(e) => setSampleQty(e.target.value)} /></label>
                <label className="space-y-1 flex-1 min-w-[14rem]"><span className={label}>{t('catalog.family.note')}</span><input className={input} maxLength={SPEC_LIMITS.note} value={sampleNote} onChange={(e) => setSampleNote(e.target.value)} /></label>
              </div>
              <button disabled={busy} onClick={async () => {
                const d = await post('/api/portal/sample-requests', { family_id: f.id, spec: spec(), quantity: Number(sampleQty), note: sampleNote });
                if (d) { setDone(t('catalog.family.sampleSent')); setSampling(false); setSampleNote(''); }
              }} className="px-4 py-2 rounded-xl bg-slate-900 text-white text-sm font-bold">{t('catalog.family.sendSample')}</button>
            </div>
          )}
        </div>
      )}
      {mode === 'rep' && <p className="text-xs text-slate-400">This is what your customers see. They add products to a quote cart and submit it; it reaches you on the Requests page.</p>}
    </div>
  );
}
