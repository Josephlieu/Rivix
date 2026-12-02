// Deal Room, admin side (2026-12-01, approved). Admin routes only (two-step admins).
//   - A new price list or rules version is approved at once by the admin who saves it, unless the "second admin approves"
//     switch is on: then it waits ("pending") until ANOTHER admin approves it (the database refuses self-approval).
//   - Every other admin gets an in-app alert for each new version.
//   - The rules page warns when the rules could push a family to its minimum price (or show it through the range).
import type { SupabaseClient } from '@supabase/supabase-js';
import { adminUserIds, notifyUsers } from '@/lib/notify';
import { floorWarnings, type PriceList, type Rules } from './estimate';

export const isMoney = (v: unknown): v is string => typeof v === 'string' && /^\d{1,7}(\.\d{1,2})?$/.test(v) && Number(v) > 0;
export const isCurrency = (v: unknown): v is string => typeof v === 'string' && /^[A-Z]{3}$/.test(v);
export async function alertOtherAdmins(admin: SupabaseClient, selfId: string, title: string, body: string) {
  const ids = (await adminUserIds(admin)).filter((id) => id !== selfId);
  await notifyUsers(admin, ids, { kind: 'deal_room', title, body, link: '/admin/sourcing/deal-room' });
}
/** Every family's newest approved price list in every currency (server only). */
export async function allApprovedPrices(admin: SupabaseClient): Promise<PriceList[]> {
  const { data } = await admin.from('deal_price_lists').select('family_id, currency, version, from_price::text, min_price::text').eq('status', 'approved').order('version', { ascending: false }).limit(10000);
  const seen = new Set<string>(); const out: PriceList[] = [];
  for (const r of (data ?? []) as Array<{ family_id: string; currency: string; from_price: string; min_price: string }>) {
    const k = `${r.family_id}|${r.currency}`; if (seen.has(k)) continue; seen.add(k);
    out.push({ family_id: r.family_id, currency: r.currency, from_price: r.from_price, min_price: r.min_price });
  }
  return out;
}
/** The floor warnings of these rules, with the family names. */
export async function namedWarnings(admin: SupabaseClient, rules: Rules, prices?: PriceList[]) {
  const list = floorWarnings(rules, prices ?? await allApprovedPrices(admin));
  if (!list.length) return [];
  const { data } = await admin.from('product_families').select('id, code, name').in('id', [...new Set(list.map((w) => w.family_id))]);
  const names = new Map(((data ?? []) as Array<{ id: string; code: string; name: string }>).map((f) => [f.id, `${f.code} · ${f.name}`]));
  return list.map((w) => ({ ...w, family: names.get(w.family_id) ?? w.family_id }));
}
export const nextVersion = async (admin: SupabaseClient, table: 'deal_price_lists' | 'deal_rule_versions', match: Record<string, string> = {}) => {
  let q = admin.from(table).select('version').order('version', { ascending: false }).limit(1);
  for (const [k, v] of Object.entries(match)) q = q.eq(k, v);
  const { data } = await q.maybeSingle();
  return ((data as { version: number } | null)?.version ?? 0) + 1;
};
