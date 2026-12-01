'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, btn, btnGhost, card, input, label, ErrorText } from '../ui';
import ResetTwoStep, { type ResetTarget } from './ResetTwoStep';
import NdaAcceptances from './NdaAcceptances';

// Supplier Hub access (2026-11-27, admin only). Invitations: a single-use link (valid 7 days) for one supplier and one
// email; the link is shown ONCE here and emailed. Logins: a new login waits for approval; approved logins are suspended,
// never deleted (only a pending one can be deleted). Every supplier login must use two-step sign-in. "Reset two-step"
// (2026-11-30): for a supplier who lost their authenticator, after confirming who they are outside the portal.
// NDA acceptances (2026-11-30): every acceptance with a flag when the typed company name differs; PDF and CSV export.
type Invite = { id: string; email: string; state: string; expires_at: string; created_by_email: string; created_at: string; supplier: { code: string; name: string } | null };
type User = { user_id: string; email: string | null; twoStep: boolean; status: string; approved_by_email: string | null; approved_at: string | null; created_at: string; supplier: { code: string; name: string } | null };
type Supplier = { id: string; code: string; name: string; active: boolean };
const when = (v: string | null) => (v ? new Date(v).toLocaleString('en-CA') : '');
export default function SupplierAccessPage() {
  const [invites, setInvites] = useState<Invite[] | null>(null);
  const [users, setUsers] = useState<User[] | null>(null);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [form, setForm] = useState({ supplier_id: '', email: '' });
  const [link, setLink] = useState<{ link: string; email: string } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [resetting, setResetting] = useState<ResetTarget | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const load = useCallback(() => {
    api<{ invites: Invite[] }>('/api/admin/supplier-invites').then((r) => r.ok ? setInvites(r.data.invites) : setError(r.error));
    api<{ users: User[] }>('/api/admin/supplier-users').then((r) => r.ok ? setUsers(r.data.users) : setError(r.error));
  }, []);
  useEffect(() => { load(); api<{ suppliers: Supplier[] }>('/api/admin/suppliers').then((r) => { if (r.ok) setSuppliers(r.data.suppliers.filter((s) => s.active)); }); }, [load]);
  const act = async (url: string, method: string, body?: unknown, confirmText?: string) => {
    if (confirmText && !window.confirm(confirmText)) return;
    const r = await api(url, method, body); if (!r.ok) setError(r.error); else { setError(null); load(); }
  };
  return (
    <div className="space-y-6">
      <div className={card}>
        <h2 className="font-bold text-slate-900">Invite a supplier login</h2>
        <p className="text-xs text-slate-500">The link works once, for 7 days. It carries its code after &quot;#&quot;, so it never reaches server logs. The supplier sets a password, you approve the login, and they must set up two-step sign-in (Microsoft Authenticator, Authy or any TOTP app; Google Authenticator may not install in China).</p>
        <form className="grid sm:grid-cols-3 gap-3 items-end" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setLink(null);
          const r = await api<{ link: string; email: string }>('/api/admin/supplier-invites', 'POST', form);
          setBusy(false);
          if (!r.ok) { setError(r.error); return; }
          setError(null); setLink({ link: r.data.link, email: r.data.email }); setForm({ supplier_id: '', email: '' }); load();
        }}>
          <label className="space-y-1"><span className={label}>Supplier</span><select className={input} value={form.supplier_id} onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}><option value="">Choose…</option>{suppliers.map((s) => <option key={s.id} value={s.id}>{s.code} · {s.name}</option>)}</select></label>
          <label className="space-y-1"><span className={label}>Login email</span><input type="email" className={input} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} /></label>
          <button className={btn} disabled={busy || !form.supplier_id || !form.email}>{busy ? 'Creating…' : 'Create invitation'}</button>
        </form>
        {link && (
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1 text-sm" data-testid="invite-link">
            <p className="font-bold text-amber-900">Shown once. Email: {link.email === 'sent' ? 'sent' : link.email === 'dry_run' ? 'not sent (test mode)' : 'FAILED, send the link yourself'}</p>
            <p className="font-mono text-xs break-all select-all">{link.link}</p>
          </div>
        )}
      </div>
      <ErrorText error={error} />
      {notice && <p className="text-sm font-semibold text-emerald-700" data-testid="reset-notice">{notice}</p>}
      <div className={card}>
        <h2 className="font-bold text-slate-900">Supplier logins</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-[10px] font-black text-slate-400 uppercase tracking-widest"><tr><th className="p-2">Supplier</th><th className="p-2">Email</th><th className="p-2">Two-step</th><th className="p-2">Status</th><th className="p-2"></th></tr></thead>
          <tbody>
            {users === null && <tr><td colSpan={5} className="p-3 text-slate-400">Loading…</td></tr>}
            {users?.length === 0 && <tr><td colSpan={5} className="p-3 text-slate-400">No supplier logins yet.</td></tr>}
            {users?.map((u) => (
              <tr key={u.user_id} className="border-t border-slate-100" data-testid="supplier-user-row">
                <td className="p-2">{u.supplier?.code} · {u.supplier?.name}</td>
                <td className="p-2">{u.email}</td>
                <td className="p-2">{u.twoStep ? 'Set up' : 'Not yet'}</td>
                <td className="p-2">{u.status}{u.approved_by_email ? <span className="text-xs text-slate-400"> (approved by {u.approved_by_email} {when(u.approved_at)})</span> : null}</td>
                <td className="p-2 space-x-2 whitespace-nowrap">
                  {u.status === 'pending' && <><button className={btnGhost} onClick={() => act(`/api/admin/supplier-users/${u.user_id}`, 'PATCH', { action: 'approve' })}>Approve</button><button className={btnGhost} onClick={() => act(`/api/admin/supplier-users/${u.user_id}`, 'DELETE', undefined, 'Delete this pending login?')}>Delete</button></>}
                  {u.status === 'approved' && <button className={btnGhost} onClick={() => act(`/api/admin/supplier-users/${u.user_id}`, 'PATCH', { action: 'suspend' }, 'Suspend this login? They lose access at once.')}>Suspend</button>}
                  {u.status === 'suspended' && <button className={btnGhost} onClick={() => act(`/api/admin/supplier-users/${u.user_id}`, 'PATCH', { action: 'reactivate' })}>Reactivate</button>}
                  {u.twoStep && u.status !== 'pending' && <button className={btnGhost} onClick={() => { setNotice(null); setResetting(u); }}>Reset two-step</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <ResetTwoStep key={resetting?.user_id ?? 'none'} target={resetting} onClose={() => setResetting(null)} onDone={(n, w) => { setResetting(null); setNotice(n); setError(w ?? null); load(); }} />
      <NdaAcceptances />
      <div className={card}>
        <h2 className="font-bold text-slate-900">Invitations</h2>
        <table className="w-full text-sm">
          <thead className="text-left text-[10px] font-black text-slate-400 uppercase tracking-widest"><tr><th className="p-2">Supplier</th><th className="p-2">Email</th><th className="p-2">State</th><th className="p-2">Expires</th><th className="p-2">By</th><th className="p-2"></th></tr></thead>
          <tbody>
            {invites?.map((i) => (
              <tr key={i.id} className="border-t border-slate-100">
                <td className="p-2">{i.supplier?.code}</td><td className="p-2">{i.email}</td><td className="p-2">{i.state}</td><td className="p-2">{when(i.expires_at)}</td><td className="p-2">{i.created_by_email}</td>
                <td className="p-2">{i.state === 'active' && <button className={btnGhost} onClick={() => act(`/api/admin/supplier-invites/${i.id}`, 'DELETE', undefined, 'Withdraw this invitation?')}>Withdraw</button>}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
