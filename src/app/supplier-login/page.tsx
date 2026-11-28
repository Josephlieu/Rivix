'use client';

import { useState } from 'react';
import Image from 'next/image';
import { Loader2 } from 'lucide-react';
import { useT } from '@/i18n/client';
import { CornerLanguageSwitcher } from '@/components/LanguageSwitcher';
import { sapi, fullLoad, input, label, btn } from '@/components/supplier/ui';
import type { MessageKey } from '@/i18n/translate';

// Supplier sign-in (2026-11-27): through the server, which counts failed attempts (rate limits); then the two-step sign-in.
export default function SupplierLoginPage() {
  const t = useT();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
      <CornerLanguageSwitcher side="supplier" />
      <div className="w-full max-w-md space-y-6">
        <div className="text-center space-y-2">
          <div className="flex justify-center"><Image src="/logo.png" alt="RIVIX" width={160} height={54} className="h-auto w-auto" priority /></div>
          <h1 className="text-2xl font-black text-slate-900">{t('supplier.login.title')}</h1>
          <p className="text-sm text-slate-500">{t('supplier.login.subtitle')}</p>
        </div>
        <form className="bg-white rounded-3xl shadow-xl border border-slate-100 p-6 space-y-4" onSubmit={async (e) => {
          e.preventDefault(); setBusy(true); setError(null);
          const r = await sapi<{ next: string }>('/api/supplier/login', 'POST', { email, password });
          if (!r.ok) { setBusy(false); setError(t(`supplier.errors.${r.code}` as MessageKey)); return; }
          await fetch('/api/me/locale', { cache: 'no-store' }).catch(() => null);
          fullLoad(r.data.next);
        }}>
          <label className="block space-y-1"><span className={label}>{t('supplier.login.email')}</span><input type="email" required autoComplete="username" className={input} value={email} onChange={(e) => setEmail(e.target.value)} /></label>
          <label className="block space-y-1"><span className={label}>{t('supplier.login.password')}</span><input type="password" required autoComplete="current-password" className={input} value={password} onChange={(e) => setPassword(e.target.value)} /></label>
          {error && <p role="alert" className="text-sm font-semibold text-red-600">{error}</p>}
          <button disabled={busy} className={`${btn} w-full flex items-center justify-center gap-2`}>{busy && <Loader2 size={16} className="animate-spin" />}{t('supplier.login.submit')}</button>
          <p className="text-xs text-slate-400">{t('supplier.login.invited')}</p>
        </form>
      </div>
    </div>
  );
}
