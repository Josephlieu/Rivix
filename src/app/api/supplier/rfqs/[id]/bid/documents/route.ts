import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { SUPPLIER_DOCS_BUCKET, DOC_TYPES } from '@/lib/supplier-hub/constants';
import { checkSupplierDocument, documentName } from '@/lib/supplier-hub/files';
import { reencodeImage } from '@/lib/image-reencode';
import { isOwnPendingPath } from '@/lib/certificate-files';
import { SUPPLIER_DOCUMENT_COLUMNS, deny, invitedRfq, supplierCtx } from '@/lib/supplier-hub/server';
import { audit } from '@/lib/audit';

// Supporting document, step 2 (2026-11-27): { path, document_type, standard_id?, issuing_body?, expires_on? }. Only this
// login's own pending file; the type is taken from the CONTENT (PDF, JPEG or PNG, 10 MB); images are re-encoded (no
// metadata); the supplier's file name is never kept (a neutral name is given). Stored "uploaded" until RIVIX reviews it.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await supplierCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params;
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const path = String(body?.path ?? '');
  if (!isOwnPendingPath(path, c.userId)) return deny(400, 'upload_first', 'Upload the file first.');
  const drop = () => c.admin.storage.from(SUPPLIER_DOCS_BUCKET).remove([path]);
  const rfq = await invitedRfq(c.admin, id, c.supplierId);
  if (!rfq) { await drop(); return deny(404, 'not_found', 'RFQ not found.'); }
  if (rfq.status !== 'open' || Date.parse(rfq.closes_at) <= Date.now()) { await drop(); return deny(409, 'bid_window_closed', 'Bidding is closed for this RFQ.'); }
  const type = String(body?.document_type ?? '');
  if (!(DOC_TYPES as readonly string[]).includes(type)) { await drop(); return deny(400, 'document_type_required', 'Choose the document type.'); }
  const standardId = typeof body?.standard_id === 'string' && /^[0-9a-f-]{36}$/i.test(body.standard_id) ? body.standard_id : null;
  if (standardId) {
    const { data: s } = await c.admin.from('rfq_standards').select('standard_id').eq('rfq_id', id).eq('standard_id', standardId).maybeSingle();
    if (!s) { await drop(); return deny(400, 'standard_not_in_rfq', 'Choose one of the standards this RFQ lists.'); }
  }
  const issuer = typeof body?.issuing_body === 'string' ? body.issuing_body.trim().slice(0, 200) || null : null;
  const expires = typeof body?.expires_on === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(body.expires_on) ? body.expires_on : null;
  const { data: blob } = await c.admin.storage.from(SUPPLIER_DOCS_BUCKET).download(path);
  if (!blob) return deny(400, 'upload_unfinished', 'The upload did not finish. Please try again.');
  let bytes: Uint8Array = new Uint8Array(await blob.arrayBuffer());
  const chk = checkSupplierDocument(bytes);
  if ('error' in chk) { await drop(); return deny(400, chk.code, `Refused: ${chk.error}.`); }
  if (chk.type !== 'application/pdf') {
    const clean = await reencodeImage(bytes, chk.type);
    if ('error' in clean) { await drop(); return deny(400, 'file_type', `Refused: ${clean.error}.`); }
    bytes = clean.bytes;
  }
  await drop();
  let { data: bid } = await c.admin.from('bids').select('id').eq('rfq_id', id).eq('supplier_id', c.supplierId).maybeSingle();
  if (!bid) { const ins = await c.admin.from('bids').insert({ rfq_id: id, supplier_id: c.supplierId }).select('id').single(); if (ins.error) return deny(409, 'bid_window_closed', 'Bidding is closed for this RFQ.'); bid = ins.data; }
  const { count } = await c.admin.from('bid_documents').select('id', { count: 'exact', head: true }).eq('bid_id', bid.id);
  const finalPath = `${bid.id}/${crypto.randomUUID()}.${chk.type === 'application/pdf' ? 'pdf' : chk.type === 'image/png' ? 'png' : 'jpg'}`;
  const up = await c.admin.storage.from(SUPPLIER_DOCS_BUCKET).upload(finalPath, bytes, { contentType: chk.type, upsert: false });
  if (up.error) return deny(500, 'failed', 'The file could not be stored.');
  const row = { bid_id: bid.id, supplier_id: c.supplierId, display_name: documentName(rfq.number, type, (count ?? 0) + 1, chk.type), file_path: finalPath, mime_type: chk.type, file_size: bytes.length,
    file_sha256: crypto.createHash('sha256').update(bytes).digest('hex'), document_type: type, standard_id: standardId, issuing_body: issuer, expires_on: expires, uploaded_by: c.userId };
  const { data, error } = await c.admin.from('bid_documents').insert(row).select(SUPPLIER_DOCUMENT_COLUMNS).single();
  if (error) { await c.admin.storage.from(SUPPLIER_DOCS_BUCKET).remove([finalPath]); return deny(/bid_window_closed/.test(error.message) ? 409 : 400, /bid_window_closed/.test(error.message) ? 'bid_window_closed' : 'failed', 'Could not record the document.'); }
  const audited = await audit(c.admin, c.actor, { action: 'bid_document.upload', table: 'bid_documents', id: data.id, route: 'POST /api/supplier/rfqs/[id]/bid/documents',
    after: { rfq_number: rfq.number, supplier_id: c.supplierId, document_type: type, file_sha256: row.file_sha256, status: 'uploaded' } });
  return NextResponse.json({ document: data, ...audited }, { status: 201 });
}
