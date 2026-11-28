import { NextResponse } from 'next/server';
import { adminCtx, bad } from '@/lib/catalog-route';
import { isId } from '@/lib/supplier-hub/admin';
import { latestEvaluations } from '@/lib/supplier-hub/evaluate-server';

// The comparison dashboard's data (2026-11-27, ADMIN ONLY): each bid's supplier, current revision, latest evaluation
// (landed cost per unit and per order, lead time, flags, disqualification, rank) and its documents' review state.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('RFQ not found.', 404);
  const { data: bids } = await c.admin.from('bids').select('id, supplier_id, current_revision, first_submitted_at, last_submitted_at, supplier:suppliers(code, name)').eq('rfq_id', id).gt('current_revision', 0);
  const list = (bids ?? []) as unknown as Array<{ id: string; current_revision: number }>;
  const ids = list.map((b) => b.id);
  const [revs, docs, evals] = await Promise.all([
    ids.length ? c.admin.from('bid_revisions').select('bid_id, revision, unit_price, currency, price_unit, units_per_carton, moq, moq_unit, quantity_breaks, incoterm, named_place, production_lead_days, sample_lead_days, sample_price, tooling_charge, artwork_charge, packing, origin_country, valid_until, exclusions, supplier_notes, submitted_at').in('bid_id', ids).order('revision', { ascending: false }) : { data: [] },
    ids.length ? c.admin.from('bid_documents').select('id, bid_id, display_name, document_type, standard_id, issuing_body, expires_on, status, reviewed_by_email, reviewed_at, reject_reason, created_at').in('bid_id', ids) : { data: [] },
    latestEvaluations(c.admin, id),
  ]);
  return NextResponse.json({ bids: list.map((b) => ({
    ...b,
    revisions: (revs.data ?? []).filter((r) => r.bid_id === b.id),
    documents: (docs.data ?? []).filter((d) => d.bid_id === b.id),
    evaluation: evals.find((e) => e.bid_id === b.id) ?? null,
  })).sort((x, y) => ((x.evaluation?.rank as number | null) ?? 1e9) - ((y.evaluation?.rank as number | null) ?? 1e9)) });
}
