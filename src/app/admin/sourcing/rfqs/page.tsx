'use client';
import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { api, btn, card, input, label, ErrorText } from '../ui';

// RFQs (2026-11-27, admin only). An RFQ has a neutral number and no customer name; the customer link (if any) stays on
// the admin side. A new RFQ is a draft until its text is checked and it is opened.
type Rfq = { id: string; number: string; title: string; quantity: number; unit: string; closes_at: string; status: string; invited: number; bids: number };
const inAWeek = () => new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 16);
export default function RfqsPage() {
  const router = useRouter();
  const [rows, setRows] = useState<Rfq[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [form, setForm] = useState({ title: '', quantity: '', unit: 'piece', closes_at: inAWeek() });
  const load = useCallback(() => { api<{ rfqs: Rfq[] }>('/api/admin/rfqs').then((r) => r.ok ? setRows(r.data.rfqs) : setError(r.error)); }, []);
  useEffect(() => { load(); }, [load]);
  return (
    <div className="space-y-4">
      <div className={card}>
        <h2 className="font-bold text-slate-900">New RFQ</h2>
        <p className="text-xs text-slate-500">Never put the customer&apos;s name, code or branding in the title, text or file names. To start from a customer request, use &quot;Create RFQ&quot; on the request.</p>
        <form className="grid sm:grid-cols-5 gap-3 items-end" onSubmit={async (e) => {
          e.preventDefault();
          const r = await api<{ rfq: { id: string } }>('/api/admin/rfqs', 'POST', { ...form, quantity: Number(form.quantity), closes_at: new Date(form.closes_at).toISOString() });
          if (!r.ok) { setError(r.error); return; }
          router.push(`/admin/sourcing/rfqs/${r.data.rfq.id}`);
        }}>
          <label className="space-y-1 sm:col-span-2"><span className={label}>Title</span><input className={input} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <label className="space-y-1"><span className={label}>Quantity</span><input className={input} inputMode="numeric" value={form.quantity} onChange={(e) => setForm({ ...form, quantity: e.target.value })} /></label>
          <label className="space-y-1"><span className={label}>Unit</span><select className={input} value={form.unit} onChange={(e) => setForm({ ...form, unit: e.target.value })}><option value="piece">piece</option><option value="pair">pair</option></select></label>
          <label className="space-y-1"><span className={label}>Bids close</span><input type="datetime-local" className={input} value={form.closes_at} onChange={(e) => setForm({ ...form, closes_at: e.target.value })} /></label>
          <button className={btn}>Create draft</button>
        </form>
      </div>
      <ErrorText error={error} />
      <div className="bg-white rounded-2xl border border-slate-200 overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-slate-50 text-left text-[10px] font-black text-slate-400 uppercase tracking-widest"><tr><th className="p-3">Number</th><th className="p-3">Title</th><th className="p-3">Quantity</th><th className="p-3">Closes</th><th className="p-3">Status</th><th className="p-3">Invited</th><th className="p-3">Bids</th></tr></thead>
          <tbody>
            {rows === null && <tr><td colSpan={7} className="p-6 text-center text-slate-400">Loading…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={7} className="p-6 text-center text-slate-400">No RFQs yet.</td></tr>}
            {rows?.map((r) => (
              <tr key={r.id} className="border-t border-slate-100">
                <td className="p-3 font-mono text-xs"><Link className="text-rivix font-bold" href={`/admin/sourcing/rfqs/${r.id}`}>{r.number}</Link></td>
                <td className="p-3">{r.title}</td><td className="p-3">{r.quantity} {r.unit}</td><td className="p-3">{new Date(r.closes_at).toLocaleString('en-CA')}</td><td className="p-3">{r.status}</td><td className="p-3">{r.invited}</td><td className="p-3">{r.bids}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
