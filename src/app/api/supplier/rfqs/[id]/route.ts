import { NextResponse } from 'next/server';
import { SUPPLIER_DOCUMENT_COLUMNS, SUPPLIER_REVISION_COLUMNS, awardedTo, deny, invitedRfq, supplierCtx, supplierRfq } from '@/lib/supplier-hub/server';

// One RFQ for an invited supplier (2026-11-27): the RFQ text, the required standards, the released files (neutral names;
// withdrawn ones disappear; branding artwork only for the awarded supplier, after the award) and their OWN bid: every
// revision and their own documents. The first view is recorded (the invitation can then only be revoked, never deleted).
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await supplierCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params;
  const rfq = await invitedRfq(c.admin, id, c.supplierId);
  if (!rfq) return deny(404, 'not_found', 'RFQ not found.');
  await c.admin.from('rfq_invitations').update({ first_viewed_at: new Date().toISOString() }).eq('rfq_id', id).eq('supplier_id', c.supplierId).is('first_viewed_at', null);
  const won = await awardedTo(c.admin, id, c.supplierId);
  const [std, files, bid] = await Promise.all([
    c.admin.from('rfq_standards').select('standard_id, required, standard:standards(designation)').eq('rfq_id', id),
    c.admin.from('rfq_files').select('id, kind, display_name, mime_type, file_size').eq('rfq_id', id).not('released_at', 'is', null).is('withdrawn_at', null).order('created_at'),
    c.admin.from('bids').select('id, current_revision').eq('rfq_id', id).eq('supplier_id', c.supplierId).maybeSingle(),
  ]);
  const [revs, docs] = bid.data
    ? await Promise.all([
        c.admin.from('bid_revisions').select(SUPPLIER_REVISION_COLUMNS).eq('bid_id', bid.data.id).order('revision', { ascending: false }),
        c.admin.from('bid_documents').select(SUPPLIER_DOCUMENT_COLUMNS).eq('bid_id', bid.data.id).order('created_at'),
      ])
    : [{ data: [] }, { data: [] }];
  return NextResponse.json({
    rfq: supplierRfq(rfq, won, true),
    standards: ((std.data ?? []) as unknown as Array<{ standard_id: string; required: boolean; standard: { designation: string } | null }>).filter((s) => s.standard).map((s) => ({ id: s.standard_id, designation: s.standard!.designation, required: s.required })),
    files: ((files.data ?? []) as Array<{ id: string; kind: string; display_name: string; mime_type: string; file_size: number }>)
      .filter((f) => f.kind !== 'branding_artwork' || won)
      .map((f) => ({ id: f.id, kind: f.kind, name: f.display_name, type: f.mime_type, size: f.file_size })),
    bid: { revisions: revs.data ?? [], documents: docs.data ?? [] },
  });
}
