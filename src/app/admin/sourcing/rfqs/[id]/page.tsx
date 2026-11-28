'use client';
import { useCallback, useEffect, useState } from 'react';
import { useParams } from 'next/navigation';
import Link from 'next/link';
import { supabaseBrowser } from '@/lib/supabase-browser';
import { api, btn, btnGhost, card, input, label, ErrorText } from '../../ui';

// One RFQ (2026-11-27, admin only). Draft: edit the text, standards and customer link; tick "checked text, no customer
// details" (the automatic warning looks for the linked customer's name and code); invite suppliers; upload files and
// release each one after checking it; open. Then: extend (with a reason), close, RIVIX's landed-cost assumptions, the
// comparison (fixed formula: landed cost per unit, then lead time, then submission time), document review and the award.
type Warn = { field: string; found: string };
type FileRow = { id: string; kind: string; display_name: string; file_size: number; released_at: string | null; released_by_email: string | null; withdrawn_at: string | null; withdrawn_by_email: string | null };
type Detail = {
  rfq: Record<string, unknown> & { id: string; number: string; title: string; spec: string; quantity: number; unit: string; status: string; closes_at: string; required_by: string | null; delivery_region: string | null; preferred_incoterm: string | null; text_checked_at: string | null; text_checked_by_email: string | null; size_mix: Array<{ size: string; qty: number }> };
  admin: { customer_id: string | null; internal_notes: string | null; cost_assumptions: Record<string, unknown> | null; customer: { company_name: string; customer_code: string } | null } | null;
  standards: Array<{ standard_id: string; standard: { designation: string } | null }>;
  files: FileRow[];
  invitations: Array<{ supplier_id: string; first_viewed_at: string | null; revoked_at: string | null; revoked_by_email: string | null; supplier: { code: string; name: string } | null }>;
  bids: Array<{ id: string; supplier_id: string; current_revision: number }>;
  award: { id: string; bid_id: string; reason: string; amount_cad: number | null; awarded_by_email: string; awarded_at: string; approval_status: string; second_approver_email: string | null } | null;
  warnings: Warn[];
};
type CmpBid = { id: string; supplier: { code: string; name: string } | null; current_revision: number; revisions: Array<Record<string, unknown>>; documents: Array<{ id: string; display_name: string; document_type: string; status: string; issuing_body: string | null; expires_on: string | null; standard_id: string | null }>; evaluation: { rank: number | null; landed_unit_cad: string | null; landed_order_cents: string | null; total_lead_days: number; disqualified: boolean; disqualify_reasons: string[]; flags: string[]; revision: number } | null };
const when = (v: string | null | undefined) => (v ? new Date(v).toLocaleString('en-CA') : '');
const local = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16); };

