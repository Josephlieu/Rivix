'use client';
import { use, useCallback, useEffect, useState } from 'react';
import { supabaseBrowser } from '@/lib/supabase-browser';
import { api, btn, btnGhost, card, input, label } from '../../ui';
import { PricingTabs } from '../tabs';

// One pricing request (SOP steps 1 to 7; 2026-12-01, admin only). Items; the supplier quotes and competitor price lists
// (uploaded or pasted, read by the AI into lines, each value with its source); the lines an admin must check before
// pricing uses them; and, per item, the review: suppliers ranked by landed cost, the competitor, target / cap / floor /
// recommended, margin, flags and holds, questions for suppliers, and accept / adjust / reject / manager sign-off. Every
// number is calculated by the server, in code; this page only shows it.
type Src = Record<string, { ref: string | null; verified: boolean | null }>;
type Quote = { id: string; document_id: string; supplier_code: string; supplier_name: string; master_item_id: string | null; supplier_description: string; unit: string | null; pcs_per_inner_pack: number | null; inner_packs_per_case: number | null; pcs_per_case: number | null; price_per_inner_pack: string | null; price_per_case: string | null; currency: string | null; incoterm: string | null; moq_qty: number | null; moq_unit: string | null; lead_time_days: number | null; valid_until: string | null; price_estimated: boolean; spec_match: string | null; spec_note: string | null; confirmed_price_basis: string | null; status: string; checked_by_email: string | null; sources: Src };
type Doc = { id: string; kind: string; supplier_id: string | null; competitor_name: string | null; source_type: string; file_name: string | null; extraction_status: string; extraction_model: string | null; extraction_note: string | null; no_customer_name_confirmed: boolean; created_at: string };
type Item = { id: string; code: string; description: string; unit: string; standard_sell_pack_qty: number; standard_case_qty: number };
type Market = { id: string; document_id: string | null; master_item_id: string | null; source_name: string; description: string; pack_qty: number | null; case_qty: number | null; price: string | null; price_basis: string; currency: string | null; date_checked: string | null; assumed_note: string | null; status: string; stale?: boolean; sources: Src };
type Flag = { code: string; level: 'hold' | 'review'; message: string; cleared?: { by: string; reason: string } | null };
type RQ = { id: string; supplier_code: string; supplier_name: string; supplier_description: string; status: string; spec_match: string | null; spec_note: string | null; currency: string | null; incoterm: string | null; per_piece: string | null; per_piece_from_pack: string | null; per_piece_from_case: string | null; landed_per_piece: string | null; landed_per_client_pack: string | null; moq_pieces: number | null; lead_time_days: number | null; flags: string[]; excluded: string | null; skipped: string | null; rank: number | null; tie: boolean };
type Analysis = { item_code: string; client_item: string; unit: string; client_pack_qty: number; case_qty: number | null; packs_per_case: number | null; annual_qty: number | null; quotes: RQ[]; top3: string[]; best: string | null; best_reason: string; competitor: { source: string; description: string; per_piece_cad: string; per_client_pack_cad: string; date_checked: string; stale: boolean; assumed_note: string | null } | null; price: null | Record<string, string | null>; option: null | { per_client_pack: string; margin_pct: string; under_competitor_pct: string; reason: string }; flags: Flag[]; holds_open: string[]; questions: string[]; assumptions_version: number };
type LineRes = { line: { id: string; master_item_id: string; client_description: string; client_pack_qty: number | null; client_case_qty: number | null; annual_qty: number | null; max_lead_time_days: number | null }; analysis: Analysis; inputs_sha256: string; state: { decision: { action: string; price_per_pack: string | null; actor_email: string } | null; signoff: { actor_email: string } | null; decision_stale: boolean }; status: { status: string; manager_reasons: string[]; price_per_pack: string | null }; approved: Record<string, unknown> | null };
type Data = { request: { id: string; number: string; title: string; prospect_name: string | null; due_date: string | null; status: string; customer: { company_name: string; customer_code: string } | null }; assumptions: { version: number; fx_usd_cad: string }; today: string; documents: Doc[]; quotes: Quote[]; items: Item[]; lines: LineRes[] };

