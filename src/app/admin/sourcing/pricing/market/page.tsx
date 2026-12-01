'use client';
import { useEffect, useState } from 'react';
import { api, btn, btnGhost, card, input, label } from '../../ui';
import { PricingTabs } from '../tabs';

// Market and competitor prices (SOP 4.4; 2026-12-01, admin only). Prices older than the assumptions' limit (90 days) are
// marked stale. A price is used for pricing only once checked.
type P = { id: string; master_item_id: string | null; source_name: string; description: string; pack_qty: number | null; case_qty: number | null; price: string | null; price_basis: string; currency: string | null; date_checked: string | null; assumed_note: string | null; status: string; stale: boolean; item: { code: string } | null };
type Item = { id: string; code: string; description: string };
export default function MarketPrices() {
  const [rows, setRows] = useState<P[] | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [f, setF] = useState({ master_item_id: '', source_name: '', description: '', pack_qty: '', case_qty: '', price: '', price_basis: 'pack', currency: 'CAD', date_checked: '', assumed_note: '' });
  const [error, setError] = useState<string | null>(null);
  const load = () => api<{ prices: P[] }>('/api/admin/pricing/market-prices').then((r) => (r.ok ? setRows(r.data.prices) : setError(r.error)));
  useEffect(() => { load(); api<{ items: Item[] }>('/api/admin/pricing/master-items').then((r) => r.ok && setItems(r.data.items)); }, []);
  const add = async () => {
    const r = await api('/api/admin/pricing/market-prices', 'POST', { ...f, master_item_id: f.master_item_id || null, pack_qty: f.pack_qty || null, case_qty: f.case_qty || null, price: f.price || null, date_checked: f.date_checked || null, assumed_note: f.assumed_note || null });
    if (!r.ok) { setError(r.error); return; }
    setError(null); load();
  };
  const act = async (id: string, action: string) => {
    const reason = action === 'reject' ? window.prompt('Why is this price rejected?') : undefined;
    if (action === 'reject' && !reason) return;
    const r = await api(`/api/admin/pricing/market-prices/${id}`, 'PATCH', { action, reason });
    if (!r.ok) setError(r.error); else load();
  };
  return (
    <div className="space-y-4">
      <PricingTabs />
      <div className={card}>
        <h2 className="font-bold text-slate-900">Add a price by hand</h2>
        <div className="grid sm:grid-cols-5 gap-3">
          <label className="space-y-1"><span className={label}>Item</span><select className={input} value={f.master_item_id} onChange={(e) => setF({ ...f, master_item_id: e.target.value })}><option value="">(choose)</option>{items.map((i) => <option key={i.id} value={i.id}>{i.code}</option>)}</select></label>
          {(['source_name', 'description', 'pack_qty', 'case_qty', 'price', 'currency', 'date_checked', 'assumed_note'] as const).map((k) => <label key={k} className="space-y-1"><span className={label}>{k.replace(/_/g, ' ')}</span><input className={input} type={k === 'date_checked' ? 'date' : 'text'} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>)}
          <label className="space-y-1"><span className={label}>Price is per</span><select className={input} value={f.price_basis} onChange={(e) => setF({ ...f, price_basis: e.target.value })}><option value="pack">pack</option><option value="case">case</option></select></label>
        </div>
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
        <button className={btn} onClick={add}>Add</button>
      </div>
      <div className={card}>
        <h2 className="font-bold text-slate-900">Competitor and market prices</h2>
        {rows === null ? <p className="text-sm text-slate-400">Loading…</p> : (
          <div className="overflow-x-auto"><table className="w-full text-xs">
            <thead className="text-left text-[10px] font-black text-slate-400 uppercase"><tr><th className="p-1.5">Item</th><th className="p-1.5">Source</th><th className="p-1.5">Description</th><th className="p-1.5">Price</th><th className="p-1.5">Per</th><th className="p-1.5">Date</th><th className="p-1.5">Status</th><th /></tr></thead>
            <tbody>{rows.map((p) => (
              <tr key={p.id} className="border-t border-slate-100 align-top">
                <td className="p-1.5">{p.item?.code ?? '–'}</td><td className="p-1.5">{p.source_name}</td><td className="p-1.5">{p.description}{p.assumed_note && <div className="text-amber-700">{p.assumed_note}</div>}</td>
                <td className="p-1.5">{p.currency} {p.price ?? '–'}</td><td className="p-1.5">{p.price_basis} of {p.price_basis === 'case' ? p.case_qty ?? '?' : p.pack_qty ?? '?'}</td>
                <td className="p-1.5">{p.date_checked ?? '–'}{p.stale && <span className="ml-1 font-bold text-amber-700">STALE</span>}</td><td className="p-1.5">{p.status}</td>
                <td className="p-1.5 space-x-1 whitespace-nowrap">{p.status === 'extracted' && <button className={btnGhost} onClick={() => act(p.id, 'check')}>Check</button>}{p.status !== 'rejected' && <button className={btnGhost} onClick={() => act(p.id, 'reject')}>Reject</button>}</td>
              </tr>))}</tbody>
          </table></div>)}
      </div>
    </div>
  );
}
