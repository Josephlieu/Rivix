'use client';

import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { Download, Loader2 } from 'lucide-react';
import { useT } from '@/i18n/client';
import LocalDate from '@/components/LocalDate';
import { supabaseBrowser } from '@/lib/supabase-browser';
import { sapi, input, label, btn, card } from '@/components/supplier/ui';
import type { MessageKey } from '@/i18n/translate';

type Rfq = { id: string; number: string; title: string; quantity: number; unit: string; closesAt: string; requiredBy: string | null; outcome: string; spec: string; sizeMix: Array<{ size: string; qty: number }>; deliveryRegion: string | null; preferredIncoterm: string | null };
type Revision = Record<string, unknown> & { revision: number; submitted_at: string; unit_price: string; currency: string; price_unit: string; incoterm: string; named_place: string; production_lead_days: number; valid_until: string };
type Doc = { id: string; display_name: string; document_type: string; status: string; reject_reason: string | null; expires_on: string | null; issuing_body: string | null; created_at: string };
type Detail = { rfq: Rfq; standards: Array<{ id: string; designation: string; required: boolean }>; files: Array<{ id: string; name: string; size: number }>; bid: { revisions: Revision[]; documents: Doc[] } };

const EMPTY = { unit_price: '', currency: 'USD', price_unit: 'piece', units_per_carton: '', moq: '', moq_unit: '', incoterm: 'FOB', named_place: '', production_lead_days: '', sample_lead_days: '', sample_price: '', tooling_charge: '', artwork_charge: '', packing: '', origin_country: '', valid_until: '', exclusions: '', supplier_notes: '' };
type Form = typeof EMPTY;
const FIELD_LABEL: Record<string, MessageKey> = { unit_price: 'supplier.bid.unitPrice', currency: 'supplier.bid.currency', price_unit: 'supplier.bid.priceUnit', units_per_carton: 'supplier.bid.unitsPerCarton', moq: 'supplier.bid.moq', moq_unit: 'supplier.bid.moqUnit', quantity_breaks: 'supplier.bid.breaks', incoterm: 'supplier.bid.incoterm', named_place: 'supplier.bid.namedPlace', production_lead_days: 'supplier.bid.productionLead', sample_lead_days: 'supplier.bid.sampleLead', sample_price: 'supplier.bid.samplePrice', tooling_charge: 'supplier.bid.tooling', artwork_charge: 'supplier.bid.artwork', packing: 'supplier.bid.packing', origin_country: 'supplier.bid.origin', valid_until: 'supplier.bid.validUntil', exclusions: 'supplier.bid.exclusions', supplier_notes: 'supplier.bid.notes' };