const mark = (s?: { ref: string | null; verified: boolean | null }) => !s ? '' : s.verified === true ? `✓ ${s.ref}` : s.verified === false ? `✗ not at ${s.ref ?? '(no source)'}` : `👁 ${s.ref ?? ''}`;
const ask = (q: string) => { const v = window.prompt(q); return v && v.trim().length >= 3 ? v.trim() : null; };

export default function PricingRequest({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const [d, setD] = useState<Data | null>(null);
  const [allItems, setAllItems] = useState<Item[]>([]);
  const [suppliers, setSuppliers] = useState<Array<{ id: string; code: string; name: string }>>([]);
  const [market, setMarket] = useState<Market[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => Promise.all([api<Data>(`/api/admin/pricing/requests/${id}`), api<{ prices: Market[] }>('/api/admin/pricing/market-prices')]).then(([r, m]) => {
    if (!r.ok) { setError(r.error); return; }
    setD(r.data);
    if (m.ok) { const docIds = new Set(r.data.documents.map((x) => x.id)); const itemIds = new Set(r.data.lines.map((l) => l.line.master_item_id)); setMarket(m.data.prices.filter((p) => (p.document_id && docIds.has(p.document_id)) || (p.master_item_id && itemIds.has(p.master_item_id)))); }
  }), [id]);
  useEffect(() => {
    load();
    api<{ items: Item[] }>('/api/admin/pricing/master-items').then((r) => r.ok && setAllItems(r.data.items));
    api<{ suppliers: Array<{ id: string; code: string; name: string }> }>('/api/admin/suppliers').then((r) => r.ok && setSuppliers(r.data.suppliers));
  }, [load]);
  const run = async (url: string, method: string, body?: unknown) => { setBusy(true); const r = await api(url, method, body); setBusy(false); if (!r.ok) setError(r.error); else { setError(null); await load(); } return r.ok; };
  if (!d) return <div className="space-y-4"><PricingTabs /><p className="text-sm text-slate-400">{error ?? 'Loading…'}</p></div>;
  const itemCode = (mid: string | null) => allItems.find((i) => i.id === mid)?.code ?? '–';
  return (
    <div className="space-y-4" data-testid="pricing-request">
      <PricingTabs />
      <div className={card}>
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h2 className="text-lg font-black text-slate-900">{d.request.number} · {d.request.title}</h2>
            <p className="text-xs text-slate-500">{d.request.customer ? `${d.request.customer.customer_code} · ${d.request.customer.company_name}` : d.request.prospect_name ?? '(no client)'} · due {d.request.due_date ?? '–'} · assumptions v{d.assumptions.version} (FX {d.assumptions.fx_usd_cad}) · {d.request.status}</p>
          </div>
          <div className="flex gap-2">
            <a className={btnGhost} href={`/api/admin/pricing/requests/${id}/export?copy=client`} data-testid="pricing-export-client">Export client copy (no supplier)</a>
            <a className={btnGhost} href={`/api/admin/pricing/requests/${id}/export?copy=internal`} data-testid="pricing-export-internal">Export internal copy</a>
          </div>
        </div>
        {error && <p className="text-xs font-semibold text-red-600" role="alert">{error}</p>}
      </div>

      <Items d={d} allItems={allItems} run={run} id={id} busy={busy} />
      <Documents d={d} suppliers={suppliers} run={run} id={id} setError={setError} />
      <QuoteLines d={d} allItems={allItems} run={run} busy={busy} />
      <MarketLines market={market} allItems={allItems} itemCode={itemCode} run={run} busy={busy} />
      <div className="space-y-4" data-testid="pricing-review">
        <h2 className="font-black text-slate-900">Review</h2>
        {d.lines.map((l) => <ReviewCard key={l.line.id} l={l} reqId={id} run={run} busy={busy} />)}
      </div>
    </div>
  );
}

type Run = (url: string, method: string, body?: unknown) => Promise<boolean>;
function Items({ d, allItems, run, id, busy }: { d: Data; allItems: Item[]; run: Run; id: string; busy: boolean }) {
  const [f, setF] = useState({ master_item_id: '', client_description: '', client_pack_qty: '', client_case_qty: '', annual_qty: '', max_lead_time_days: '' });
  const add = async () => { if (await run(`/api/admin/pricing/requests/${id}/lines`, 'POST', { ...f, client_pack_qty: f.client_pack_qty || null, client_case_qty: f.client_case_qty || null, annual_qty: f.annual_qty || null, max_lead_time_days: f.max_lead_time_days || null })) setF({ ...f, master_item_id: '', client_description: '', client_pack_qty: '', client_case_qty: '', annual_qty: '' }); };
  return (
    <div className={card}>
      <h2 className="font-bold text-slate-900">Items the client asked for</h2>
      <ul className="text-sm text-slate-700 space-y-1">{d.lines.map((l) => <li key={l.line.id}><b>{l.analysis.item_code}</b> · {l.line.client_description} · pack {l.analysis.client_pack_qty}, case {l.analysis.case_qty ?? '?'} · {l.line.annual_qty ? `${l.line.annual_qty.toLocaleString('en-CA')} a year` : <span className="text-amber-700">annual quantity missing</span>}</li>)}</ul>
      <div className="grid sm:grid-cols-6 gap-2">
        <select className={input} value={f.master_item_id} onChange={(e) => { const it = allItems.find((i) => i.id === e.target.value); setF({ ...f, master_item_id: e.target.value, client_description: f.client_description || it?.description || '' }); }}><option value="">Master item…</option>{allItems.map((i) => <option key={i.id} value={i.id}>{i.code}</option>)}</select>
        <input className={input} placeholder="Client description" value={f.client_description} onChange={(e) => setF({ ...f, client_description: e.target.value })} />
        <input className={input} placeholder="Client pack (pieces)" value={f.client_pack_qty} onChange={(e) => setF({ ...f, client_pack_qty: e.target.value })} />
        <input className={input} placeholder="Client case (pieces)" value={f.client_case_qty} onChange={(e) => setF({ ...f, client_case_qty: e.target.value })} />
        <input className={input} placeholder="Annual quantity" value={f.annual_qty} onChange={(e) => setF({ ...f, annual_qty: e.target.value })} />
        <button className={btn} disabled={busy || !f.master_item_id} onClick={add}>Add item</button>
      </div>
    </div>
  );
}

function Documents({ d, suppliers, run, id, setError }: { d: Data; suppliers: Array<{ id: string; code: string; name: string }>; run: Run; id: string; setError: (e: string | null) => void }) {
  const [f, setF] = useState({ kind: 'supplier_quote', supplier_id: '', competitor_name: '', pasted: '', confirm: false });
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const upload = async () => {
    setBusy(true);
    try {
      const base = { kind: f.kind, request_id: id, supplier_id: f.kind === 'supplier_quote' ? f.supplier_id : undefined, competitor_name: f.kind === 'competitor_price' ? f.competitor_name : undefined, no_customer_name_confirmed: f.confirm };
      if (file) {
        const u = await api<{ path: string; token: string }>('/api/admin/pricing/documents/upload-url', 'POST', { size: file.size });
        if (!u.ok) { setError(u.error); return; }
        const type = /\.csv$/i.test(file.name) ? 'text/csv' : file.type;
        const up = await supabaseBrowser.storage.from('pricing-documents').uploadToSignedUrl(u.data.path, u.data.token, file, { contentType: type });
        if (up.error) { setError('The file was not accepted (Excel, CSV, PDF, JPEG, PNG or WebP up to 15 MB).'); return; }
        if (await run('/api/admin/pricing/documents', 'POST', { ...base, path: u.data.path, original_name: file.name })) setFile(null);
      } else if (await run('/api/admin/pricing/documents', 'POST', { ...base, pasted_text: f.pasted })) setF({ ...f, pasted: '' });
    } finally { setBusy(false); }
  };
  const extract = async (docId: string) => { setBusy(true); await run(`/api/admin/pricing/documents/${docId}/extract`, 'POST', {}); setBusy(false); };
  const go = (href: string) => { const a = document.createElement('a'); a.href = href; a.rel = 'noopener'; a.click(); };
  const download = async (docId: string) => { const r = await fetch(`/api/admin/pricing/documents/${docId}`); const ct = r.headers.get('content-type') ?? ''; if (ct.includes('json')) { const j = await r.json(); if (j.url) go(j.url); else setError(j.error); } else go(`/api/admin/pricing/documents/${docId}`); };
  return (
    <div className={card}>
      <h2 className="font-bold text-slate-900">Supplier quotes and competitor prices</h2>
      <p className="text-xs text-slate-500">Upload each reply as it is (Excel, CSV, PDF, photo) or paste the email text. The AI reads it into lines (JSON only; no client details are ever sent); every line needs your check before pricing uses it.</p>
      <div className="grid sm:grid-cols-4 gap-2">
        <select className={input} value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}><option value="supplier_quote">Supplier quote</option><option value="competitor_price">Competitor / market prices</option></select>
        {f.kind === 'supplier_quote'
          ? <select className={input} value={f.supplier_id} onChange={(e) => setF({ ...f, supplier_id: e.target.value })}><option value="">Supplier…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</select>
          : <input className={input} placeholder="Competitor or market source" value={f.competitor_name} onChange={(e) => setF({ ...f, competitor_name: e.target.value })} />}
        <input type="file" className="text-xs" accept=".xlsx,.csv,.pdf,.jpg,.jpeg,.png,.webp" onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
        <label className="text-xs text-slate-600 flex items-center gap-2"><input type="checkbox" checked={f.confirm} onChange={(e) => setF({ ...f, confirm: e.target.checked })} />No client name in this file (needed for photos and scans)</label>
      </div>
      {!file && <textarea className={input} rows={3} placeholder="…or paste the email text" value={f.pasted} onChange={(e) => setF({ ...f, pasted: e.target.value })} />}
      <button className={btn} disabled={busy || (!file && !f.pasted.trim())} onClick={upload}>Add</button>
      <ul className="divide-y divide-slate-100 text-sm">{d.documents.map((doc) => (
        <li key={doc.id} className="py-2 flex flex-wrap items-center justify-between gap-2" data-testid="pricing-document">
          <span>{doc.kind === 'supplier_quote' ? `Supplier ${suppliers.find((s) => s.id === doc.supplier_id)?.name ?? ''}` : `Competitor ${doc.competitor_name}`} · {doc.source_type}{doc.file_name ? ` · ${doc.file_name}` : ''} · <b>{doc.extraction_status}</b>{doc.extraction_note && <span className="block text-xs text-slate-500">{doc.extraction_note}</span>}</span>
          <span className="flex gap-1"><button className={btnGhost} disabled={busy} onClick={() => extract(doc.id)}>Read with AI</button><button className={btnGhost} onClick={() => download(doc.id)}>Download</button></span>
        </li>))}</ul>
    </div>
  );
}

