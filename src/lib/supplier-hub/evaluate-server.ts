// Runs the comparison for one RFQ on the server (2026-11-27, admin only): the current revision of every bid, the proofs
// (this RFQ's bid documents), RIVIX's assumptions, the pricing engine; stores a snapshot in bid_evaluations.
import type { SupabaseClient } from '@supabase/supabase-js';
import { businessToday } from '@/lib/compliance';
import { evaluateBids, type Assumptions, type BidInput, type Proof } from './ranking';

export async function runEvaluation(admin: SupabaseClient, rfqId: string, computedBy: string) {
  const { data: rfq } = await admin.from('rfqs').select('id, quantity, unit, required_by, closes_at').eq('id', rfqId).maybeSingle();
  if (!rfq) return null;
  const [std, adm, bids] = await Promise.all([
    admin.from('rfq_standards').select('standard_id, required').eq('rfq_id', rfqId),
    admin.from('rfq_admin').select('cost_assumptions').eq('rfq_id', rfqId).maybeSingle(),
    admin.from('bids').select('id, supplier_id, current_revision, last_submitted_at').eq('rfq_id', rfqId).gt('current_revision', 0),
  ]);
  const list = (bids.data ?? []) as Array<{ id: string; supplier_id: string; current_revision: number; last_submitted_at: string }>;
  const revs = list.length ? (await admin.from('bid_revisions').select('bid_id, revision, unit_price, currency, price_unit, units_per_carton, moq, moq_unit, incoterm, production_lead_days, valid_until, origin_country, submitted_at').in('bid_id', list.map((b) => b.id))).data ?? [] : [];
  const inputs: BidInput[] = list.map((b) => {
    const r = (revs as Array<Record<string, unknown>>).find((x) => x.bid_id === b.id && x.revision === b.current_revision)!;
    return { bid_id: b.id, supplier_id: b.supplier_id, revision: b.current_revision, submitted_at: String(r.submitted_at), unit_price: String(r.unit_price), currency: String(r.currency), price_unit: String(r.price_unit),
      units_per_carton: r.units_per_carton as number | null, moq: r.moq as number | null, moq_unit: r.moq_unit as string | null, incoterm: String(r.incoterm), production_lead_days: Number(r.production_lead_days), valid_until: String(r.valid_until), origin_country: r.origin_country as string | null };
  }).filter((b) => b.unit_price !== 'undefined');
  const proofs = list.length ? ((await admin.from('bid_documents').select('bid_id, standard_id, document_type, status, expires_on').in('bid_id', list.map((b) => b.id))).data ?? []) as Proof[] : [];
  const required = ((std.data ?? []) as Array<{ standard_id: string; required: boolean }>).filter((s) => s.required).map((s) => s.standard_id);
  const a = ((adm.data?.cost_assumptions ?? {}) as Assumptions);
  const evals = evaluateBids({ quantity: rfq.quantity, unit: rfq.unit, required_by: rfq.required_by, closes_at: rfq.closes_at }, required, inputs, proofs, a, businessToday(new Date()));
  if (evals.length) {
    const { error } = await admin.from('bid_evaluations').insert(evals.map((e) => ({ rfq_id: rfqId, bid_id: e.bid_id, revision: e.revision, landed_order_cents: e.landed_order_cents, landed_unit_cad: e.landed_unit_cad, total_lead_days: e.total_lead_days,
      breakdown: e.breakdown, assumptions: e.assumptions, disqualified: e.disqualified, disqualify_reasons: e.disqualify_reasons, flags: e.flags, rank: e.rank, computed_by: computedBy })));
    if (error) throw new Error(error.message);
  }
  return evals;
}
/** The latest evaluation of each bid (the newest snapshot). */
export async function latestEvaluations(admin: SupabaseClient, rfqId: string) {
  const { data } = await admin.from('bid_evaluations').select('id, bid_id, revision, landed_order_cents, landed_unit_cad, total_lead_days, breakdown, assumptions, disqualified, disqualify_reasons, flags, rank, computed_at').eq('rfq_id', rfqId).order('computed_at', { ascending: false });
  const seen = new Set<string>(), out: Array<Record<string, unknown>> = [];
  for (const e of (data ?? []) as Array<Record<string, unknown>>) { if (seen.has(e.bid_id as string)) continue; seen.add(e.bid_id as string); out.push(e); }
  return out;
}
