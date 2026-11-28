// Supplier Hub, server side (2026-11-27). Server only.
//   supplierCtx(): every supplier API starts here. In order: signed in; the supplier role; the two-step sign-in done (aal2);
//   a supplier login that RIVIX approved (not pending, not suspended); the supplier switched on; and, for anything about RFQs,
//   the CURRENT NDA version accepted. The supplier always comes from the session, never from the request.
//   Rate limits keep only hashes of the email or IP (never the value). Supplier views are built field by field from fixed
//   lists: no staff email or staff user id, no customer, price, margin, evaluation, award detail or bid count ever leaves.
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import type { SupabaseClient } from '@supabase/supabase-js';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { createAdminClient } from '@/lib/supabase-admin';
import { readAdminSession } from '@/lib/admin-session';
import { isSupplierUser } from '@/lib/admin-auth';
import type { AuditActor } from '@/lib/audit';
import { supplierOutcome } from './constants';

export type SupplierCtx = { admin: SupabaseClient; userId: string; email: string; supplierId: string; supplierName: string; actor: AuditActor };
export const deny = (status: number, code: string, error: string) => NextResponse.json({ error, code }, { status });

/** The current NDA version (the highest published one), or null when none is published yet. */
export async function currentNdaVersion(admin: SupabaseClient): Promise<number | null> {
  const { data } = await admin.from('nda_versions').select('version').not('published_at', 'is', null).order('version', { ascending: false }).limit(1);
  return (data?.[0]?.version as number | undefined) ?? null;
}

export async function supplierCtx({ nda = true }: { nda?: boolean } = {}): Promise<SupplierCtx | NextResponse> {
  const s = await readAdminSession(await createSupabaseServerClient());
  if (!s.user) return deny(401, 'signed_out', 'Please sign in.');
  if (!isSupplierUser(s.user)) return deny(403, 'not_supplier', 'Only supplier accounts can use this.');
  if (s.aal !== 'aal2') return deny(401, 'two_step_required', 'Finish the two-step sign-in first.');
  const admin = createAdminClient();
  const { data: su } = await admin.from('supplier_users').select('supplier_id, status, supplier:suppliers(name, active)').eq('user_id', s.user.id).maybeSingle();
  const link = su as unknown as { supplier_id: string; status: string; supplier: { name: string; active: boolean } | null } | null;
  if (!link) return deny(403, 'no_supplier_link', 'This login is not linked to a supplier.');
  if (link.status === 'pending') return deny(403, 'awaiting_approval', 'RIVIX has not approved this login yet.');
  if (link.status === 'suspended') return deny(403, 'suspended', 'This login is suspended. Contact RIVIX.');
  if (!link.supplier?.active) return deny(403, 'supplier_inactive', 'This supplier account is switched off. Contact RIVIX.');
  if (nda) {
    const v = await currentNdaVersion(admin);
    if (v === null) return deny(403, 'nda_not_published', 'RIVIX has not published the confidentiality agreement yet.');
    const { data: acc } = await admin.from('nda_acceptances').select('id').eq('user_id', s.user.id).eq('version', v).limit(1);
    if (!acc?.length) return deny(403, 'nda_required', 'Accept the current confidentiality agreement first.');
  }
  const email = (s.user.email ?? '').toLowerCase();
  return { admin, userId: s.user.id, email, supplierId: link.supplier_id, supplierName: link.supplier?.name ?? '', actor: { userId: s.user.id, role: 'supplier', email } };
}

// ---- Rate limits ------------------------------------------------------------------------------------------------------
const sha = (v: string) => crypto.createHash('sha256').update(v).digest('hex');
/** The caller's IP as a hash. Only headers Vercel sets are trusted; off Vercel, tests may stand in with x-rivix-test-ip
 *  (only when RIVIX_TEST_IP=1, which only the local test server sets); otherwise every local caller shares one key. */
