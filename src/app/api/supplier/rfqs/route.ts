import { NextResponse } from 'next/server';
import { SUPPLIER_RFQ_COLUMNS, supplierCtx, supplierRfq } from '@/lib/supplier-hub/server';

// The RFQs this supplier is invited to (not revoked, not drafts), newest deadline first, with their own bid's revision.
// Never: other suppliers, how many were invited or bid, prices, customers, evaluations (2026-11-27).
export async function GET() {
  const c = await supplierCtx(); if (c instanceof NextResponse) return c;
  const { data: inv } = await c.admin.from('rfq_invitations').select('rfq_id').eq('supplier_id', c.supplierId).is('revoked_at', null);
  const ids = (inv ?? []).map((i) => i.rfq_id as string);
  if (!ids.length) return NextResponse.json({ rfqs: [] });
  const [{ data: rfqs }, { data: bids }, { data: awards }] = await Promise.all([
    c.admin.from('rfqs').select(SUPPLIER_RFQ_COLUMNS).in('id', ids).neq('status', 'draft').order('closes_at', { ascending: false }),
    c.admin.from('bids').select('rfq_id, current_revision, last_submitted_at').eq('supplier_id', c.supplierId).in('rfq_id', ids),
    c.admin.from('awards').select('rfq_id, approval_status, bid:bids(supplier_id)').in('rfq_id', ids),
  ]);
  const mine = new Map((bids ?? []).map((b) => [b.rfq_id as string, b]));
  const won = new Set(((awards ?? []) as unknown as Array<{ rfq_id: string; approval_status: string; bid: { supplier_id: string } | null }>).filter((a) => a.approval_status === 'approved' && a.bid?.supplier_id === c.supplierId).map((a) => a.rfq_id));
  return NextResponse.json({
    rfqs: ((rfqs ?? []) as Parameters<typeof supplierRfq>[0][]).map((r) => ({
      ...supplierRfq(r, won.has(r.id), false),
      myBid: mine.get(r.id) ? { revision: mine.get(r.id)!.current_revision as number, lastSubmittedAt: mine.get(r.id)!.last_submitted_at as string | null } : null,
    })),
  });
}
