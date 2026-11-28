'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { useLocale, useT } from '@/i18n/client';
import { useMe } from '@/components/supplier/SupplierShell';
import { sapi, btn } from '@/components/supplier/ui';
import type { MessageKey } from '@/i18n/translate';

type Text = { id: string; language: string; governs: boolean; title: string; body: string; isPlaceholder: boolean };
type Nda = { version: number | null; texts: Text[]; accepted: boolean; acceptedAt: string | null };
// The confidentiality agreement (2026-11-27): the current version in the supplier's language when there is one (else the
// governing one), which language governs, and "I accept". The acceptance records the language SHOWN.
export default function SupplierNdaPage() {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const { reload } = useMe();
  const [nda, setNda] = useState<Nda | null>(null);
  const [lang, setLang] = useState<string | null>(null);
  const [checked, setChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { sapi<Nda>('/api/supplier/nda').then((r) => { if (r.ok) { setNda(r.data); const pick = r.data.texts.find((x) => x.language === locale) ?? r.data.texts.find((x) => x.governs) ?? r.data.texts[0]; setLang(pick?.language ?? null); } else setError(t(`supplier.errors.${r.code}` as MessageKey)); }); }, [locale, t]);
  if (error) return <p className="text-sm text-red-600">{error}</p>;
  if (!nda) return <p className="text-sm text-slate-400">{t('supplier.loading')}</p>;
  if (nda.version === null) return <p className="text-sm text-amber-800">{t('supplier.gate.nda_not_published')}</p>;
  const text = nda.texts.find((x) => x.language === lang) ?? nda.texts[0];
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-slate-900">{t('nda.title')} <span className="text-sm font-semibold text-slate-400">{t('nda.version', { version: nda.version })}</span></h1>
      {nda.texts.length > 1 && (
        <label className="text-sm text-slate-600 inline-flex items-center gap-2">{t('nda.language')}
          <select className="border border-slate-200 rounded-lg px-2 py-1 text-sm" value={lang ?? ''} onChange={(e) => setLang(e.target.value)} translate="no">{nda.texts.map((x) => <option key={x.id} value={x.language}>{x.language === 'zh-CN' ? '简体中文' : x.language === 'fr-CA' ? 'Français' : 'English'}</option>)}</select>
        </label>
      )}
      <div className="bg-white rounded-2xl border border-slate-100 p-5 space-y-3">
        {text.isPlaceholder && <p className="text-xs font-bold text-amber-700 bg-amber-50 rounded-lg px-3 py-2">{t('nda.placeholder')}</p>}
        <p className="text-xs text-slate-500">{text.governs ? t('nda.governs') : t('nda.courtesy')}</p>
        <h2 className="font-bold text-slate-900" translate="no">{text.title}</h2>
        <div className="text-sm text-slate-700 whitespace-pre-line max-h-[50vh] overflow-y-auto" translate="no" data-testid="nda-text">{text.body}</div>
      </div>
      {nda.accepted ? <p className="text-sm text-emerald-700" data-testid="nda-accepted">{t('nda.accepted', { date: nda.acceptedAt ? new Date(nda.acceptedAt).toLocaleDateString(locale) : '' })}</p> : (
        <div className="space-y-3">
          <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked={checked} onChange={(e) => setChecked(e.target.checked)} className="mt-1" />{t('nda.accept')}</label>
          <button disabled={!checked || busy} className={btn} onClick={async () => {
            setBusy(true);
            const r = await sapi('/api/supplier/nda/accept', 'POST', { nda_version_id: text.id });
            setBusy(false);
            if (!r.ok) { setError(t(`supplier.errors.${r.code}` as MessageKey)); return; }
            reload(); router.push('/supplier');
          }}>{t('nda.accept')}</button>
        </div>
      )}
    </div>
  );
}
