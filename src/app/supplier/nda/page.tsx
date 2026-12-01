'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { FileDown } from 'lucide-react';
import { useLocale, useT } from '@/i18n/client';
import { useMe } from '@/components/supplier/SupplierShell';
import { sapi, btn, input, label } from '@/components/supplier/ui';
import type { MessageKey } from '@/i18n/translate';

type Text = { id: string; language: string; governs: boolean; title: string; body: string; isPlaceholder: boolean; sha256: string };
type Acceptance = { id: string; version: number; label: string; acceptedAt: string };
type Nda = { version: number | null; label?: string; texts: Text[]; accepted: boolean; acceptedAt: string | null; acceptances: Acceptance[] };
const MIN = 2, MAX = 200;
const filled = (s: string) => { const n = s.replace(/\s+/g, ' ').trim().length; return n >= MIN && n <= MAX; };

// The supplier agreement (2026-11-27; the full acceptance 2026-11-30, approved). The current version in the supplier's
// language when there is one (else the governing one, with a short note in the page's language that it governs), then
// the registered company name, the authorized representative's full legal name and two tick boxes. "I Accept" stays
// disabled until all four are done (the server checks them again). The acceptance records the text SHOWN, the page
// language, the names, the login, the IP address and the text's SHA-256. Each acceptance has a signed-copy PDF.
export default function SupplierNdaPage() {
  const t = useT();
  const locale = useLocale();
  const router = useRouter();
  const { reload } = useMe();
  const [nda, setNda] = useState<Nda | null>(null);
  const [lang, setLang] = useState<string | null>(null);
  const [company, setCompany] = useState('');
  const [rep, setRep] = useState('');
  const [agreed, setAgreed] = useState(false);
  const [authority, setAuthority] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { sapi<Nda>('/api/supplier/nda').then((r) => { if (r.ok) { setNda(r.data); const pick = r.data.texts.find((x) => x.language === locale) ?? r.data.texts.find((x) => x.governs) ?? r.data.texts[0]; setLang(pick?.language ?? null); } else setError(t(`supplier.errors.${r.code}` as MessageKey)); }); }, [locale, t]);
  if (error && !nda) return <p className="text-sm text-red-600">{error}</p>;
  if (!nda) return <p className="text-sm text-slate-400">{t('supplier.loading')}</p>;
  const copies = nda.acceptances.length > 0 && (
    <div className="bg-white rounded-2xl border border-slate-100 p-5 space-y-2" data-testid="nda-copies">
      <h2 className="font-bold text-slate-900 text-sm">{t('nda.downloads')}</h2>
      <ul className="space-y-1">{nda.acceptances.map((a) => (
        <li key={a.id}><a className="inline-flex items-center gap-2 text-sm font-semibold text-rivix hover:underline" href={`/api/supplier/nda/pdf?id=${a.id}`} data-testid="nda-pdf-link"><FileDown size={15} />{t('nda.downloadVersion', { version: a.label, date: new Date(a.acceptedAt).toLocaleDateString(locale) })}</a></li>
      ))}</ul>
    </div>
  );
  if (nda.version === null) return <div className="space-y-4"><p className="text-sm text-amber-800">{t('supplier.gate.nda_not_published')}</p>{copies}</div>;
  const text = nda.texts.find((x) => x.language === lang) ?? nda.texts[0];
  const pageLanguage = locale === 'zh-CN' ? 'zh-CN' : 'en-CA';
  const ready = filled(company) && filled(rep) && agreed && authority;
  const accept = async () => {
    if (!ready) { setError(t('nda.fillAll')); return; }
    setBusy(true); setError(null);
    const r = await sapi('/api/supplier/nda/accept', 'POST', { nda_version_id: text.id, company_name: company, representative_name: rep, agreed, authority_confirmed: authority, page_language: pageLanguage });
    setBusy(false);
    if (!r.ok) { setError(t(`supplier.errors.${r.code}` as MessageKey)); return; }
    reload(); router.push('/supplier');
  };
  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-slate-900">{t('nda.title')} <span className="text-sm font-semibold text-slate-400">{t('nda.version', { version: nda.label ?? String(nda.version) })}</span></h1>
      {nda.texts.length > 1 && (
        <label className="text-sm text-slate-600 inline-flex items-center gap-2">{t('nda.language')}
          <select className="border border-slate-200 rounded-lg px-2 py-1 text-sm" value={lang ?? ''} onChange={(e) => setLang(e.target.value)} translate="no">{nda.texts.map((x) => <option key={x.id} value={x.language}>{x.language === 'zh-CN' ? '简体中文' : x.language === 'fr-CA' ? 'Français' : 'English'}</option>)}</select>
        </label>
      )}
      <div className="bg-white rounded-2xl border border-slate-100 p-5 space-y-3">
        {text.isPlaceholder && <p className="text-xs font-bold text-amber-700 bg-amber-50 rounded-lg px-3 py-2">{t('nda.placeholder')}</p>}
        {text.governs && text.language !== pageLanguage
          ? <p className="text-sm font-semibold text-slate-800 bg-slate-50 rounded-lg px-3 py-2" data-testid="nda-english-governs">{t('nda.englishGoverns')}</p>
          : <p className="text-xs text-slate-500">{text.governs ? t('nda.governs') : t('nda.courtesy')}</p>}
        <h2 className="font-bold text-slate-900" translate="no">{text.title}</h2>
        <div className="text-sm text-slate-700 whitespace-pre-line max-h-[50vh] overflow-y-auto border-t border-slate-100 pt-3" translate="no" lang={text.language} data-testid="nda-text">{text.body}</div>
        <p className="text-[11px] text-slate-400 break-all" translate="no">{t('nda.fingerprint', { hash: text.sha256 })}</p>
      </div>
      {nda.accepted ? <p className="text-sm text-emerald-700" data-testid="nda-accepted">{t('nda.accepted', { date: nda.acceptedAt ? new Date(nda.acceptedAt).toLocaleDateString(locale) : '' })}</p> : (
        <div className="bg-white rounded-2xl border border-slate-100 p-5 space-y-4" data-testid="nda-form">
          <label className="block space-y-1">
            <span className={label}>{t('nda.companyName')}</span>
            <input className={input} value={company} maxLength={MAX} onChange={(e) => setCompany(e.target.value)} autoComplete="organization" data-testid="nda-company" />
          </label>
          <label className="block space-y-1">
            <span className={label}>{t('nda.representative')}</span>
            <input className={input} value={rep} maxLength={MAX} onChange={(e) => setRep(e.target.value)} autoComplete="name" data-testid="nda-representative" />
          </label>
          <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} className="mt-1" data-testid="nda-agree" />{t('nda.agreeTick')}</label>
          <label className="flex items-start gap-2 text-sm text-slate-700"><input type="checkbox" checked={authority} onChange={(e) => setAuthority(e.target.checked)} className="mt-1" data-testid="nda-authority" />{t('nda.authorityTick')}</label>
          {error && <p className="text-xs font-semibold text-red-600" role="alert">{error}</p>}
          <button disabled={!ready || busy} className={btn} onClick={accept} data-testid="nda-accept">{t('nda.acceptButton')}</button>
        </div>
      )}
      {copies}
    </div>
  );
}