const QFIELDS = ['supplier_description', 'pcs_per_inner_pack', 'inner_packs_per_case', 'pcs_per_case', 'price_per_inner_pack', 'price_per_case', 'currency', 'incoterm', 'moq_qty', 'moq_unit', 'lead_time_days', 'valid_until', 'spec_note'] as const;
function QuoteLines({ d, allItems, run, busy }: { d: Data; allItems: Item[]; run: Run; busy: boolean }) {
  const [edit, setEdit] = useState<{ id: string; v: Record<string, string> } | null>(null);
  const patch = (q: Quote, body: Record<string, unknown>) => run(`/api/admin/pricing/quote-lines/${q.id}`, 'PATCH', body);
  const saveEdit = async () => {
    if (!edit) return; const reason = ask('What was corrected and why?'); if (!reason) return;
    const body: Record<string, unknown> = { action: 'edit', reason };
    for (const [k, v] of Object.entries(edit.v)) body[k] = v.trim() === '' ? null : /^(pcs_|inner_|moq_qty|lead_)/.test(k) ? Number(v) : v.trim();
    if (await run(`/api/admin/pricing/quote-lines/${edit.id}`, 'PATCH', body)) setEdit(null);
  };
  return (
    <div className={card} data-testid="pricing-quote-lines">
      <h2 className="font-bold text-slate-900">Supplier lines <span className="text-xs font-normal text-slate-500">✓ found at the source · ✗ not found there · 👁 read from a scan or typed: check by eye</span></h2>
      <div className="overflow-x-auto"><table className="w-full text-xs">
        <thead className="text-left text-[10px] font-black text-slate-400 uppercase"><tr><th className="p-1.5">Supplier</th><th className="p-1.5">Quoted</th><th className="p-1.5">Item / spec</th><th className="p-1.5">Pack / case</th><th className="p-1.5">Prices</th><th className="p-1.5">Terms</th><th className="p-1.5">Status</th><th /></tr></thead>
        <tbody>{d.quotes.map((q) => (
          <tr key={q.id} className="border-t border-slate-100 align-top" data-testid="pricing-quote-line">
            <td className="p-1.5 whitespace-nowrap">{q.supplier_name}</td>
            <td className="p-1.5">{q.supplier_description}<div className="text-slate-400">{mark(q.sources.supplier_description)}</div></td>
            <td className="p-1.5">
              <select className="border rounded px-1" value={q.master_item_id ?? ''} disabled={busy} onChange={(e) => { const reason = ask('Why this item?'); if (reason) patch(q, { action: 'edit', master_item_id: e.target.value || null, reason }); }}><option value="">(not matched)</option>{allItems.map((i) => <option key={i.id} value={i.id}>{i.code}</option>)}</select>
              <select className="border rounded px-1 mt-1 block" value={q.spec_match ?? ''} disabled={busy} onChange={(e) => { const reason = ask('Why this spec match?'); if (reason) patch(q, { action: 'edit', spec_match: e.target.value || null, reason }); }}><option value="">spec?</option><option value="exact">exact</option><option value="partial">partial</option><option value="different">different</option></select>
              {q.spec_note && <div className="text-slate-500">{q.spec_note}</div>}
            </td>
            <td className="p-1.5">{q.pcs_per_inner_pack ?? '?'} / {q.pcs_per_case ?? (q.inner_packs_per_case ? `${q.inner_packs_per_case} packs` : '?')} {q.unit ?? ''}<div className="text-slate-400">{mark(q.sources.pcs_per_inner_pack)} {mark(q.sources.pcs_per_case)}</div></td>
            <td className="p-1.5">{q.price_per_inner_pack ? `${q.price_per_inner_pack} /pack` : ''} {q.price_per_case ? `${q.price_per_case} /case` : ''} {q.currency ?? '(currency?)'}{q.price_estimated && <b className="text-amber-700"> estimated</b>}
              <div className="text-slate-400">{mark(q.sources.price_per_inner_pack)} {mark(q.sources.price_per_case)}</div>
              {q.price_per_inner_pack && q.price_per_case && <div>{q.confirmed_price_basis ? `confirmed: ${q.confirmed_price_basis}` : <button className="underline" onClick={() => { const basis = window.prompt('Which price did the supplier confirm? inner_pack or case'); const reason = basis && ask('How was it confirmed?'); if (basis && reason) patch(q, { action: 'confirm_basis', basis, reason }); }}>confirm which price</button>}</div>}
            </td>
            <td className="p-1.5">{q.incoterm ?? 'Incoterm?'} · MOQ {q.moq_qty ? `${q.moq_qty} ${q.moq_unit}` : '?'} · lead {q.lead_time_days ?? '?'} d{q.valid_until && ` · valid to ${q.valid_until}`}</td>
            <td className="p-1.5"><b>{q.status}</b>{q.checked_by_email && <div className="text-slate-400">{q.checked_by_email}</div>}</td>
            <td className="p-1.5 space-y-1">
              {q.status === 'extracted' && <button className={btnGhost} disabled={busy} data-testid="pricing-check-line" onClick={() => { const needs = Object.values(q.sources).some((s) => s.verified === false); const reason = needs ? ask('A value was not found in the source. Checked against the file? Say so:') : undefined; if (!needs || reason) patch(q, { action: 'check', reason }); }}>Check</button>}
              {q.status !== 'rejected' && <button className={btnGhost} disabled={busy} onClick={() => { const reason = ask('Why reject this line?'); if (reason) patch(q, { action: 'reject', reason }); }}>Reject</button>}
              <button className={btnGhost} onClick={() => setEdit({ id: q.id, v: Object.fromEntries(QFIELDS.map((k) => [k, q[k] === null || q[k] === undefined ? '' : String(q[k])])) })}>Edit</button>
            </td>
          </tr>))}</tbody>
      </table></div>
      {edit && <div className="grid sm:grid-cols-4 gap-2 bg-slate-50 p-3 rounded-xl">{QFIELDS.map((k) => <label key={k} className="space-y-1"><span className={label}>{k.replace(/_/g, ' ')}</span><input className={input} value={edit.v[k]} onChange={(e) => setEdit({ ...edit, v: { ...edit.v, [k]: e.target.value } })} /></label>)}<div className="flex gap-2 items-end"><button className={btn} onClick={saveEdit}>Save correction</button><button className={btnGhost} onClick={() => setEdit(null)}>Cancel</button></div></div>}
    </div>
  );
}

