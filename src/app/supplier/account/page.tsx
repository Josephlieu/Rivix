'use client';

import { useT } from '@/i18n/client';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { useMe } from '@/components/supplier/SupplierShell';
import { card, label } from '@/components/supplier/ui';

// The supplier's own login (2026-11-27): their email, their company and their language (remembered for this login).
export default function SupplierAccountPage() {
  const t = useT();
  const { me } = useMe();
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-slate-900">{t('supplier.account')}</h1>
      <div className={card}>
        <p><span className={label}>{t('supplier.accountPage.email')}</span><br /><span translate="no">{me?.email}</span></p>
        <p><span className={label}>{t('supplier.accountPage.supplier')}</span><br /><span translate="no">{me?.supplier}</span></p>
        <div><span className={label}>{t('supplier.accountPage.language')}</span><br /><LanguageSwitcher side="supplier" /></div>
      </div>
    </div>
  );
}
