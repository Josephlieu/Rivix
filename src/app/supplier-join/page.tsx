'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { useT } from '@/i18n/client';
import { CornerLanguageSwitcher } from '@/components/LanguageSwitcher';
import { sapi, input, label, btn } from '@/components/supplier/ui';
import type { MessageKey } from '@/i18n/translate';

// A supplier invitation (2026-11-27). The token is read from the part of the link after "#" (it never reaches the server's
// logs) and sent only in a request BODY. The page then removes it from the address bar.
export default function SupplierJoinPage() {
  const t = useT();
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<'checking' | 'invalid' | 'ready' | 'done'>('checking');
  const [info, setInfo] = useState<{ email: string; supplier: string } | null>(null);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const read = useRef(false); // the code is read once: the address bar is cleared straight after
  useEffect(() => {
    if (read.current) return;
    read.current = true;
    const tok = window.location.hash.replace(/^#/, '');
    window.history.replaceState(null, '', window.location.pathname); // the token leaves the address bar
    (async () => {
      if (!tok) { setState('invalid'); return; }
      const r = await sapi<{ email: string; supplier: string }>('/api/supplier/invite', 'POST', { action: 'check', token: tok });
      if (!r.ok) { setState('invalid'); if (r.code === 'too_many_attempts') setError(t('supplier.errors.too_many_attempts')); return; }
      setToken(tok); setInfo(r.data); setState('ready');
    })();
  }, [t]);
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <CornerLanguageSwitcher side="supplier" />
      <div className="w-full max-w-md space-y-6">
        <div className="flex justify-center"><Image src="/logo.png" alt="RIVIX" width={160} height={54} className="h-auto w-auto" priority /></div>
        <div className="bg-white rounded-3xl shadow-xl border border-slate-100 p-6 space-y-4">
          <h1 className="text-xl font-black text-slate-900">{t('supplier.join.title')}</h1>
          {state === 'checking' && <p className="text-sm text-slate-400">{t('supplier.join.checking')}</p>}
          {state === 'invalid' && <p className="text-sm text-red-600">{error ?? t('supplier.join.invalid')}</p>}
          {state === 'done' && <><p className="text-sm text-emerald-700">{t('supplier.join.done')}</p><Link href="/supplier-login" className={btn}>{t('supplier.join.goToSignIn')}</Link></>}
          {state === 'ready' && info && (
            <form className="space-y-4" onSubmit={async (e) => {
              e.preventDefault(); setBusy(true); setError(null);
              const r = await sapi('/api/supplier/invite', 'POST', { action: 'accept', token, password });
              setBusy(false);
              if (!r.ok) { setError(t(`supplier.errors.${r.code}` as MessageKey)); if (r.code === 'invite_invalid') setState('invalid'); return; }
              setState('done');
            }}>
              <p className="text-sm text-slate-600" translate="no">{t('supplier.join.for', { supplier: info.supplier })}</p>
              <label className="block space-y-1"><span className={label}>{t('supplier.join.email')}</span><input className={input} value={info.email} readOnly /></label>
              <label className="block space-y-1"><span className={label}>{t('supplier.join.password')}</span><input type="password" minLength={10} required autoComplete="new-password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} /><span className="text-xs text-slate-400">{t('supplier.join.passwordHint')}</span></label>
              {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
              <button disabled={busy || password.length < 10} className={`${btn} w-full`}>{t('supplier.join.submit')}</button>
            </form>
          )}
        </div>
      </div>
    </div>
  );
}
