'use client';

import { useEffect, useState } from 'react';
import Image from 'next/image';
import { Loader2, ShieldCheck, KeyRound, LogOut } from 'lucide-react';
import { supabaseBrowser as supabase } from '@/lib/supabase-browser';
import { isSupplierUser } from '@/lib/admin-auth';
import { useLocale, useT } from '@/i18n/client';
import { CornerLanguageSwitcher } from '@/components/LanguageSwitcher';
import { fullLoad } from '@/components/supplier/ui';

// Supplier two-step sign-in (2026-11-27): required for every supplier login. First time: set up an authenticator app
// (Microsoft Authenticator, Authy or any TOTP app; Google Authenticator may not be installable in China). Then the 6-digit
// code. The server checks the level (aal2) on every supplier page and API.
// After an admin reset it (2026-11-30): the set-up screen says when RIVIX reset it (app_metadata.mfa_reset_at, which only
// the server can write), so the supplier knows why they are setting it up again.
type Mode = { kind: 'loading' } | { kind: 'setup'; factorId: string; qr: string; secret: string } | { kind: 'verify'; factorId: string };
export default function SupplierMfaPage() {
  const t = useT();
  const locale = useLocale();
  const [resetAt, setResetAt] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>({ kind: 'loading' });
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    (async () => {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user || !isSupplierUser(user)) { fullLoad('/supplier-login'); return; }
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.currentLevel === 'aal2') { fullLoad('/supplier'); return; }
      const { data: factors, error: listErr } = await supabase.auth.mfa.listFactors();
      if (listErr) { setError(listErr.message); return; }
      const verified = factors?.totp?.[0];
      if (verified) { setMode({ kind: 'verify', factorId: verified.id }); return; }
      for (const f of factors?.all || []) if (f.factor_type === 'totp' && f.status !== 'verified') await supabase.auth.mfa.unenroll({ factorId: f.id });
      const { data: en, error: enErr } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName: `RIVIX supplier ${new Date().toISOString().slice(0, 10)}` });
      if (enErr || !en) { setError(enErr?.message || t('supplier.errors.failed')); return; }
      const at = typeof user.app_metadata?.mfa_reset_at === 'string' ? user.app_metadata.mfa_reset_at : null;
      setResetAt(at && !Number.isNaN(Date.parse(at)) ? at : null);
      setMode({ kind: 'setup', factorId: en.id, qr: en.totp.qr_code, secret: en.totp.secret });
    })();
  }, [t]);
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <CornerLanguageSwitcher side="supplier" />
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center"><Image src="/logo.png" alt="RIVIX" width={160} height={54} className="h-auto w-auto" priority /></div>
        <div className="bg-white rounded-3xl shadow-xl border border-slate-100 p-6 space-y-5">
          <div className="flex items-center gap-3">
            <div className="p-3 rounded-2xl bg-rivix/10 text-rivix"><ShieldCheck size={22} /></div>
            <div><h1 className="text-lg font-bold text-slate-900">{mode.kind === 'setup' ? t('supplier.mfa.setupTitle') : t('supplier.mfa.verifyTitle')}</h1><p className="text-xs text-slate-500">{t('supplier.mfa.required')}</p></div>
          </div>
          {mode.kind === 'loading' && !error && <p className="text-sm text-slate-400 flex items-center gap-2"><Loader2 className="animate-spin" size={16} />{t('supplier.loading')}</p>}
          {mode.kind === 'setup' && (
            <div className="space-y-3 text-sm text-slate-600">
              {resetAt && <p className="text-xs text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-3 py-2" data-testid="mfa-reset-notice">{t('supplier.mfa.resetNotice', { date: new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeStyle: 'short' }).format(new Date(resetAt)) })}</p>}
              <p>{t('supplier.mfa.apps')}</p>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <div className="flex justify-center"><img src={mode.qr} alt="" width={180} height={180} className="rounded-xl border border-slate-100 bg-white p-2" /></div>
              <p className="text-xs text-slate-500">{t('supplier.mfa.cantScan')}</p>
              <p className="font-mono text-xs break-all bg-slate-50 rounded-xl px-3 py-2 select-all" translate="no">{mode.secret}</p>
              <p>{t('supplier.mfa.enterCode')}</p>
            </div>
          )}
          {mode.kind === 'verify' && <p className="text-sm text-slate-600">{t('supplier.mfa.verifyPrompt')}</p>}
          {mode.kind !== 'loading' && (
            <form className="space-y-3" onSubmit={async (e) => {
              e.preventDefault(); setBusy(true); setError(null);
              const { error: vErr } = await supabase.auth.mfa.challengeAndVerify({ factorId: mode.factorId, code: code.replace(/\s/g, '') });
              if (vErr) { setBusy(false); setError(t('supplier.mfa.wrongCode')); setCode(''); return; }
              fullLoad('/supplier');
            }}>
              <div className="relative">
                <KeyRound className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
                <input autoFocus inputMode="numeric" autoComplete="one-time-code" pattern="[0-9 ]{6,7}" maxLength={7} required value={code} onChange={(e) => { setCode(e.target.value.replace(/[^\d ]/g, '')); setError(null); }} aria-label={t('supplier.mfa.codeLabel')} placeholder="123 456" className="w-full pl-12 pr-4 py-3.5 bg-slate-50 rounded-2xl text-lg tracking-[0.3em] font-semibold outline-none focus:ring-2 focus:ring-rivix/20" />
              </div>
              <button disabled={busy || code.replace(/\s/g, '').length !== 6} className="w-full bg-slate-950 text-white py-3.5 rounded-2xl font-bold text-sm hover:bg-rivix disabled:opacity-50 flex items-center justify-center gap-2">{busy ? <Loader2 className="animate-spin" size={18} /> : mode.kind === 'setup' ? t('supplier.mfa.finish') : t('supplier.mfa.verify')}</button>
            </form>
          )}
          {error && <p role="alert" className="text-xs font-semibold text-red-600">{error}</p>}
          <div className="border-t border-slate-100 pt-4 space-y-2">
            <p className="text-[11px] text-slate-400">{t('supplier.mfa.lost')}</p>
            <button type="button" onClick={async () => { await supabase.auth.signOut(); fullLoad('/supplier-login'); }} className="text-xs font-bold text-slate-500 hover:text-rivix inline-flex items-center gap-1.5"><LogOut size={14} />{t('supplier.signOut')}</button>
          </div>
        </div>
      </div>
    </div>
  );
}
