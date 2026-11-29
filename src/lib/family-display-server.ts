// Server side of the family display (2026-11-29): the French for the families a customer page shows, as one map
// { familyId: FamilyDisplay }, sent BESIDE the families (the family objects themselves keep their exact English keys).
// Only a customer page in a translated language gets one; English, reps and admins get an empty map.
import type { SupabaseClient } from '@supabase/supabase-js';
import { messagesFor } from '@/i18n/dictionaries';
import type { Locale } from '@/i18n/config';
import type { OptionGroup } from '@/lib/catalog-families';
import { TRANSLATION_LANGUAGES, familyDisplay, type FamilyDisplay, type TranslationRow } from '@/lib/family-translations';

type Fam = { id: string; name: string; description: string | null; category: string; categoryLabel?: string; typicalOptions: OptionGroup[] };

/** The category's name in this locale (message key categories.<key>), else the database label. */
export function categoryName(locale: Locale, key: string, dbLabel: string): string {
  return messagesFor(locale)[`categories.${key}`] ?? dbLabel;
}

export async function familyDisplays(admin: SupabaseClient, families: Fam[], locale: Locale): Promise<Record<string, FamilyDisplay>> {
  if (!families.length || !(TRANSLATION_LANGUAGES as readonly string[]).includes(locale)) return {};
  const ids = [...new Set(families.map((f) => f.id))];
  const { data } = await admin.from('family_translations').select('family_id, name, description, option_labels').eq('language', locale).in('family_id', ids);
  const byId = new Map(((data ?? []) as TranslationRow[]).map((r) => [r.family_id, r]));
  const out: Record<string, FamilyDisplay> = {};
  for (const f of families) out[f.id] = familyDisplay({ ...f, categoryLabel: f.categoryLabel ?? f.category }, byId.get(f.id), categoryName(locale, f.category, f.categoryLabel ?? f.category));
  return out;
}

/** The same, from family ids (carts, requests, samples): reads the English families first. */
export async function displaysForIds(admin: SupabaseClient, familyIds: Array<string | null | undefined>, locale: Locale): Promise<Record<string, FamilyDisplay>> {
  const ids = [...new Set(familyIds.filter((x): x is string => typeof x === 'string'))];
  if (!ids.length || !(TRANSLATION_LANGUAGES as readonly string[]).includes(locale)) return {};
  const { data } = await admin.from('product_families').select('id, name, description, category, typical_options').in('id', ids);
  const fams = ((data ?? []) as Array<{ id: string; name: string; description: string | null; category: string; typical_options: OptionGroup[] }>)
    .map((f) => ({ id: f.id, name: f.name, description: f.description, category: f.category, typicalOptions: Array.isArray(f.typical_options) ? f.typical_options : [] }));
  return familyDisplays(admin, fams, locale);
}