function MarketLines({ market, allItems, itemCode, run, busy }: { market: Market[]; allItems: Item[]; itemCode: (m: string | null) => string; run: Run; busy: boolean }) {
  const patch = (m: Market, body: Record<string, unknown>) => run(`/api/admin/pricing/market-prices/${m.id}`, 'PATCH', body);
  return (
    <div className={card} data-testid="pricing-market-lines">
      <h2 className="font-bold text-slate-900">Competitor and market prices for these items</h2>
      <div className="overflow-x-auto"><table className="w-full text-xs">
        <thead className="text-left text-[10px] font-black text-slate-400 uppercase"><tr><th className="p-1.5">Item</th><th className="p-1.5">Source</th><th className="p-1.5">Description</th><th className="p-1.5">Price</th><th className="p-1.5">Date</th><th className="p-1.5">Status</th><th /></tr></thead>
        <tbody>{market.map((m) => (
          <tr key={m.id} className="border-t border-slate-100 align-top">
            <td className="p-1.5"><select className="border rounded px-1" value={m.master_item_id ?? ''} disabled={busy} onChange={(e) => { const reason = ask('Why this item?'); if (reason) patch(m, { action: 'edit', master_item_id: e.target.value || null, reason }); }}><option value="">(not matched)</option>{allItems.map((i) => <option key={i.id} value={i.id}>{i.code}</option>)}</select><div className="text-slate-400">{itemCode(m.master_item_id)}</div></td>
            <td className="p-1.5">{m.source_name}</td>
            <td className="p-1.5">{m.description}{m.assumed_note && <div className="text-amber-700">{m.assumed_note}</div>}</td>
            <td className="p-1.5">{m.currency ?? '?'} {m.price ?? '?'} per {m.price_basis} of {m.price_basis === 'case' ? m.case_qty ?? '?' : m.pack_qty ?? '?'}<div className="text-slate-400">{mark(m.sources.price)}</div></td>
            <td className="p-1.5">{m.date_checked ?? '?'}{m.stale && <b className="text-amber-700"> STALE</b>}</td>
            <td className="p-1.5"><b>{m.status}</b></td>
            <td className="p-1.5 space-x-1 whitespace-nowrap">{m.status === 'extracted' && <button className={btnGhost} disabled={busy} onClick={() => patch(m, { action: 'check' })}>Check</button>}{m.status !== 'rejected' && <button className={btnGhost} disabled={busy} onClick={() => { const reason = ask('Why reject this price?'); if (reason) patch(m, { action: 'reject', reason }); }}>Reject</button>}</td>
          </tr>))}</tbody>
      </table></div>
    </div>
  );
}

