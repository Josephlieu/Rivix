'use client';
import { useEffect, useState } from 'react';
import { api, btn, btnGhost, card, input, label } from '../../ui';
import { PricingTabs } from '../tabs';

// Master items (SOP 4.1; 2026-12-01, admin only): one row per item we sell, with its standard pack and case, duty %, m3
// per piece and target and minimum margins. Numbers are sent as text (exact).
type Item = { id: string; code: string; item_family: string; description: string; key_specs: string | null; unit: string; standard_sell_pack_qty: number; standard_case_qty: number; duty_rate_pct: string; volume_per_piece_m3: string; target_margin_pct: string; min_margin_pct: string; medical: boolean; active: boolean };
const FIELDS: Array<[keyof Item, string]> = [['code', 'Code'], ['item_family', 'Family'], ['description', 'Description'], ['key_specs', 'Key specs'], ['unit', 'Unit (piece, pair, lb)'], ['standard_sell_pack_qty', 'Sell pack'], ['standard_case_qty', 'Case'], ['duty_rate_pct', 'Duty %'], ['volume_per_piece_m3', 'm3 per piece'], ['target_margin_pct', 'Target margin %'], ['min_margin_pct', 'Min margin %']];
const blank = { code: '', item_family: '', description: '', key_specs: '', unit: 'piece', standard_sell_pack_qty: '', standard_case_qty: '', duty_rate_pct: '0', volume_per_piece_m3: '0', target_margin_pct: '25', min_margin_pct: '12', medical: false };
export default function MasterItems() {
  const [items, setItems] = useState<Item[] | null>(null);
  const [f, setF] = useState<Record<string, string | boolean>>(blank);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = () => api<{ items: Item[] }>('/api/admin/pricing/master-items').then((r) => (r.ok ? setItems(r.data.items) : setError(r.error)));
  useEffect(() => { load(); }, []);
  const save = async () => {
    const body: Record<string, unknown> = { ...f };
    for (const k of ['standard_sell_pack_qty', 'standard_case_qty']) body[k] = String(f[k]).trim();
    const r = editing ? await api(`/api/admin/pricing/master-items/${editing}`, 'PATCH', body) : await api('/api/admin/pricing/master-items', 'POST', body);
    if (!r.ok) { setError(r.error); return; }
    setF(blank); setEditing(null); setError(null); load();
  };
  return (
    <div className="space-y-4">
      <PricingTabs />
      <div className={card}>
        <h2 className="font-bold text-slate-900">{editing ? 'Edit master item' : 'New master item'}</h2>
        <div className="grid sm:grid-cols-4 gap-3">
          {FIELDS.map(([k, l]) => <label key={k} className="space-y-1"><span className={label}>{l}</span><input className={input} value={String(f[k] ?? '')} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>)}
          <label className="flex items-center gap-2 text-sm text-slate-700 pt-5"><input type="checkbox" checked={!!f.medical} onChange={(e) => setF({ ...f, medical: e.target.checked })} />Medical / hospital item (specs must be confirmed)</label>
        </div>
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
        <div className="flex gap-2"><button className={btn} onClick={save}>{editing ? 'Save' : 'Create'}</button>{editing && <button className={btnGhost} onClick={() => { setEditing(null); setF(blank); }}>Cancel</button>}</div>
      </div>
      <div className={card}>
        <h2 className="font-bold text-slate-900">Master items</h2>
        {items === null ? <p className="text-sm text-slate-400">Loading…</p> : (
          <div className="overflow-x-auto"><table className="w-full text-xs">
            <thead className="text-left text-[10px] font-black text-slate-400 uppercase"><tr>{FIELDS.map(([, l]) => <th key={l} className="p-1.5">{l}</th>)}<th /></tr></thead>
            <tbody>{items.map((i) => (
              <tr key={i.id} className={`border-t border-slate-100 ${i.active ? '' : 'opacity-50'}`}>
                {FIELDS.map(([k]) => <td key={k} className="p-1.5">{String(i[k] ?? '')}</td>)}
                <td className="p-1.5"><button className={btnGhost} onClick={() => { setEditing(i.id); setF(Object.fromEntries(Object.entries(i).map(([k, v]) => [k, typeof v === 'boolean' ? v : String(v ?? '')]))); }}>Edit</button></td>
              </tr>))}</tbody>
          </table></div>)}
      </div>
    </div>
  );
}
