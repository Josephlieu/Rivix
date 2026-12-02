import { I18nProvider } from '@/i18n/client';
import { effectiveLocale } from '@/i18n/config';
import { clientMessagesFor } from '@/i18n/dictionaries';
import { selectedLocale } from '@/i18n/server';

// The supplier side's language (2026-11-27): English or 简体中文 (saved choice > cookie > location China > browser > English).
export default async function SupplierI18n({ children }: { children: React.ReactNode }) {
  const selected = await selectedLocale('supplier');
  const locale = effectiveLocale(selected, 'supplier');
  return <I18nProvider selected={selected} locale={locale} messages={clientMessagesFor(locale, 'supplier')}><div lang={locale} className="contents">{children}</div></I18nProvider>;
}
