import { NextResponse } from 'next/server';
import { SUPPLIER_DOCS_BUCKET } from '@/lib/supplier-hub/constants';
import { deny, invitedRfq, supplierCtx } from '@/lib/supplier-hub/server';

// One of this supplier's OWN documents (2026-11-27): a redirect to a 5-minute signed link, as a download.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; docId: string }> }) {
  const c = await supplierCtx(); if (c instanceof NextResponse) return c;
  const { id, docId } = await params;
  const notFound = deny(404, 'not_found', 'Document not found.');
  if (!(await invitedRfq(c.admin, id, c.supplierId)) || !/^[0-9a-f-]{36}$/i.test(docId)) return notFound;
  const { data: d } = await c.admin.from('bid_documents').select('file_path, display_name, supplier_id, bid:bids(rfq_id)').eq('id', docId).maybeSingle();
  const doc = d as unknown as { file_path: string; display_name: string; supplier_id: string; bid: { rfq_id: string } | null } | null;
  if (!doc || doc.supplier_id !== c.supplierId || doc.bid?.rfq_id !== id) return notFound;
  const { data } = await c.admin.storage.from(SUPPLIER_DOCS_BUCKET).createSignedUrl(doc.file_path, 300, { download: doc.display_name });
  if (!data?.signedUrl) return deny(500, 'failed', 'Could not open the file.');
  return NextResponse.redirect(data.signedUrl, 302);
}