// One RFQ for an invited supplier (2026-11-27): the request, released files (downloads under neutral names), the bid form
// (each submission is a new revision; nothing is edited or deleted), their revisions and their supporting documents.
// Nothing about other suppliers, other bids or how many there are.
export default function SupplierRfqPage() {
  const t = useT();
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState<Form>(EMPTY);
  const [breaks, setBreaks] = useState<Array<{ min_qty: string; unit_price: string }>>([]);
  const [bad, setBad] = useState<string[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [doc, setDoc] = useState({ type: '', standard: '', issuer: '', expires: '' });
  const [file, setFile] = useState<File | null>(null);
  const [docBusy, setDocBusy] = useState(false);
  const [docMsg, setDocMsg] = useState<string | null>(null);
  const load = useCallback(() => sapi<Detail>(`/api/supplier/rfqs/${id}`).then((r) => {
    if (!r.ok) { setError(t(`supplier.errors.${r.code}` as MessageKey)); return; }
    setD(r.data);
    const last = r.data.bid.revisions[0];
    if (last) {
      setForm(Object.fromEntries(Object.keys(EMPTY).map((k) => [k, last[k] === null || last[k] === undefined ? '' : String(last[k])])) as Form);
      setBreaks(((last.quantity_breaks as Array<{ min_qty: number; unit_price: string }>) ?? []).map((b) => ({ min_qty: String(b.min_qty), unit_price: b.unit_price })));
    }
  }), [id, t]);
  useEffect(() => { load(); }, [load]);
  if (error) return <div className="space-y-3"><p className="text-sm text-red-600">{error}</p><Link href="/supplier" className="text-sm font-bold text-rivix">{t('supplier.back')}</Link></div>;
  if (!d) return <p className="text-sm text-slate-400">{t('supplier.loading')}</p>;
  const open = d.rfq.outcome === 'open';
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setForm({ ...form, [k]: e.target.value });
  const fieldCls = (k: string) => `${input} ${bad.includes(k) ? 'border-red-400 ring-2 ring-red-100' : ''}`;
  const unitOpt = (u: string) => <option key={u} value={u}>{t(`supplier.unit.${u}` as MessageKey)}</option>;
  return (
    <div className="space-y-5">
      <Link href="/supplier" className="text-xs font-bold text-slate-500 hover:text-rivix">← {t('supplier.back')}</Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold text-slate-900"><span translate="no">{d.rfq.number}</span> · <span translate="no">{d.rfq.title}</span></h1>
        <span className="text-sm font-bold text-slate-600" data-testid="supplier-outcome">{t(`supplier.outcome.${d.rfq.outcome}` as MessageKey)}</span>
      </div>
      <div className={card}>
        <div className="grid sm:grid-cols-2 gap-3 text-sm">
          <p><span className={label}>{t('supplier.rfq.quantity')}</span><br />{d.rfq.quantity} × {t(`supplier.unit.${d.rfq.unit}` as MessageKey)}</p>
          <p><span className={label}>{t('supplier.rfq.closesAt')}</span><br /><LocalDate value={d.rfq.closesAt} time /></p>
          <p><span className={label}>{t('supplier.rfq.requiredBy')}</span><br />{d.rfq.requiredBy ? <LocalDate value={`${d.rfq.requiredBy}T12:00:00Z`} /> : t('supplier.rfq.none')}</p>
          <p><span className={label}>{t('supplier.rfq.deliveryRegion')}</span><br /><span translate="no">{d.rfq.deliveryRegion ?? t('supplier.rfq.none')}</span></p>
          <p><span className={label}>{t('supplier.rfq.preferredIncoterm')}</span><br />{d.rfq.preferredIncoterm ?? t('supplier.rfq.none')}</p>
          <p><span className={label}>{t('supplier.rfq.standards')}</span><br /><span translate="no">{d.standards.length ? d.standards.map((s) => s.designation).join(', ') : t('supplier.rfq.none')}</span></p>
        </div>
        {d.rfq.spec && <div><p className={label}>{t('supplier.rfq.spec')}</p><p className="text-sm text-slate-700 whitespace-pre-line" translate="no">{d.rfq.spec}</p></div>}
        {d.rfq.sizeMix.length > 0 && <div><p className={label}>{t('supplier.rfq.sizes')}</p><p className="text-sm text-slate-700" translate="no">{d.rfq.sizeMix.map((s) => `${s.size}: ${s.qty}`).join(' · ')}</p></div>}
        <div><p className={label}>{t('supplier.rfq.files')}</p>
          {d.files.length === 0 ? <p className="text-sm text-slate-400">{t('supplier.rfq.noFiles')}</p> : (
            <ul className="space-y-1">{d.files.map((f) => <li key={f.id}><a href={`/api/supplier/rfqs/${id}/files/${f.id}`} className="text-sm font-semibold text-rivix inline-flex items-center gap-1" translate="no"><Download size={14} />{f.name}</a> <span className="text-xs text-slate-400">({Math.max(1, Math.round(f.size / 1024))} KB)</span></li>)}</ul>
          )}
        </div>
      </div>

      <div className={card}>
        <h2 className="font-bold text-slate-900">{t('supplier.bid.title')}</h2>
        {!open ? <p className="text-sm text-slate-500">{t('supplier.bid.closed')}</p> : (
          <form className="space-y-3" onSubmit={async (e) => {
            e.preventDefault(); setBusy(true); setMsg(null); setBad([]);
            const body: Record<string, unknown> = { ...form, quantity_breaks: breaks.filter((b) => b.min_qty || b.unit_price) };
            const r = await sapi<{ revision: number }>(`/api/supplier/rfqs/${id}/bid`, 'POST', body);
            setBusy(false);
            if (!r.ok) {
              const errs = (r.data.errors as Array<{ field: string }> | undefined) ?? [];
              setBad(errs.map((x) => x.field));
              setMsg(errs.length ? t('supplier.bid.fixFields', { fields: [...new Set(errs.map((x) => FIELD_LABEL[x.field] ? t(FIELD_LABEL[x.field]) : x.field))].join(', ') }) : t(`supplier.errors.${r.code}` as MessageKey));
              return;
            }
            setMsg(t('supplier.bid.submitted', { revision: r.data.revision })); await load();
          }}>
            <p className="text-xs text-slate-500 bg-slate-50 rounded-lg px-3 py-2">{t('supplier.bid.landedNote')}</p>
            <div className="grid sm:grid-cols-3 gap-3">
              <label className="space-y-1"><span className={label}>{t('supplier.bid.unitPrice')}</span><input inputMode="decimal" className={fieldCls('unit_price')} value={form.unit_price} onChange={set('unit_price')} name="unit_price" /></label>
              <label className="space-y-1"><span className={label}>{t('supplier.bid.currency')}</span><input maxLength={3} className={fieldCls('currency')} value={form.currency} onChange={set('currency')} name="currency" translate="no" /></label>
              <label className="space-y-1"><span className={label}>{t('supplier.bid.priceUnit')}</span><select className={fieldCls('price_unit')} value={form.price_unit} onChange={set('price_unit')} name="price_unit">{['piece', 'pair', 'carton'].map(unitOpt)}</select></label>
              <label className="space-y-1"><span className={label}>{t('supplier.bid.unitsPerCarton')}</span><input inputMode="numeric" className={fieldCls('units_per_carton')} value={form.units_per_carton} onChange={set('units_per_carton')} name="units_per_carton" /></label>
              <label className="space-y-1"><span className={label}>{t('supplier.bid.moq')}</span><input inputMode="numeric" className={fieldCls('moq')} value={form.moq} onChange={set('moq')} name="moq" /></label>
              <label className="space-y-1"><span className={label}>{t('supplier.bid.moqUnit')}</span><select className={fieldCls('moq_unit')} value={form.moq_unit} onChange={set('moq_unit')} name="moq_unit"><option value="">—</option>{['piece', 'pair', 'carton'].map(unitOpt)}</select></label>
              <label className="space-y-1"><span className={label}>{t('supplier.bid.incoterm')}</span><select className={fieldCls('incoterm')} value={form.incoterm} onChange={set('incoterm')} name="incoterm" translate="no">{['EXW', 'FOB', 'CIF', 'DDP'].map((x) => <option key={x}>{x}</option>)}</select></label>
              <label className="space-y-1 sm:col-span-2"><span className={label}>{t('supplier.bid.namedPlace')}</span><input className={fieldCls('named_place')} value={form.named_place} onChange={set('named_place')} name="named_place" /></label>
              <label className="space-y-1"><span className={label}>{t('supplier.bid.productionLead')}</span><input inputMode="numeric" className={fieldCls('production_lead_days')} value={form.production_lead_days} onChange={set('production_lead_days')} name="production_lead_days" /></label>
              <label className="space-y-1"><span className={label}>{t('supplier.bid.sampleLead')}</span><input inputMode="numeric" className={fieldCls('sample_lead_days')} value={form.sample_lead_days} onChange={set('sample_lead_days')} name="sample_lead_days" /></label>
              <label className="space-y-1"><span className={label}>{t('supplier.bid.samplePrice')}</span><input inputMode="decimal" className={fieldCls('sample_price')} value={form.sample_price} onChange={set('sample_price')} name="sample_price" /></label>
              <label className="space-y-1"><span className={label}>{t('supplier.bid.tooling')}</span><input inputMode="decimal" className={fieldCls('tooling_charge')} value={form.tooling_charge} onChange={set('tooling_charge')} name="tooling_charge" /></label>
              <label className="space-y-1"><span className={label}>{t('supplier.bid.artwork')}</span><input inputMode="decimal" className={fieldCls('artwork_charge')} value={form.artwork_charge} onChange={set('artwork_charge')} name="artwork_charge" /></label>
              <label className="space-y-1"><span className={label}>{t('supplier.bid.origin')}</span><input maxLength={2} className={fieldCls('origin_country')} value={form.origin_country} onChange={set('origin_country')} name="origin_country" translate="no" /></label>
              <label className="space-y-1"><span className={label}>{t('supplier.bid.validUntil')}</span><input type="date" className={fieldCls('valid_until')} value={form.valid_until} onChange={set('valid_until')} name="valid_until" /></label>
            </div>
            <div className="space-y-2">
              <p className={label}>{t('supplier.bid.breaks')}</p>
              {breaks.map((b, i) => (
                <div key={i} className="flex gap-2 items-center">
                  <input aria-label={t('supplier.bid.minQty')} placeholder={t('supplier.bid.minQty')} inputMode="numeric" className={fieldCls('quantity_breaks')} value={b.min_qty} onChange={(e) => setBreaks(breaks.map((x, j) => j === i ? { ...x, min_qty: e.target.value } : x))} />
                  <input aria-label={t('supplier.bid.unitPrice')} placeholder={t('supplier.bid.unitPrice')} inputMode="decimal" className={fieldCls('quantity_breaks')} value={b.unit_price} onChange={(e) => setBreaks(breaks.map((x, j) => j === i ? { ...x, unit_price: e.target.value } : x))} />
                  <button type="button" className="text-xs font-bold text-slate-500" onClick={() => setBreaks(breaks.filter((_, j) => j !== i))}>{t('supplier.bid.removeBreak')}</button>
                </div>
              ))}
              {breaks.length < 10 && <button type="button" className="text-xs font-bold text-rivix" onClick={() => setBreaks([...breaks, { min_qty: '', unit_price: '' }])}>+ {t('supplier.bid.addBreak')}</button>}
            </div>
            <label className="block space-y-1"><span className={label}>{t('supplier.bid.packing')}</span><input className={fieldCls('packing')} value={form.packing} onChange={set('packing')} name="packing" /></label>
            <label className="block space-y-1"><span className={label}>{t('supplier.bid.exclusions')}</span><textarea rows={2} className={fieldCls('exclusions')} value={form.exclusions} onChange={set('exclusions')} name="exclusions" /></label>
            <label className="block space-y-1"><span className={label}>{t('supplier.bid.notes')}</span><textarea rows={2} className={fieldCls('supplier_notes')} value={form.supplier_notes} onChange={set('supplier_notes')} name="supplier_notes" /></label>
            {msg && <p role="status" className={`text-sm font-semibold ${bad.length ? 'text-red-600' : 'text-emerald-700'}`} data-testid="bid-message">{msg}</p>}
            <button disabled={busy} className={`${btn} inline-flex items-center gap-2`}>{busy && <Loader2 size={16} className="animate-spin" />}{d.bid.revisions.length ? t('supplier.bid.submitNew') : t('supplier.bid.submit')}</button>
          </form>
        )}
        {d.bid.revisions.length > 0 && (
          <div className="pt-3 border-t border-slate-100 space-y-2">
            <p className={label}>{t('supplier.bid.history')}</p>
            <ul className="space-y-1 text-sm text-slate-700" data-testid="bid-revisions">
              {d.bid.revisions.map((r) => <li key={r.revision}>{t('supplier.bid.revision', { revision: r.revision })}: <span translate="no">{r.unit_price} {r.currency}</span> / {t(`supplier.unit.${r.price_unit}` as MessageKey)} · <span translate="no">{r.incoterm} {r.named_place}</span> · {r.production_lead_days} d · <span className="text-slate-400">{t('supplier.bid.submittedAt')} <LocalDate value={r.submitted_at} time /></span></li>)}
            </ul>
          </div>
        )}
      </div>

      <div className={card}>
        <h2 className="font-bold text-slate-900">{t('supplier.docs.title')}</h2>
        <p className="text-xs text-slate-500">{t('supplier.docs.hint')}</p>
        {d.bid.documents.length > 0 && (
          <ul className="space-y-1 text-sm">
            {d.bid.documents.map((x) => <li key={x.id}><span translate="no">{x.display_name}</span> · {t(`supplier.docs.type_${x.document_type}` as MessageKey)} · <span className={x.status === 'verified' ? 'text-emerald-700' : x.status === 'rejected' ? 'text-red-600' : 'text-amber-700'}>{t(`supplier.docs.status_${x.status}` as MessageKey)}</span>{x.reject_reason && <span className="text-red-600"> ({x.reject_reason})</span>}</li>)}
          </ul>
        )}
        {open && (
          <form className="grid sm:grid-cols-2 gap-3" onSubmit={async (e) => {
            e.preventDefault(); setDocMsg(null);
            if (!file) { setDocMsg(t('supplier.errors.file_empty')); return; }
            if (!doc.type) { setDocMsg(t('supplier.errors.document_type_required')); return; }
            setDocBusy(true);
            const u = await sapi<{ path: string; token: string }>(`/api/supplier/rfqs/${id}/bid/documents/upload-url`, 'POST', { size: file.size });
            if (!u.ok) { setDocBusy(false); setDocMsg(t(`supplier.errors.${u.code}` as MessageKey)); return; }
            const up = await supabaseBrowser.storage.from('supplier-documents').uploadToSignedUrl(u.data.path, u.data.token, file, { contentType: file.type || 'application/octet-stream' });
            if (up.error) { setDocBusy(false); setDocMsg(t('supplier.errors.failed')); return; }
            const r = await sapi(`/api/supplier/rfqs/${id}/bid/documents`, 'POST', { path: u.data.path, document_type: doc.type, standard_id: doc.standard || null, issuing_body: doc.issuer, expires_on: doc.expires || null });
            setDocBusy(false);
            if (!r.ok) { setDocMsg(t(`supplier.errors.${r.code}` as MessageKey)); return; }
            setFile(null); setDoc({ type: '', standard: '', issuer: '', expires: '' }); await load();
          }}>
            <label className="space-y-1"><span className={label}>{t('supplier.docs.type')}</span><select className={input} value={doc.type} onChange={(e) => setDoc({ ...doc, type: e.target.value })}><option value="">{t('supplier.docs.choose')}</option>{['third_party_certificate', 'accredited_lab_report', 'manufacturer_declaration', 'other'].map((x) => <option key={x} value={x}>{t(`supplier.docs.type_${x}` as MessageKey)}</option>)}</select></label>
            <label className="space-y-1"><span className={label}>{t('supplier.docs.standard')}</span><select className={input} value={doc.standard} onChange={(e) => setDoc({ ...doc, standard: e.target.value })} translate="no"><option value="">—</option>{d.standards.map((s) => <option key={s.id} value={s.id}>{s.designation}</option>)}</select></label>
            <label className="space-y-1"><span className={label}>{t('supplier.docs.issuer')}</span><input className={input} value={doc.issuer} onChange={(e) => setDoc({ ...doc, issuer: e.target.value })} /></label>
            <label className="space-y-1"><span className={label}>{t('supplier.docs.expires')}</span><input type="date" className={input} value={doc.expires} onChange={(e) => setDoc({ ...doc, expires: e.target.value })} /></label>
            <input type="file" accept="application/pdf,image/jpeg,image/png" className="text-sm sm:col-span-2" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
            {docMsg && <p role="alert" className="text-sm font-semibold text-red-600 sm:col-span-2">{docMsg}</p>}
            <div className="sm:col-span-2"><button disabled={docBusy} className={btn}>{docBusy ? t('supplier.docs.uploading') : t('supplier.docs.upload')}</button></div>
          </form>
        )}
      </div>
    </div>
  );
}
