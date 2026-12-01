'use client';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { api, btn, card, input, label } from '../ui';
import { PricingTabs } from './tabs';

// Supplier quote intake and competitive pricing (2026-12-01, admin only). The pricing requests: one per client RFQ.
type Req = { id: string; number: string; title: string; prospect_name: string | null; due_date: string | null; status: string; created_at: string; customer: { company_name: string; customer_code: string } | null };
type Cust = { id: string; company_name: string; customer_code: string };
export default function PricingHome() {
  const [rows, setRows] = useState<Req[] | null>(null);
  const [custs, setCusts] = useState<Cust[]>([]);
  const [f, setF] = useState({ title: '', customer_id: '', prospect_name: '', due_date: '' });
  const [error, setError] = useState<string | null>(null);
  const load = () => api<{ requests: Req[] }>('/api/admin/pricing/requests').then((r) => (r.ok ? setRows(r.data.requests) : setError(r.error)));
  useEffect(() => { load(); api<{ customers: Cust[] }>('/api/admin/customers').then((r) => r.ok && setCusts(r.data.customers ?? [])); }, []);
  const create = async () => {
    const r = await api('/api/admin/pricing/requests', 'POST', { title: f.title, customer_id: f.customer_id || null, prospect_name: f.customer_id ? null : f.prospect_name || null, due_date: f.due_date || null });
    if (!r.ok) { setError(r.error); return; }
    setF({ title: '', customer_id: '', prospect_name: '', due_date: '' }); setError(null); load();
  };
  return (
    <div className="space-y-4">
      <PricingTabs />
      <div className={card}>
        <h2 className="font-bold text-slate-900">New pricing request</h2>
        <p className="text-xs text-slate-500">Admin only. Supplier costs, landed costs and margins never reach reps, customers or suppliers. The client is never sent to the AI.</p>
        <div className="grid sm:grid-cols-4 gap-3">
          <label className="space-y-1"><span className={label}>Title</span><input className={input} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} data-testid="pricing-new-title" /></label>
          <label className="space-y-1"><span className={label}>Customer</span>
            <select className={input} value={f.customer_id} onChange={(e) => setF({ ...f, customer_id: e.target.value })}><option value="">(a prospect)</option>{custs.map((c) => <option key={c.id} value={c.id}>{c.customer_code} · {c.company_name}</option>)}</select></label>
          <label className="space-y-1"><span className={label}>Prospect (not in the portal)</span><input className={input} value={f.prospect_name} disabled={!!f.customer_id} onChange={(e) => setF({ ...f, prospect_name: e.target.value })} /></label>
          <label className="space-y-1"><span className={label}>Due</span><input type="date" className={input} value={f.due_date} onChange={(e) => setF({ ...f, due_date: e.target.value })} /></label>
        </div>
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
        <button className={btn} disabled={!f.title.trim()} onClick={create} data-testid="pricing-new-create">Create</button>
      </div>
      <div className={card} data-testid="pricing-requests">
        <h2 className="font-bold text-slate-900">Pricing requests</h2>
        {rows === null ? <p className="text-sm text-slate-400">Loading…</p> : rows.length === 0 ? <p className="text-sm text-slate-400">None yet.</p> : (
          <ul className="divide-y divide-slate-100">{rows.map((r) => (
            <li key={r.id} className="py-2 flex flex-wrap items-center justify-between gap-2">
              <Link href={`/admin/sourcing/pricing/${r.id}`} className="font-semibold text-rivix hover:underline">{r.number} · {r.title}</Link>
              <span className="text-xs text-slate-500">{r.customer ? `${r.customer.customer_code} · ${r.customer.company_name}` : r.prospect_name ?? '(no client)'} · due {r.due_date ?? '–'} · {r.status}</span>
            </li>))}</ul>)}
      </div>
    </div>
  );
}
