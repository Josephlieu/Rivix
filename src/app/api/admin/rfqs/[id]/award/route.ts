import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { isId } from '@/lib/supplier-hub/admin';
import { latestEvaluations } from '@/lib/supplier-hub/evaluate-server';
import { audit } from '@/lib/audit';

// Award (2026-11-27, either two-step admin; never automatic, never by AI):
//   { action: 'award', bid_id, reason }: the RFQ must be closed (or past its deadline: it is closed first); the bid must
//     have a current evaluation and must not be disqualified; a reason is required; who and when are recorded. When the
//     second-approval setting is on and the order amount (landed, CAD) is above it, the award waits for ANOTHER admin.
//   { action: 'approve' }: that second admin approves (the database refuses the same admin).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('RFQ not found.', 404);
  const body = await readJson(req); if (!body) return bad('Bad request');
  const { data: rfq } = await c.admin.from('rfqs').select('id, number, status, closes_at').eq('id', id).maybeSingle();
  if (!rfq) return bad('RFQ not found.', 404);
  if (body.action === 'approve') {
    const { data: aw } = await c.admin.from('awards').select('id, awarded_by, approval_status').eq('rfq_id', id).maybeSingle();
    if (!aw || aw.approval_status !== 'pending_second_approval') return bad('There is no award waiting for approval.', 409);
    if (aw.awarded_by === c.who.userId) return bad('Another admin must approve this award.', 409);
    const { error } = await c.admin.from('awards').update({ approval_status: 'approved', second_approver: c.who.userId, second_approver_email: c.who.email, second_approved_at: new Date().toISOString() }).eq('id', aw.id).eq('approval_status', 'pending_second_approval');
    if (error) return bad(/awards_second_is_another_admin/.test(error.message) ? 'Another admin must approve this award.' : error.message, 409);
    await c.admin.from('rfqs').update({ status: 'awarded' }).eq('id', id);
    const audited = await audit(c.admin, c.actor, { action: 'award.approve', table: 'awards', id: aw.id, route: 'POST /api/admin/rfqs/[id]/award', after: { rfq_number: rfq.number, approval_status: 'approved' } });
    return NextResponse.json({ ok: true, ...audited });
  }
  if (body.action !== 'award') return bad("action must be 'award' or 'approve'.");
  const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
  if (!reason || reason.length > 2000) return bad('Give the reason for this award.');
  if (!isId(body.bid_id)) return bad('Choose the bid.');
  if (rfq.status === 'open' && Date.parse(rfq.closes_at) <= Date.now()) { await c.admin.from('rfqs').update({ status: 'closed' }).eq('id', id); rfq.status = 'closed'; }
  if (rfq.status !== 'closed') return bad(rfq.status === 'open' ? 'Bidding is still open. Close the RFQ first.' : `Not possible while the RFQ is ${rfq.status}.`, 409);
  const { data: bid } = await c.admin.from('bids').select('id, supplier_id, current_revision, supplier:suppliers(code)').eq('id', body.bid_id).eq('rfq_id', id).maybeSingle();
  if (!bid || !bid.current_revision) return bad('That bid is not on this RFQ.', 404);
  const ev = (await latestEvaluations(c.admin, id)).find((e) => e.bid_id === bid.id);
  if (!ev || ev.revision !== bid.current_revision) return bad('Evaluate the bids first (the latest revision has no evaluation).', 409);
  if (ev.disqualified) return bad('This bid is disqualified (for example a missing required certification) and cannot be awarded.', 409);
  const amount = ev.landed_order_cents === null ? null : Number(ev.landed_order_cents) / 100;
  const { data: settings } = await c.admin.from('sourcing_settings').select('award_second_approval_above_cad').eq('id', 1).maybeSingle();
  const threshold = settings?.award_second_approval_above_cad === null || settings?.award_second_approval_above_cad === undefined ? null : Number(settings.award_second_approval_above_cad);
  const needsSecond = threshold !== null && (amount === null || amount > threshold);
  const { data: aw, error } = await c.admin.from('awards').insert({ rfq_id: id, bid_id: bid.id, revision: bid.current_revision, evaluation_id: ev.id, reason, amount_cad: amount, awarded_by: c.who.userId, awarded_by_email: c.who.email, approval_status: needsSecond ? 'pending_second_approval' : 'approved' }).select('id, approval_status').single();
  if (error) return bad(error.code === '23505' ? 'This RFQ is already awarded.' : error.message, 409);
  if (!needsSecond) await c.admin.from('rfqs').update({ status: 'awarded' }).eq('id', id);
  const audited = await audit(c.admin, c.actor, { action: 'award.create', table: 'awards', id: aw.id, route: 'POST /api/admin/rfqs/[id]/award',
    after: { rfq_number: rfq.number, supplier_code: (bid as unknown as { supplier: { code: string } | null }).supplier?.code, revision: bid.current_revision, amount_cad: amount, approval_status: aw.approval_status }, note: reason });
  return NextResponse.json({ award: aw, ...audited }, { status: 201 });
}
