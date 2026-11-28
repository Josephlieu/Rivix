import { NextResponse } from 'next/server';
import { RFQ_BUCKET } from '@/lib/supplier-hub/constants';
import { awardedTo, deny, invitedRfq, supplierCtx } from '@/lib/supplier-hub/server';

// A released RFQ file for an invited supplier (2026-11-27): a redirect to a 5-minute signed link, always as a download
// under its neutral name. Not released, withdrawn, another RFQ's, or artwork before an award to this supplier: 404.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string; fileId: string }> }) {
  const c = await supplierCtx(); if (c instanceof NextResponse) return c;
  const { id, fileId } = await params;
  const notFound = deny(404, 'not_found', 'File not found.');
  if (!(await invitedRfq(c.admin, id, c.supplierId)) || !/^[0-9a-f-]{36}$/i.test(fileId)) return notFound;
  const { data: f } = await c.admin.from('rfq_files').select('file_path, display_name, kind, released_at, withdrawn_at').eq('id', fileId).eq('rfq_id', id).maybeSingle();
  if (!f || !f.released_at || f.withdrawn_at || (f.kind === 'branding_artwork' && !(await awardedTo(c.admin, id, c.supplierId)))) return notFound;
  const { data } = await c.admin.storage.from(RFQ_BUCKET).createSignedUrl(f.file_path, 300, { download: f.display_name });
  if (!data?.signedUrl) return deny(500, 'failed', 'Could not open the file.');
  return NextResponse.redirect(data.signedUrl, 302);
}
