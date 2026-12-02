// Deal Room, server side (2026-12-01, approved). The customer-safe catalogue (published families only, with their
// approved "from" price, images and backed certifications; never the minimum price, supplier, product, cost or margin
// fields: every response object is built field by field), the current rules, and the customer's draft build.
import type { SupabaseClient } from '@supabase/supabase-js';
import { publishedFamilies, type FamilyView } from '@/lib/catalog-public';
import { familyDisplays } from '@/lib/family-display-server';
import type { Locale } from '@/i18n/config';
import { checkRules, estimate, publicEstimate, type BuildInput, type PriceList, type Rules } from './estimate';

/** The version of the marketing-consent wording (dealRoom.consent); change it whenever that wording changes. */
export const CONSENT_VERSION = 'deal-room-consent-1';
export const BUILD_COLUMNS = 'id, customer_id, status, rep_id, industry_key, headcount, lines, program, currency, rule_version_id, estimate, contact_name, contact_title, company, email, phone, renewal_date, notes, privacy_shown, marketing_opt_in, locale, sent_at, created_at, updated_at';
export const PRICE_COLUMNS = 'id, family_id, currency, version, from_price::text, min_price::text, note, status, created_by, created_by_email, created_at, approved_by_email, approved_at';
export const RULE_COLUMNS = 'id, version, rules, note, status, created_by, created_by_email, created_at, approved_by_email, approved_at';
const dec = (v: unknown) => { const s = String(v); return s.includes('.') ? s.replace(/0+$/, '').replace(/\.$/, '') : s; };
const money2 = (v: unknown) => { const [w, f = ''] = String(v).split('.'); return `${w}.${(f + '00').slice(0, 2)}`; };

export async function dealSettings(admin: SupabaseClient) {
  const { data } = await admin.from('deal_room_settings').select('live, second_approval, updated_at, updated_by_email').eq('id', 1).maybeSingle();
  return (data ?? { live: false, second_approval: false, updated_at: null, updated_by_email: null }) as { live: boolean; second_approval: boolean; updated_at: string | null; updated_by_email: string | null };
}
/** The newest approved rule version (null when none). */
export async function currentRules(admin: SupabaseClient): Promise<{ id: string; version: number; rules: Rules } | null> {
  const { data } = await admin.from('deal_rule_versions').select('id, version, rules').eq('status', 'approved').order('version', { ascending: false }).limit(1).maybeSingle();
  if (!data) return null;
  const chk = checkRules((data as { rules: unknown }).rules);
  return 'rules' in chk ? { id: (data as { id: string }).id, version: (data as { version: number }).version, rules: chk.rules } : null;
}
/** The newest approved price per family in this currency (server only: it holds the minimum). */
export async function approvedPrices(admin: SupabaseClient, currency: string, familyIds?: string[]): Promise<Map<string, PriceList>> {
  let q = admin.from('deal_price_lists').select('family_id, currency, version, from_price::text, min_price::text').eq('status', 'approved').eq('currency', currency).order('version', { ascending: false }).limit(5000);
  if (familyIds) { if (!familyIds.length) return new Map(); q = q.in('family_id', familyIds); }
  const { data } = await q;
  const out = new Map<string, PriceList>();
  for (const r of (data ?? []) as Array<{ family_id: string; currency: string; from_price: string; min_price: string }>) {
    if (!out.has(r.family_id)) out.set(r.family_id, { family_id: r.family_id, currency: r.currency, from_price: money2(dec(r.from_price)), min_price: money2(dec(r.min_price)) });
  }
  return out;
}
export const accountCurrency = async (admin: SupabaseClient, customerId: string) =>
  (((await admin.from('customers').select('price_currency').eq('id', customerId).maybeSingle()).data as { price_currency?: string } | null)?.price_currency ?? 'CAD');

export type DealFamily = FamilyView & { from_price: string | null; industries: Array<{ key: string; sort: number }> };
/** The Deal Room catalogue: industries that have at least one published family, and the published families with their
 *  "from" price in the account's currency (null = "Price on quote"). Customer-safe: built from fixed fields. */
