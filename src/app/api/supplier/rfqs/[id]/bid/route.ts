import { NextRequest, NextResponse } from 'next/server';
import { businessToday } from '@/lib/compliance';
import { checkBid } from '@/lib/supplier-hub/bid';
import { deny, invitedRfq, supplierCtx } from '@/lib/supplier-hub/server';
import { audit } from '@/lib/audit';

// Submit a bid: every submission is a NEW revision (2026-11-27); nothing is changed or deleted. Only while the RFQ is open
// and before its deadline (the database refuses it too, by its own clock). The supplier never sends landed cost or logistics:
// a body that tries is refused (RIVIX calculates landed cost from the price and Incoterm).
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await supplierCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params;
  const rfq = await invitedRfq(c.admin, id, c.supplierId);
  if (!rfq) return deny(404, 'not_found', 'RFQ not found.');
  if (rfq.status !== 'open' || Date.parse(rfq.closes_at) <= Date.now()) return deny(409, 'bid_window_closed', 'Bidding is closed for this RFQ.');
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== 'object' || Array.isArray(body)) return deny(400, 'bad_request', 'Bad request');
  const chk = checkBid(body as Record<string, unknown>, businessToday(new Date()));
  if ('errors' in chk) return NextResponse.json({ error: 'Check the highlighted fields.', code: 'invalid_bid', errors: chk.errors }, { status: 400 });
  let { data: bid } = await c.admin.from('bids').select('id, current_revision, first_submitted_at').eq('rfq_id', id).eq('supplier_id', c.supplierId).maybeSingle();
  if (!bid) {
    const ins = await c.admin.from('bids').insert({ rfq_id: id, supplier_id: c.supplierId }).select('id, current_revision, first_submitted_at').single();
    if (ins.error) {
      if (/bid_window_closed/.test(ins.error.message)) return deny(409, 'bid_window_closed', 'Bidding is closed for this RFQ.');
      ({ data: bid } = await c.admin.from('bids').select('id, current_revision, first_submitted_at').eq('rfq_id', id).eq('supplier_id', c.supplierId).maybeSingle()); // another tab made it
      if (!bid) return deny(500, 'failed', 'Could not save your bid.');
    } else bid = ins.data;
  }
  const revision = (bid.current_revision as number) + 1;
  const { data: rev, error } = await c.admin.from('bid_revisions').insert({ ...chk.value, bid_id: bid.id, revision, submitted_by: c.userId }).select('revision, submitted_at').single();
  if (error) {
    if (/bid_window_closed/.test(error.message)) return deny(409, 'bid_window_closed', 'Bidding is closed for this RFQ.');
    if (error.code === '23505') return deny(409, 'bid_conflict', 'Another submission arrived at the same moment. Reload and try again.');
    return deny(400, 'invalid_bid', 'Could not save your bid. Check the fields.');
  }
  await c.admin.from('bids').update({ current_revision: revision, last_submitted_at: rev.submitted_at, first_submitted_at: bid.first_submitted_at ?? rev.submitted_at }).eq('id', bid.id).lt('current_revision', revision);
  const audited = await audit(c.admin, c.actor, { action: 'bid.submit', table: 'bids', id: bid.id, route: 'POST /api/supplier/rfqs/[id]/bid',
    after: { rfq_number: rfq.number, supplier_id: c.supplierId, revision, unit_price: chk.value.unit_price, currency: chk.value.currency, price_unit: chk.value.price_unit, incoterm: chk.value.incoterm } });
  return NextResponse.json({ ok: true, revision, submittedAt: rev.submitted_at, ...audited }, { status: 201 });
}
