import Sidebar from '@/components/Sidebar';
import NotificationBell from '@/components/NotificationBell';
import AccountMenu from '@/components/AccountMenu';
import LanguageSwitcher from '@/components/LanguageSwitcher';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { getT, selectedLocale } from '@/i18n/server';
import { I18nProvider } from '@/i18n/client';
import { effectiveLocale } from '@/i18n/config';
import { clientMessagesFor, messagesFor } from '@/i18n/dictionaries';
import { errorTemplates } from '@/i18n/errors';
import { createAdminClient } from '@/lib/supabase-admin';
import { dealSettings } from '@/lib/deal-room/server';

export default async function PortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const supabase = await createSupabaseServerClient();
  const { data: { user } } = await supabase.auth.getUser();
  const { t } = await getT('customer');

  let companyName = t('nav.yourAccount');
  let initials = '—';

  if (user) {
    const { data: customer } = await supabase
      .from('customers')
      .select('company_name')
      .eq('user_id', user.id)
      .maybeSingle();

    if (customer?.company_name) {
      companyName = customer.company_name;
      initials = customer.company_name
        .split(' ')
        .slice(0, 2)
        .map((w: string) => w[0])
        .join('')
        .toUpperCase();
    } else {
      // Logged in, but no customer profile has been created for them yet
      companyName = user.email || t('nav.yourAccount');
      initials = (user.email?.[0] || '?').toUpperCase();
    }
  }

  // The customer side's wording (2026-12-02): the root layout ships only the public groups; this adds the portal's.
  const selected = await selectedLocale('customer');
  const locale = effectiveLocale(selected, 'customer');
  return (
    <I18nProvider selected={selected} locale={locale} messages={clientMessagesFor(locale, 'customer')} templates={locale.startsWith('en') ? undefined : errorTemplates(messagesFor('en-CA'))}>
    <div className="flex h-screen overflow-hidden bg-slate-50">
      <Sidebar mode="client" dealRoom={(await dealSettings(createAdminClient())).live} />
      <div className="flex-1 flex flex-col h-full overflow-hidden w-full">
        <header className="flex-shrink-0 h-16 lg:h-20 bg-white border-b border-slate-200 flex items-center justify-between px-6 lg:px-8">
          <div className="flex items-center gap-4">
            {/* Space for mobile toggle */}
            <div className="w-12 lg:hidden" />
            <h2 className="text-sm font-black text-slate-800 uppercase tracking-widest italic">{t('nav.clientPortal')} <span className="text-rivix">{t('nav.clientPortalHighlight')}</span></h2>
          </div>
          <div className="flex items-center gap-4">
            <LanguageSwitcher side="customer" />
            <NotificationBell mode="client" />
            <AccountMenu name={companyName} initials={initials} profileHref="/portal/account" />
          </div>
        </header>
        <main className="flex-1 overflow-y-auto">
          <div className="p-4 lg:p-10">
            {children}
          </div>
        </main>
      </div>
    </div>
    </I18nProvider>
  );
}