export async function dealCatalog(admin: SupabaseClient, locale: Locale, currency: string) {
  const [fams, { data: inds }, { data: links }] = await Promise.all([
    publishedFamilies(admin),
    admin.from('deal_industries').select('key, name_en, name_fr, sort').eq('active', true).order('sort').order('key'),
    admin.from('family_industries').select('family_id, industry_key, sort'),
  ]);
  const prices = await approvedPrices(admin, currency, fams.map((f) => f.id));
  const linkRows = (links ?? []) as Array<{ family_id: string; industry_key: string; sort: number }>;
  const visible = new Set(fams.map((f) => f.id));
  const families: DealFamily[] = fams.map((f) => ({ ...f, from_price: prices.get(f.id)?.from_price ?? null, industries: linkRows.filter((l) => l.family_id === f.id).map((l) => ({ key: l.industry_key, sort: l.sort })) }));
  const industries = ((inds ?? []) as Array<{ key: string; name_en: string; name_fr: string; sort: number }>)
    .filter((i) => linkRows.some((l) => l.industry_key === i.key && visible.has(l.family_id)))
    .map((i) => ({ key: i.key, name: locale === 'fr-CA' ? i.name_fr : i.name_en }));
  const displays = await familyDisplays(admin, fams, locale);
  return { industries, families, displays };
}

/** The customer's draft (made on first use). */
export async function draftBuild(admin: SupabaseClient, customerId: string, userId: string, currency: string) {
  const { data } = await admin.from('deal_builds').select(BUILD_COLUMNS).eq('customer_id', customerId).eq('status', 'draft').maybeSingle();
  if (data) return data as Record<string, unknown>;
  const ins = await admin.from('deal_builds').insert({ customer_id: customerId, created_by: userId, currency, program: { sites: 1, term: 'one_time', logos: 0, name_tags: false, fit_kit: false } }).select(BUILD_COLUMNS).single();
  if (ins.data) return ins.data as Record<string, unknown>;
  const again = await admin.from('deal_builds').select(BUILD_COLUMNS).eq('customer_id', customerId).eq('status', 'draft').maybeSingle(); // two tabs at once
  return again.data as Record<string, unknown>;
}
export const buildInput = (b: Record<string, unknown>): BuildInput => ({
  industry_key: (b.industry_key as string | null) ?? null, headcount: b.headcount as number,
  lines: (b.lines as BuildInput['lines']) ?? [], program: { province: null, sites: 1, term: 'one_time', timeline: null, logos: 0, name_tags: false, colour: null, fit_kit: false, ...(b.program as object) } as BuildInput['program'],
});
/** The estimate of a build, customer-safe (null when no rules are approved yet). */
export async function buildEstimate(admin: SupabaseClient, input: BuildInput, currency: string) {
  const r = await currentRules(admin);
  if (!r) return { rules: null, estimate: null };
  const prices = await approvedPrices(admin, currency, input.lines.map((l) => l.family_id));
  return { rules: r, estimate: publicEstimate(estimate(input, r.rules, prices, currency)) };
}
/** What the page may show about the rules: the tiers, the terms, the options' charges and the promises (not the cap). */
export const rulesForPage = (r: Rules) => ({ basis: r.basis, tiers: r.tiers, terms: r.terms, options: r.options, promises: r.promises });
/** The build as the customer, rep or admin may see it (never the minimum price). */
export function buildView(b: Record<string, unknown>) {
  const keys = ['id', 'status', 'industry_key', 'headcount', 'lines', 'program', 'currency', 'estimate', 'contact_name', 'contact_title', 'company', 'email', 'phone', 'renewal_date', 'notes', 'marketing_opt_in', 'locale', 'sent_at', 'created_at', 'updated_at'];
  return Object.fromEntries(keys.map((k) => [k, b[k] ?? null]));
}