export default function RfqAdminPage() {
  const { id } = useParams<{ id: string }>();
  const [d, setD] = useState<Detail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [note, setNote] = useState<string | null>(null);
  const [edit, setEdit] = useState<Record<string, string>>({});
  const [suppliers, setSuppliers] = useState<Array<{ id: string; code: string; name: string; active: boolean }>>([]);
  const [standards, setStandards] = useState<Array<{ id: string; designation: string }>>([]);
  const [customers, setCustomers] = useState<Array<{ id: string; company_name: string; customer_code: string }>>([]);
  const [cmp, setCmp] = useState<CmpBid[] | null>(null);
  const [costs, setCosts] = useState('');
  const [awardForm, setAwardForm] = useState({ bid_id: '', reason: '' });
  const [ext, setExt] = useState({ closes_at: '', reason: '' });
  const [fileKind, setFileKind] = useState('drawing');
  const [pastDeadline, setPastDeadline] = useState(false);
  const load = useCallback(() => api<Detail>(`/api/admin/rfqs/${id}`).then((r) => {
    if (!r.ok) { setError(r.error); return; }
    setD(r.data);
    const x = r.data.rfq;
    setPastDeadline(Date.parse(x.closes_at) <= Date.now());
    setEdit({ title: x.title, spec: x.spec ?? '', quantity: String(x.quantity), unit: x.unit, required_by: x.required_by ?? '', delivery_region: x.delivery_region ?? '', preferred_incoterm: x.preferred_incoterm ?? '', size_mix: (x.size_mix ?? []).map((s) => `${s.size}:${s.qty}`).join(', '), internal_notes: r.data.admin?.internal_notes ?? '', customer_id: r.data.admin?.customer_id ?? '', standard_ids: r.data.standards.map((s) => s.standard_id).join(',') });
    setCosts(JSON.stringify(r.data.admin?.cost_assumptions ?? {}, null, 2));
    setExt({ closes_at: local(x.closes_at), reason: '' });
    if (r.data.bids.some((b) => b.current_revision > 0)) api<{ bids: CmpBid[] }>(`/api/admin/rfqs/${id}/comparison`).then((c) => c.ok && setCmp(c.data.bids));
  }), [id]);
  useEffect(() => {
    load();
    api<{ suppliers: Array<{ id: string; code: string; name: string; active: boolean }> }>('/api/admin/suppliers').then((r) => r.ok && setSuppliers(r.data.suppliers.filter((s) => s.active)));
    api<{ standards: Array<{ id: string; designation: string }> }>('/api/admin/standards').then((r) => r.ok && setStandards(r.data.standards));
    api<{ customers: Array<{ id: string; company_name: string; customer_code: string }> }>('/api/admin/customers').then((r) => r.ok && setCustomers(r.data.customers));
  }, [load]);
  const run = async (url: string, method: string, body?: unknown, ok?: string) => {
    const r = await api<Record<string, unknown>>(url, method, body);
    if (!r.ok) { setError(r.error); return null; }
    setError(null); if (ok) setNote(ok); await load(); return r.data;
  };
  if (!d) return error ? <ErrorText error={error} /> : <p className="text-sm text-slate-400">Loading…</p>;
  const draft = d.rfq.status === 'draft';
  const selStd = new Set(edit.standard_ids ? edit.standard_ids.split(',') : []);
  const invited = new Set(d.invitations.map((i) => i.supplier_id));
  return (
    <div className="space-y-5">
      <Link href="/admin/sourcing/rfqs" className="text-xs font-bold text-slate-500">← RFQs</Link>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-xl font-black text-slate-900"><span className="font-mono">{d.rfq.number}</span> · {d.rfq.title}</h2>
        <span className="px-3 py-1 rounded-full bg-slate-100 text-sm font-bold" data-testid="rfq-status">{d.rfq.status}</span>
      </div>
      <ErrorText error={error} />
      {note && <p className="text-sm text-emerald-700">{note}</p>}
      {d.warnings.length > 0 && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-800" data-testid="customer-warning">
          <p className="font-bold">The customer&apos;s name or code appears in this RFQ:</p>
          <ul className="list-disc pl-5">{d.warnings.map((w, i) => <li key={i}>{w.field}: &quot;{w.found}&quot;</li>)}</ul>
        </div>
      )}

      <div className={card}>
        <h3 className="font-bold">Request {draft ? '(draft: editable)' : '(locked: the text cannot change once open)'}</h3>
        <div className="grid sm:grid-cols-3 gap-3">
          <label className="space-y-1 sm:col-span-2"><span className={label}>Title</span><input disabled={!draft} className={input} value={edit.title ?? ''} onChange={(e) => setEdit({ ...edit, title: e.target.value })} /></label>
          <label className="space-y-1"><span className={label}>Quantity / unit</span><div className="flex gap-2"><input disabled={!draft} className={input} value={edit.quantity ?? ''} onChange={(e) => setEdit({ ...edit, quantity: e.target.value })} /><select disabled={!draft} className={input} value={edit.unit} onChange={(e) => setEdit({ ...edit, unit: e.target.value })}><option>piece</option><option>pair</option></select></div></label>
          <label className="space-y-1 sm:col-span-3"><span className={label}>Specification</span><textarea disabled={!draft} rows={5} className={input} value={edit.spec ?? ''} onChange={(e) => setEdit({ ...edit, spec: e.target.value })} /></label>
          <label className="space-y-1"><span className={label}>Sizes (size:qty, …)</span><input disabled={!draft} className={input} value={edit.size_mix ?? ''} onChange={(e) => setEdit({ ...edit, size_mix: e.target.value })} /></label>
          <label className="space-y-1"><span className={label}>Required by</span><input disabled={!draft} type="date" className={input} value={edit.required_by ?? ''} onChange={(e) => setEdit({ ...edit, required_by: e.target.value })} /></label>
          <label className="space-y-1"><span className={label}>Delivery region</span><input disabled={!draft} className={input} value={edit.delivery_region ?? ''} onChange={(e) => setEdit({ ...edit, delivery_region: e.target.value })} /></label>
          <label className="space-y-1"><span className={label}>Preferred Incoterm</span><select disabled={!draft} className={input} value={edit.preferred_incoterm ?? ''} onChange={(e) => setEdit({ ...edit, preferred_incoterm: e.target.value })}><option value="">—</option>{['EXW', 'FOB', 'CIF', 'DDP'].map((x) => <option key={x}>{x}</option>)}</select></label>
          <div className="space-y-1 sm:col-span-2"><span className={label}>Required certifications</span>
            <div className="flex flex-wrap gap-2">{standards.map((s) => <label key={s.id} className="text-xs flex items-center gap-1"><input type="checkbox" disabled={!draft} checked={selStd.has(s.id)} onChange={(e) => { const n = new Set(selStd); if (e.target.checked) n.add(s.id); else n.delete(s.id); setEdit({ ...edit, standard_ids: [...n].join(',') }); }} />{s.designation}</label>)}</div>
          </div>
        </div>
        <div className="border-t border-slate-100 pt-3 grid sm:grid-cols-2 gap-3">
          <p className="sm:col-span-2 text-xs text-slate-500">Admin only, never shown to suppliers:</p>
          <label className="space-y-1"><span className={label}>Customer (internal link)</span><select className={input} value={edit.customer_id ?? ''} onChange={(e) => setEdit({ ...edit, customer_id: e.target.value })}><option value="">None</option>{customers.map((c) => <option key={c.id} value={c.id}>{c.customer_code} · {c.company_name}</option>)}</select></label>
          <label className="space-y-1"><span className={label}>Internal notes</span><input className={input} value={edit.internal_notes ?? ''} onChange={(e) => setEdit({ ...edit, internal_notes: e.target.value })} /></label>
        </div>
        <button className={btn} onClick={() => {
          const body: Record<string, unknown> = { customer_id: edit.customer_id || null, internal_notes: edit.internal_notes };
          if (draft) Object.assign(body, { title: edit.title, spec: edit.spec, quantity: Number(edit.quantity), unit: edit.unit, required_by: edit.required_by || null, delivery_region: edit.delivery_region, preferred_incoterm: edit.preferred_incoterm || null,
            size_mix: (edit.size_mix ?? '').split(',').map((p) => p.trim()).filter(Boolean).map((p) => { const [size, qty] = p.split(':'); return { size: (size ?? '').trim(), qty: Number(qty) }; }), standard_ids: [...selStd] });
          run(`/api/admin/rfqs/${id}`, 'PATCH', body, 'Saved.');
        }}>Save</button>
      </div>

      <div className={card}>
        <h3 className="font-bold">Steps</h3>
        <p className="text-sm">Text check: {d.rfq.text_checked_at ? <span className="text-emerald-700">checked by {d.rfq.text_checked_by_email} {when(d.rfq.text_checked_at)}</span> : <span className="text-amber-700">not checked</span>} · Closes {when(d.rfq.closes_at)}</p>
        <div className="flex flex-wrap gap-2">
          {draft && !d.rfq.text_checked_at && <button className={btnGhost} data-testid="text-check" onClick={async () => {
            if (!window.confirm('I checked the RFQ text and file names: no customer name, code, logo or other customer details.')) return;
            let r = await fetch(`/api/admin/rfqs/${id}/actions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'text_check' }) });
            if (r.status === 409) { const j = await r.json(); if (j.code !== 'customer_mentioned' || !window.confirm(`${j.error}\n\n${(j.warnings as Warn[]).map((w) => `${w.field}: "${w.found}"`).join('\n')}\n\nConfirm it is not identifying?`)) { setError(j.error); return; } r = await fetch(`/api/admin/rfqs/${id}/actions`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'text_check', acknowledge_warnings: true }) }); }
            if (!r.ok) setError((await r.json()).error); else { setError(null); load(); }
          }}>Checked text, no customer details</button>}
          {draft && <button className={btn} onClick={() => window.confirm('Open bidding? The text locks and invited suppliers can bid until the closing time.') && run(`/api/admin/rfqs/${id}/actions`, 'POST', { action: 'open' }, 'Opened.')}>Open bidding</button>}
          {d.rfq.status === 'open' && <button className={btnGhost} onClick={() => window.confirm('Close bidding now?') && run(`/api/admin/rfqs/${id}/actions`, 'POST', { action: 'close' }, 'Closed.')}>Close now</button>}
          {['draft', 'open', 'closed'].includes(d.rfq.status) && <button className={btnGhost} onClick={() => window.confirm('Cancel this RFQ? This cannot be undone.') && run(`/api/admin/rfqs/${id}/actions`, 'POST', { action: 'cancel' }, 'Cancelled.')}>Cancel RFQ</button>}
        </div>
        {['open', 'closed'].includes(d.rfq.status) && !d.award && (
          <div className="flex flex-wrap gap-2 items-end">
            <label className="space-y-1"><span className={label}>New closing time</span><input type="datetime-local" className={input} value={ext.closes_at} onChange={(e) => setExt({ ...ext, closes_at: e.target.value })} /></label>
            <label className="space-y-1 flex-1"><span className={label}>Reason (audited)</span><input className={input} value={ext.reason} onChange={(e) => setExt({ ...ext, reason: e.target.value })} /></label>
            <button className={btnGhost} onClick={() => run(`/api/admin/rfqs/${id}/actions`, 'POST', { action: 'extend', closes_at: new Date(ext.closes_at).toISOString(), reason: ext.reason }, 'Extended.')}>Extend</button>
          </div>
        )}
      </div>

      <div className={card}>
        <h3 className="font-bold">Invited suppliers</h3>
        <ul className="text-sm space-y-1">
          {d.invitations.map((i) => <li key={i.supplier_id}>{i.supplier?.code} · {i.supplier?.name} {i.revoked_at ? <span className="text-red-600">revoked by {i.revoked_by_email} {when(i.revoked_at)}</span> : <>{i.first_viewed_at ? <span className="text-slate-400">viewed {when(i.first_viewed_at)}</span> : null} <button className={btnGhost} onClick={() => window.confirm('Take this supplier off the RFQ? If they have opened it or bid, the invitation is revoked (kept on record).') && run(`/api/admin/rfqs/${id}/invitations/${i.supplier_id}`, 'DELETE')}>Remove</button></>}</li>)}
        </ul>
        {['draft', 'open'].includes(d.rfq.status) && (
          <select className={`${input} max-w-sm`} value="" onChange={(e) => e.target.value && run(`/api/admin/rfqs/${id}/invitations`, 'POST', { supplier_ids: [e.target.value] })}>
            <option value="">Invite a supplier…</option>{suppliers.filter((s) => !invited.has(s.id)).map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}
          </select>
        )}
      </div>

      <div className={card}>
        <h3 className="font-bold">Files</h3>
        <p className="text-xs text-slate-500">Files get a neutral name; the original name is never kept. Suppliers see a file only after you release it (&quot;checked, no customer details&quot;). Branding artwork can be released only after the award. Released files are never deleted; withdraw them instead.</p>
        <ul className="text-sm space-y-1">
          {d.files.map((f) => (
            <li key={f.id} className="flex flex-wrap gap-2 items-center" data-testid="rfq-file">
              <button className="text-rivix font-semibold" onClick={async () => { const r = await api<{ url: string }>(`/api/admin/rfqs/${id}/files/${f.id}`); if (r.ok) window.location.assign(r.data.url); }}>{f.display_name}</button>
              <span className="text-xs text-slate-400">{f.kind}</span>
              {f.withdrawn_at ? <span className="text-xs text-red-600">withdrawn by {f.withdrawn_by_email}</span> : f.released_at ? <span className="text-xs text-emerald-700">released by {f.released_by_email}</span> : <span className="text-xs text-amber-700">not released</span>}
              {!f.released_at && <><button className={btnGhost} onClick={() => window.confirm('Checked: this file has no customer name, code, logo or other customer details. Release it to invited suppliers?') && run(`/api/admin/rfqs/${id}/files/${f.id}`, 'POST', { action: 'release', checked: true })}>Release</button><button className={btnGhost} onClick={() => window.confirm('Delete this file?') && run(`/api/admin/rfqs/${id}/files/${f.id}`, 'DELETE')}>Delete</button></>}
              {f.released_at && !f.withdrawn_at && <button className={btnGhost} onClick={() => window.confirm('Withdraw this file? Suppliers stop seeing it; this cannot be undone.') && run(`/api/admin/rfqs/${id}/files/${f.id}`, 'POST', { action: 'withdraw' })}>Withdraw</button>}
            </li>
          ))}
        </ul>
        {d.rfq.status !== 'cancelled' && (
          <div className="flex flex-wrap gap-2 items-center">
            <select className={`${input} max-w-[180px]`} value={fileKind} onChange={(e) => setFileKind(e.target.value)}>{['drawing', 'image', 'spec_sheet', 'branding_artwork', 'other'].map((k) => <option key={k}>{k}</option>)}</select>
            <input type="file" accept="application/pdf,image/jpeg,image/png,image/webp,.xlsx" className="text-sm" onChange={async (e) => {
              const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
              const u = await api<{ path: string; token: string }>(`/api/admin/rfqs/${id}/files/upload-url`, 'POST', { size: f.size });
              if (!u.ok) { setError(u.error); return; }
              const up = await supabaseBrowser.storage.from('rfq-files').uploadToSignedUrl(u.data.path, u.data.token, f, { contentType: f.type || 'application/octet-stream' });
              if (up.error) { setError('The upload failed.'); return; }
              const r = await run(`/api/admin/rfqs/${id}/files`, 'POST', { path: u.data.path, kind: fileKind, original_name: f.name }, 'File added (not released yet).');
              const w = (r?.warnings as Warn[] | undefined) ?? [];
              if (w.length) window.alert(`Warning: the customer's name or code appears in ${w.map((x) => `${x.field} ("${x.found}")`).join(', ')}.`);
            }} />
          </div>
        )}
      </div>

      <div className={card}>
        <h3 className="font-bold">Landed-cost assumptions (RIVIX only)</h3>
        <p className="text-xs text-slate-500">Exchange rates (with source and date), freight mode, order costs, freight per supplier, duty, importer of record and transit days. Example: {'{"fx":[{"from":"USD","rate":"1.37","date":"2026-11-27","source":"Bank of Canada"}],"freightMode":"ocean","costs":{"freight":{"amount":"1800","currency":"USD"},"brokerage":{"amount":"250","currency":"CAD"}},"duty":{"hsCode":"6203.42","rate":"0.18"},"transitDays":35}'}</p>
        <textarea rows={8} className={`${input} font-mono text-xs`} value={costs} onChange={(e) => setCosts(e.target.value)} />
        <div className="flex gap-2">
          <button className={btnGhost} onClick={() => { let b: unknown; try { b = JSON.parse(costs || '{}'); } catch { setError('The assumptions are not valid JSON.'); return; } run(`/api/admin/rfqs/${id}/cost-assumptions`, 'PUT', b, 'Assumptions saved.'); }}>Save assumptions</button>
          <button className={btn} onClick={() => run(`/api/admin/rfqs/${id}/evaluate`, 'POST', {}, 'Evaluated.')}>Evaluate bids</button>
        </div>
      </div>

      {cmp && (
        <div className={card}>
          <h3 className="font-bold">Comparison (admin only)</h3>
          <p className="text-xs text-slate-500">Fixed ranking: lowest landed cost per unit (CAD), then shorter total lead time, then earlier submission. A missing required certification or expired validity disqualifies.</p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm" data-testid="comparison">
              <thead className="text-left text-[10px] font-black text-slate-400 uppercase tracking-widest"><tr><th className="p-2">Rank</th><th className="p-2">Supplier</th><th className="p-2">Bid (rev.)</th><th className="p-2">Landed / unit CAD</th><th className="p-2">Landed order CAD</th><th className="p-2">Lead days</th><th className="p-2">Flags</th><th className="p-2">Documents</th></tr></thead>
              <tbody>
                {cmp.map((b) => {
                  const r = b.revisions[0] ?? {};
                  const e = b.evaluation;
                  return (
                    <tr key={b.id} className={`border-t border-slate-100 ${e?.disqualified ? 'bg-red-50' : ''}`}>
                      <td className="p-2 font-bold">{e?.disqualified ? 'DQ' : e?.rank ?? '—'}</td>
                      <td className="p-2">{b.supplier?.code} · {b.supplier?.name}</td>
                      <td className="p-2">{String(r.unit_price)} {String(r.currency)}/{String(r.price_unit)} {String(r.incoterm)} (r{b.current_revision}){e && e.revision !== b.current_revision ? <span className="text-amber-700"> re-evaluate</span> : null}</td>
                      <td className="p-2">{e?.landed_unit_cad ?? '—'}</td>
                      <td className="p-2">{e?.landed_order_cents ? (Number(e.landed_order_cents) / 100).toFixed(2) : '—'}</td>
                      <td className="p-2">{e?.total_lead_days ?? ''}</td>
                      <td className="p-2 text-xs">{[...(e?.disqualify_reasons ?? []).map((x) => `DQ: ${x}`), ...(e?.flags ?? [])].join('; ')}</td>
                      <td className="p-2 text-xs space-y-1">{b.documents.map((x) => (
                        <div key={x.id}>
                          <button className="text-rivix" onClick={async () => { const q = await api<{ url: string }>(`/api/admin/bid-documents/${x.id}`); if (q.ok) window.location.assign(q.data.url); }}>{x.display_name}</button> {x.status}
                          {x.status === 'uploaded' && <> <button className={btnGhost} onClick={() => run(`/api/admin/bid-documents/${x.id}`, 'PATCH', { action: 'verify' })}>Verify</button> <button className={btnGhost} onClick={() => { const reason = window.prompt('Reason (the supplier sees it)'); if (reason) run(`/api/admin/bid-documents/${x.id}`, 'PATCH', { action: 'reject', reason }); }}>Reject</button></>}
                        </div>
                      ))}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <div className={card}>
        <h3 className="font-bold">Award</h3>
        {d.award ? (
          <div className="text-sm space-y-1" data-testid="award">
            <p>Awarded by {d.award.awarded_by_email} {when(d.award.awarded_at)}: {d.award.reason}</p>
            <p>Status: {d.award.approval_status}{d.award.second_approver_email ? ` (approved by ${d.award.second_approver_email})` : ''}</p>
            {d.award.approval_status === 'pending_second_approval' && <button className={btn} onClick={() => window.confirm('Approve this award?') && run(`/api/admin/rfqs/${id}/award`, 'POST', { action: 'approve' }, 'Approved.')}>Approve (second admin)</button>}
          </div>
        ) : d.rfq.status === 'closed' || (d.rfq.status === 'open' && pastDeadline) ? (
          <div className="flex flex-wrap gap-2 items-end">
            <label className="space-y-1"><span className={label}>Bid</span><select className={input} value={awardForm.bid_id} onChange={(e) => setAwardForm({ ...awardForm, bid_id: e.target.value })}><option value="">Choose…</option>{(cmp ?? []).filter((b) => !b.evaluation?.disqualified).map((b) => <option key={b.id} value={b.id}>{b.supplier?.code} (rank {b.evaluation?.rank ?? '—'})</option>)}</select></label>
            <label className="space-y-1 flex-1"><span className={label}>Reason (required)</span><input className={input} value={awardForm.reason} onChange={(e) => setAwardForm({ ...awardForm, reason: e.target.value })} /></label>
            <button className={btn} disabled={!awardForm.bid_id || !awardForm.reason.trim()} onClick={() => window.confirm('Award this RFQ? The chosen supplier sees "awarded", the others "closed, not awarded".') && run(`/api/admin/rfqs/${id}/award`, 'POST', { action: 'award', ...awardForm }, 'Awarded.')}>Award</button>
          </div>
        ) : <p className="text-sm text-slate-500">Award after bidding closes.</p>}
      </div>
    </div>
  );
}