function ReviewCard({ l, reqId, run, busy }: { l: LineRes; reqId: string; run: Run; busy: boolean }) {
  const a = l.analysis, p = a.price, st = l.status.status;
  const url = `/api/admin/pricing/requests/${reqId}/lines/${l.line.id}/review`;
  const act = (body: Record<string, unknown>) => run(url, 'POST', { ...body, inputs_sha256: l.inputs_sha256 });
  const colour = st === 'approved' ? 'bg-emerald-50 text-emerald-800' : st === 'rejected' ? 'bg-slate-100 text-slate-600' : st === 'awaiting_manager' ? 'bg-amber-50 text-amber-800' : 'bg-blue-50 text-blue-800';
  return (
    <div className={card} data-testid="pricing-line-card" data-item={a.item_code}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h3 className="font-bold text-slate-900">{a.client_item} <span className="text-xs text-slate-400">{a.item_code}</span></h3>
          <p className="text-xs text-slate-500">Client pack {a.client_pack_qty} {a.unit === 'pair' ? 'pairs' : a.unit === 'lb' ? 'lb' : 'pieces'} · case {a.case_qty ?? '?'} ({a.packs_per_case ?? '?'} packs) · {a.annual_qty ? `${a.annual_qty.toLocaleString('en-CA')} a year` : 'annual quantity missing'}</p></div>
        <span className={`px-2 py-1 rounded-lg text-xs font-bold ${colour}`} data-testid="pricing-status">{st.replace('_', ' ')}{l.status.price_per_pack ? ` · $${l.status.price_per_pack}` : ''}{l.state.decision_stale ? ' · inputs changed since the decision' : ''}</span>
      </div>
      <div className="overflow-x-auto"><table className="w-full text-xs">
        <thead className="text-left text-[10px] font-black text-slate-400 uppercase"><tr><th className="p-1">#</th><th className="p-1">Supplier</th><th className="p-1">Spec</th><th className="p-1">Per piece (quoted)</th><th className="p-1">Landed CAD / piece</th><th className="p-1">Landed / client pack</th><th className="p-1">MOQ · lead</th><th className="p-1">Flags</th><th /></tr></thead>
        <tbody>{a.quotes.map((q) => (
          <tr key={q.id} className={`border-t border-slate-100 align-top ${q.id === a.best ? 'bg-emerald-50/60 font-semibold' : ''} ${q.excluded ? 'opacity-50' : ''}`} data-testid="pricing-supplier-row" data-best={q.id === a.best ? 'yes' : 'no'}>
            <td className="p-1">{q.rank ?? '–'}{q.tie && ' (tie)'}</td><td className="p-1">{q.supplier_name}<div className="font-normal text-slate-500">{q.supplier_description}</div></td>
            <td className="p-1">{q.spec_match ?? '?'}{q.spec_note && <div className="font-normal text-slate-500">{q.spec_note}</div>}</td>
            <td className="p-1">{q.per_piece ?? '–'} {q.currency}{q.per_piece_from_pack && q.per_piece_from_case && q.per_piece_from_pack !== q.per_piece_from_case && <div className="font-normal text-slate-500">pack {q.per_piece_from_pack} / case {q.per_piece_from_case}</div>}</td>
            <td className="p-1">{q.landed_per_piece ?? '–'}</td><td className="p-1">{q.landed_per_client_pack ?? '–'}</td>
            <td className="p-1">{q.moq_pieces?.toLocaleString('en-CA') ?? '?'} · {q.lead_time_days ?? '?'} d</td>
            <td className="p-1 font-normal">{q.flags.join(', ')}{(q.excluded || q.skipped) && <div className="text-slate-500">{q.excluded ? `excluded: ${q.excluded}` : `skipped: ${q.skipped}`}</div>}</td>
            <td className="p-1">{q.status === 'checked' && q.landed_per_piece && q.id !== a.best && st === 'open' && <button className={btnGhost} disabled={busy} onClick={() => { const reason = ask('Why choose this supplier instead?'); if (reason) act({ action: 'choose_supplier', quote_line_id: q.id, reason }); }}>Choose</button>}</td>
          </tr>))}</tbody>
      </table></div>
      <p className="text-xs text-slate-600">{a.best_reason}</p>
      <p className="text-xs text-slate-600" data-testid="pricing-competitor">{a.competitor ? <>Competitor: <b>{a.competitor.source}</b> {a.competitor.description} · {a.competitor.per_piece_cad} CAD per piece ({a.competitor.per_client_pack_cad} per client pack) · {a.competitor.date_checked}{a.competitor.stale && <b className="text-amber-700"> STALE</b>}{a.competitor.assumed_note && <span className="text-amber-700"> · {a.competitor.assumed_note}</span>}</> : 'No competitor price.'}</p>
      {p && (
        <div className="grid sm:grid-cols-5 gap-2 text-xs" data-testid="pricing-prices">
          <div className="bg-slate-50 rounded-lg p-2">Landed<div className="font-bold">{p.landed_per_piece}</div></div>
          <div className="bg-slate-50 rounded-lg p-2">Target<div className="font-bold">{p.target_per_piece}</div></div>
          <div className="bg-slate-50 rounded-lg p-2">Cap<div className="font-bold">{p.cap_per_piece ?? '–'}</div></div>
          <div className="bg-slate-50 rounded-lg p-2">Floor<div className="font-bold">{p.floor_per_piece}</div></div>
          <div className="bg-emerald-50 rounded-lg p-2">Recommended<div className="font-black text-base" data-testid="pricing-recommended">${p.recommended_per_client_pack}</div><div>per pack · {p.recommended_per_case ? `$${p.recommended_per_case} per case` : 'case ?'} · margin {p.margin_pct}%{p.under_competitor_pct && ` · ${p.under_competitor_pct}% under competitor`}{p.rounding === 'up_to_floor' && ' · rounded up to keep the minimum margin'}{p.annual_sell_value_cad && ` · CAD ${p.annual_sell_value_cad} a year`}</div></div>
        </div>)}
      <ul className="text-xs space-y-1" data-testid="pricing-flags">{a.flags.map((f) => (
        <li key={f.code} className={f.level === 'hold' && !f.cleared ? 'text-red-700' : 'text-slate-600'}><b>{f.code}</b>{f.level === 'hold' && (f.cleared ? ` (hold cleared by ${f.cleared.by}: ${f.cleared.reason})` : ' (HOLD)')} · {f.message}
          {f.level === 'hold' && !f.cleared && a.holds_open.includes(f.code) && st === 'open' && <button className="ml-2 underline" disabled={busy} onClick={() => { const reason = ask(`Why can ${f.code} be cleared?`); if (reason) act({ action: 'clear_hold', hold_code: f.code, reason }); }}>clear</button>}</li>))}</ul>
      {l.status.manager_reasons.length > 0 && <p className="text-xs text-amber-800">Manager sign-off (a second admin): {l.status.manager_reasons.join(' ')}</p>}
      {a.questions.length > 0 && <div className="text-xs" data-testid="pricing-questions"><b>Questions for suppliers</b><ul className="list-disc pl-5">{a.questions.map((q) => <li key={q}>{q}</li>)}</ul></div>}
      <div className="flex flex-wrap gap-2">
        {st === 'open' && p && <button className={btn} disabled={busy || a.holds_open.length > 0} data-testid="pricing-accept" onClick={() => act({ action: 'accept', price_per_pack: p.recommended_per_client_pack })}>Accept ${p.recommended_per_client_pack}</button>}
        {st === 'open' && p && <button className={btnGhost} disabled={busy || a.holds_open.length > 0} onClick={() => { const price = window.prompt('Price per client pack (CAD, e.g. 12.34)'); const reason = price && ask('Why this price?'); if (price && reason) act({ action: 'adjust', price_per_pack: price, reason }); }}>Adjust…</button>}
        {st === 'open' && a.option && <button className={btnGhost} disabled={busy || a.holds_open.length > 0} data-testid="pricing-option" onClick={() => act({ action: 'adjust', price_per_pack: a.option!.per_client_pack, reason: `Reviewer option: ${a.option!.reason}` })}>Use competitor −10%: ${a.option.per_client_pack} (margin {a.option.margin_pct}%)</button>}
        {st === 'awaiting_manager' && <button className={btn} disabled={busy} data-testid="pricing-signoff" onClick={() => act({ action: 'manager_signoff' })}>Manager sign-off</button>}
        {st !== 'rejected' && <button className={btnGhost} disabled={busy} onClick={() => { const reason = ask('Why reject this line?'); if (reason) act({ action: 'reject', reason }); }}>Reject</button>}
        {(st !== 'open' || l.state.decision_stale) && <button className={btnGhost} disabled={busy} onClick={() => { const reason = ask('Why reopen?'); if (reason) act({ action: 'reopen', reason }); }}>Reopen</button>}
      </div>
    </div>
  );
}