export function callerKey(req: NextRequest, kind: string): string {
  const onVercel = process.env.VERCEL === '1';
  const ip = onVercel
    ? req.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim() || req.headers.get('x-real-ip')?.trim() || 'unknown'
    : process.env.RIVIX_TEST_IP === '1' ? req.headers.get('x-rivix-test-ip')?.trim() || 'local-dev' : 'local-dev';
  return sha(`supplier-${kind}:ip:${ip}`);
}
export const emailKey = (email: string) => sha(`supplier-login:email:${email.trim().toLowerCase()}`);
export async function failures(admin: SupabaseClient, kind: string, key: string, minutes: number): Promise<number> {
  const since = new Date(Date.now() - minutes * 60_000).toISOString();
  const { count } = await admin.from('supplier_access_attempts').select('id', { count: 'exact', head: true }).eq('kind', kind).eq('key_hash', key).eq('ok', false).gte('at', since);
  return count ?? 0;
}
export async function countSince(admin: SupabaseClient, kind: string, key: string, minutes: number): Promise<number> {
  const since = new Date(Date.now() - minutes * 60_000).toISOString();
  const { count } = await admin.from('supplier_access_attempts').select('id', { count: 'exact', head: true }).eq('kind', kind).eq('key_hash', key).gte('at', since);
  return count ?? 0;
}
export async function recordAttempt(admin: SupabaseClient, kind: string, keys: string[], ok: boolean) {
  await admin.from('supplier_access_attempts').insert(keys.map((key_hash) => ({ kind, key_hash, ok })));
  await admin.from('supplier_access_attempts').delete().lt('at', new Date(Date.now() - 2 * 86_400_000).toISOString());
}
export const hashToken = (token: string) => sha(`supplier-invite:${token}`);

// ---- What a supplier may see ---------------------------------------------------------------------------------------------
export const SUPPLIER_RFQ_COLUMNS = 'id, number, title, spec, quantity, unit, size_mix, delivery_region, required_by, preferred_incoterm, closes_at, status';
export const SUPPLIER_REVISION_COLUMNS = 'revision, unit_price, currency, price_unit, units_per_carton, moq, moq_unit, quantity_breaks, incoterm, named_place, production_lead_days, sample_lead_days, sample_price, tooling_charge, artwork_charge, packing, origin_country, valid_until, exclusions, supplier_notes, submitted_at';
export const SUPPLIER_DOCUMENT_COLUMNS = 'id, display_name, mime_type, file_size, document_type, standard_id, issuing_body, expires_on, status, reject_reason, created_at';

type RfqRow = { id: string; number: string; title: string; spec: string; quantity: number; unit: string; size_mix: unknown; delivery_region: string | null; required_by: string | null; preferred_incoterm: string | null; closes_at: string; status: string };
/** One RFQ as a supplier sees it: exactly these keys. `outcome` is the only thing said about the result. */
export function supplierRfq(r: RfqRow, awardedToMe: boolean, detail: boolean) {
  const base = { id: r.id, number: r.number, title: r.title, quantity: r.quantity, unit: r.unit, closesAt: r.closes_at, requiredBy: r.required_by, outcome: supplierOutcome(r.status, awardedToMe, r.closes_at) };
  return detail ? { ...base, spec: r.spec, sizeMix: Array.isArray(r.size_mix) ? r.size_mix : [], deliveryRegion: r.delivery_region, preferredIncoterm: r.preferred_incoterm } : base;
}
/** Is this supplier the awarded one (an APPROVED award on their bid)? Used only to say "awarded" / "not awarded". */
export async function awardedTo(admin: SupabaseClient, rfqId: string, supplierId: string): Promise<boolean> {
  const { data } = await admin.from('awards').select('approval_status, bid:bids(supplier_id)').eq('rfq_id', rfqId).maybeSingle();
  const a = data as unknown as { approval_status: string; bid: { supplier_id: string } | null } | null;
  return Boolean(a && a.approval_status === 'approved' && a.bid?.supplier_id === supplierId);
}
/** The invitation of this supplier to this RFQ, if it exists and is not revoked (and the RFQ is not a draft). */
export async function invitedRfq(admin: SupabaseClient, rfqId: string, supplierId: string): Promise<RfqRow | null> {
  if (!/^[0-9a-f-]{36}$/i.test(rfqId)) return null;
  const { data: inv } = await admin.from('rfq_invitations').select('rfq_id').eq('rfq_id', rfqId).eq('supplier_id', supplierId).is('revoked_at', null).maybeSingle();
  if (!inv) return null;
  const { data } = await admin.from('rfqs').select(SUPPLIER_RFQ_COLUMNS).eq('id', rfqId).neq('status', 'draft').maybeSingle();
  return (data as RfqRow | null) ?? null;
}
