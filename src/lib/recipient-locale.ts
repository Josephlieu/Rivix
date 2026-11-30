// Whose language a message goes out in (2026-11-29, approved). Server only.
// Customers: their SAVED language (user_preferences, set by the switcher), shown the way the customer side offers it.
// Reps and admins: always English (their pages are English), even when the customer they hear about is French.
import type { SupabaseClient } from '@supabase/supabase-js';
import { effectiveLocale, isLocale, type Locale } from '@/i18n/config';
import { tFor } from '@/i18n/dictionaries';
import type { T } from '@/i18n/translate';

/** The saved language of one login (customer side), or CA·EN. */
export async function customerLocale(admin: SupabaseClient, userId: string | null | undefined): Promise<Locale> {
  if (!userId) return 'en-CA';
  const { data } = await admin.from('user_preferences').select('locale').eq('user_id', userId).maybeSingle();
  return effectiveLocale(isLocale(data?.locale) ? data.locale : null, 'customer');
}
/** A translator for a customer's message (notification title and body). */
export async function customerT(admin: SupabaseClient, userId: string | null | undefined): Promise<{ locale: Locale; t: T }> {
  const locale = await customerLocale(admin, userId);
  return { locale, t: tFor(locale) };
}
/** A customer's saved language from the customer row's login (emails that know the customer, not the login). */
export async function customerLocaleById(admin: SupabaseClient, customerId: string | null | undefined): Promise<Locale> {
  if (!customerId) return 'en-CA';
  const { data } = await admin.from('customers').select('user_id').eq('id', customerId).maybeSingle();
  return customerLocale(admin, data?.user_id as string | null | undefined);
}
/** The saved language of a supplier login (2026-11-30): English or Simplified Chinese, the way the supplier side offers it. */
export async function supplierLocale(admin: SupabaseClient, userId: string | null | undefined): Promise<Locale> {
  if (!userId) return 'en-CA';
  const { data } = await admin.from('user_preferences').select('locale').eq('user_id', userId).maybeSingle();
  return effectiveLocale(isLocale(data?.locale) ? data.locale : null, 'supplier');
}
