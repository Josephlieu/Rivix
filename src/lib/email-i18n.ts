// The language of an email to a customer (2026-11-29, approved). Pure (relative imports): the email builders and tests use it.
// Emails to customers go out in the recipient's SAVED language (user_preferences); reps and admins always get English.
import { tFor } from '../i18n/dictionaries';
import { effectiveLocale, isLocale, type Locale } from '../i18n/config';
import type { T } from '../i18n/translate';

export type EmailLang = { locale: Locale; t: T; lang: string; footer?: [string, string] };
/** What an email builder needs for this locale (customer side: CA·EN, QC·FR, US·EN). English keeps the template's footer. */
export function emailLang(locale: Locale | string | null | undefined = 'en-CA'): EmailLang {
  const l = effectiveLocale(isLocale(locale) ? locale : null, 'customer');
  const t = tFor(l);
  return { locale: l, t, lang: l.slice(0, 2), ...(l.startsWith('en') ? {} : { footer: [t('email.footer1'), t('email.footer2')] as [string, string] }) };
}
