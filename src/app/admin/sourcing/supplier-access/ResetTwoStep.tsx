'use client';
import { useEffect, useState } from 'react';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { input } from '../ui';

// "Reset two-step" for one supplier login (2026-11-30, approved; the staff reset on the Team page works the same way).
// The admin first confirms who is asking OUTSIDE the portal, then gives a reason. The route removes the login's
// authenticators, signs it out everywhere and audits it; the supplier sets up two-step again at the next sign-in.
// The page gives it a key per login, so the reason box starts empty for each one.
const MIN_REASON = 10, MAX_REASON = 500;
export type ResetTarget = { user_id: string; email: string | null; supplier: { code: string; name: string } | null };
export default function ResetTwoStep({ target, onClose, onDone }: { target: ResetTarget | null; onClose: () => void; onDone: (notice: string, warning?: string) => void }) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    if (!target) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [target, busy, onClose]);
  if (!target) return null;
  const length = reason.replace(/\s+/g, ' ').trim().length;
  const submit = async () => {
    setBusy(true); setError(null);
    try {
      const r = await fetch(`/api/admin/supplier-users/${target.user_id}/reset-mfa`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ reason }) });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) { setError(d.error || `The reset failed (${r.status}).`); return; }
      onDone(`Two-step sign-in reset for ${target.email}.${d.signedOut ? ' They were signed out everywhere.' : ''} They must set it up again at their next sign-in.`, [d.emailWarning, d.auditWarning].filter(Boolean).join(' ') || undefined);
    } catch {
      setError('The request failed. Check the connection and try again.');
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="fixed inset-0 !m-0 z-[70] flex items-center justify-center p-4 bg-slate-950/60 backdrop-blur-sm" role="dialog" aria-modal="true" aria-labelledby="reset-two-step-title" data-testid="reset-two-step">
      <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 space-y-4">
        <div>
          <h2 id="reset-two-step-title" className="font-bold text-slate-900">Reset two-step sign-in</h2>
          <p className="text-sm text-slate-600 mt-1 break-all"><span translate="no">{target.email}</span>{target.supplier ? <> · <span translate="no">{target.supplier.code} · {target.supplier.name}</span></> : null}</p>
        </div>
        <div className="flex gap-3 bg-amber-50 border border-amber-200 rounded-xl p-3 text-sm text-amber-900" data-testid="reset-identity-reminder">
          <AlertTriangle size={18} className="shrink-0 mt-0.5" />
          <p><b>First confirm this person&apos;s identity outside the portal:</b> call or WhatsApp the contact you already know for this supplier. Never use a phone number, email or WhatsApp given in the request itself.</p>
        </div>
        <p className="text-xs text-slate-500">This removes their authenticator and signs them out everywhere. At their next sign-in they must set up two-step again. They get a notice email; every admin gets an alert. The reset is recorded in the audit log with your reason.</p>
        <label className="block space-y-1">
          <span className="text-[10px] font-black text-slate-400 uppercase tracking-widest px-1">Reason (required)</span>
          <textarea className={`${input} min-h-[80px]`} maxLength={MAX_REASON} value={reason} onChange={(e) => setReason(e.target.value)} placeholder="For example: lost phone; confirmed by a phone call to the contact number we already had." data-testid="reset-reason" />
          <span className="text-[11px] text-slate-400 px-1">{length < MIN_REASON ? `At least ${MIN_REASON} characters.` : `${length} / ${MAX_REASON}`}</span>
        </label>
        {error && <p className="text-xs font-semibold text-red-600" role="alert">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" className="px-4 py-2 rounded-xl text-sm font-bold text-slate-600 border border-slate-200" onClick={onClose} disabled={busy}>Cancel</button>
          <button type="button" className="px-4 py-2 rounded-xl text-sm font-bold bg-red-600 text-white disabled:opacity-40 inline-flex items-center gap-2" disabled={busy || length < MIN_REASON} onClick={submit}>
            {busy && <Loader2 size={14} className="animate-spin" />}Reset two-step
          </button>
        </div>
      </div>
    </div>
  );
}
