import Link from 'next/link';
import { ArrowLeft, FileText } from 'lucide-react';
import { CornerLanguageSwitcher } from '@/components/LanguageSwitcher';
import { getT } from '@/i18n/server';

// The terms (French 2026-11-29: AI draft in the `terms.` group, which a fluent speaker must review before
// launch: scripts/i18n-review-gate.mjs). The English text is unchanged.
const UPDATED = Date.UTC(2026, 3, 30);

export default async function TermsPage() {
  const { t, locale } = await getT('customer');
  const updated = new Intl.DateTimeFormat(locale, { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(UPDATED);
  return (
    <div className="min-h-screen bg-slate-50 py-20 px-6">
      <CornerLanguageSwitcher side="customer" />
      <div className="max-w-3xl mx-auto space-y-12">
        <Link href="/" className="inline-flex items-center gap-2 text-sm font-bold text-slate-400 hover:text-rivix transition-colors">
          <ArrowLeft size={16} />
          {t('common.backToHome')}
        </Link>

        <div className="space-y-6">
          <div className="w-16 h-16 bg-slate-900 text-white rounded-2xl flex items-center justify-center">
            <FileText size={32} />
          </div>
          <h1 className="text-4xl font-black text-slate-900 tracking-tight">{t('terms.title')}</h1>
          <p className="text-slate-500 font-medium italic text-sm">{t('common.lastUpdated', { date: updated })}</p>
        </div>

        <div className="prose prose-slate max-w-none space-y-8 text-slate-600 font-medium leading-relaxed">
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900">{t('terms.s1Title')}</h2>
            <p>
              {t('terms.s1Body')}
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900">{t('terms.s2Title')}</h2>
            <p>
              {t('terms.s2Body')}
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900">{t('terms.s3Title')}</h2>
            <p>
              {t('terms.s3Body')}
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900">{t('terms.s4Title')}</h2>
            <p>
              {t('terms.s4Body')}
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900">{t('terms.s5Title')}</h2>
            <p>
              {t('terms.s5Body')}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
