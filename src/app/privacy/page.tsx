import Link from 'next/link';
import { ArrowLeft, Shield } from 'lucide-react';
import { CornerLanguageSwitcher } from '@/components/LanguageSwitcher';
import { getT } from '@/i18n/server';

// The privacy policy (French 2026-11-29: AI draft in the `privacy.` group, which a fluent speaker must review before
// launch: scripts/i18n-review-gate.mjs). The English text is unchanged.
const UPDATED = Date.UTC(2026, 3, 30);

export default async function PrivacyPage() {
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
          <div className="w-16 h-16 bg-rivix/10 text-rivix rounded-2xl flex items-center justify-center">
            <Shield size={32} />
          </div>
          <h1 className="text-4xl font-black text-slate-900 tracking-tight">{t('privacy.title')}</h1>
          <p className="text-slate-500 font-medium italic text-sm">{t('common.lastUpdated', { date: updated })}</p>
        </div>

        <div className="prose prose-slate max-w-none space-y-8 text-slate-600 font-medium leading-relaxed">
          <section className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900">{t('privacy.s1Title')}</h2>
            <p>
              {t('privacy.s1Body')}
            </p>
            <p data-testid="privacy-nda-records">{t('privacy.ndaRecords')}</p>
          </section>

          <section className="space-y-4" id="language-location">
            <h2 className="text-xl font-bold text-slate-900">{t('privacy.locationTitle')}</h2>
            <p>
              {t('privacy.locationBody')}
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900">{t('privacy.s2Title')}</h2>
            <p>
              {t('privacy.s2Body')}
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900">{t('privacy.s3Title')}</h2>
            <p>
              {t('privacy.s3Body')}
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900">{t('privacy.s4Title')}</h2>
            <p>
              {t('privacy.s4Body')}
            </p>
          </section>

          <section className="space-y-4">
            <h2 className="text-xl font-bold text-slate-900">{t('privacy.s5Title')}</h2>
            <p>
              {t('privacy.s5Body', { email: '\u0000' }).split('\u0000')[0]}<span translate="no" className="text-rivix font-bold">info@rivix.ca</span>{t('privacy.s5Body', { email: '\u0000' }).split('\u0000')[1]}
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
