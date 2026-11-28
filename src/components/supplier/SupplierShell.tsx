'use client';

import { createContext, useContext, useEffect, useState } from 'react';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { supabaseBrowser } from '@/lib/supabase-browser';
import { useT } from '@/i18n/client';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { fullLoad, sapi } from './ui';
import type { MessageKey } from '@/i18n/translate';

type Me = { email: string; status: string; supplier: string | null; nda: { version: number | null; accepted: boolean } };
const MeContext = createContext<{ me: Me | null; reload: () => void }>({ me: null, reload: () => {} });
export const useMe = () => useContext(MeContext);

export function SupplierHeader() {
  const t = useT();
  return (
    <div className="flex items-center gap-4">
      <span className="hidden sm:inline text-xs font-black uppercase tracking-widest text-slate-400">{t('supplier.hub')}</span>
      <Link href="/supplier/account" className="text-xs font-bold text-slate-500 hover:text-rivix">{t('supplier.account')}</Link>
      <LanguageSwitcher side="supplier" />
      <button onClick={async () => { await supabaseBrowser.auth.signOut(); fullLoad('/supplier-login'); }} className="text-xs font-bold text-slate-500 hover:text-rivix inline-flex items-center gap-1"><LogOut size={14} />{t('supplier.signOut')}</button>
    </div>
  );
}
/** Explains why access is limited (pending, suspended, NDA not accepted); the APIs enforce it regardless. */
export function SupplierGate({ children }: { children: React.ReactNode }) {
  const t = useT();
  const path = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [n, setN] = useState(0);
  useEffect(() => { sapi<Me>('/api/supplier/me').then((r) => { if (r.ok) setMe(r.data); }); }, [n]);
  const value = { me, reload: () => setN((x) => x + 1) };
  if (!me) return <p className="text-sm text-slate-400">{t('supplier.loading')}</p>;
  if (me.status !== 'approved') return <div className="bg-white rounded-2xl border border-amber-100 p-6 text-sm text-amber-800" data-testid="supplier-gate">{t(`supplier.gate.${me.status}` as MessageKey)}</div>;
  const ndaPage = path === '/supplier/nda' || path === '/supplier/account';
  if (!ndaPage && (me.nda.version === null || !me.nda.accepted)) {
    return (
      <div className="bg-white rounded-2xl border border-amber-100 p-6 space-y-3" data-testid="supplier-gate">
        <p className="text-sm text-amber-800">{t(me.nda.version === null ? 'supplier.gate.nda_not_published' : 'supplier.gate.nda_required')}</p>
        {me.nda.version !== null && <Link href="/supplier/nda" className="inline-block px-5 py-2.5 rounded-xl text-sm font-bold bg-slate-950 text-white">{t('supplier.gate.openNda')}</Link>}
      </div>
    );
  }
  return <MeContext.Provider value={value}>{children}</MeContext.Provider>;
}
