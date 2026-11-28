import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { SUPPLIER_DOCS_BUCKET } from '@/lib/supplier-hub/constants';
import { isId } from '@/lib/supplier-hub/admin';
import { audit } from '@/lib/audit';

// A supplier's supporting document (2026-11-27, admins). GET: always a DOWNLOAD (Content-Disposition: attachment, a
// 5-minute link), never shown inline. PATCH { action: 'verify' } (needs the issuing body and, for a certificate or lab
// report, the expiry date) | { action: 'reject', reason }.
type P = { params: Promise<{ id: string }> };
export async function GET(_req: NextRequest, { params }: P) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('Document not found.', 404);
  const { data: d } = await c.admin.from('bid_documents').select('file_path, display_name').eq('id', id).maybeSingle();
  if (!d) return bad('Document not found.', 404);
  const { data } = await c.admin.storage.from(SUPPLIER_DOCS_BUCKET).createSignedUrl(d.file_path, 300, { download: d.display_name });
  if (!data?.signedUrl) return bad('Could not open the file.', 500);
  return NextResponse.json({ url: data.signedUrl, name: d.display_name });
}
export async function PATCH(req: NextRequest, { params }: P) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('Document not found.', 404);
  const body = await readJson(req); if (!body) return bad('Bad request');
  const { data: d } = await c.admin.from('bid_documents').select('id, status, document_type, issuing_body, expires_on, display_name').eq('id', id).maybeSingle();
  if (!d) return bad('Document not found.', 404);
  if (d.status !== 'uploaded') return bad('This document was already reviewed.', 409);
  let values: Record<string, unknown>;
  if (body.action === 'verify') {
    if (!d.issuing_body) return bad('The document has no issuing body; reject it and ask the supplier to upload it with one.', 409);
    if ((d.document_type === 'third_party_certificate' || d.document_type === 'accredited_lab_report') && !d.expires_on) return bad('A certificate or lab report needs an expiry date to be verified.', 409);
    values = { status: 'verified' };
  } else if (body.action === 'reject') {
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!reason || reason.length > 500) return bad('Give the reason (the supplier sees it).');
    values = { status: 'rejected', reject_reason: reason };
  } else return bad("action must be 'verify' or 'reject'.");
  const { error } = await c.admin.from('bid_documents').update({ ...values, reviewed_by: c.who.userId, reviewed_by_email: c.who.email, reviewed_at: new Date().toISOString() }).eq('id', id).eq('status', 'uploaded');
  if (error) return bad(error.message, 409);
  const audited = await audit(c.admin, c.actor, { action: values.status === 'verified' ? 'bid_document.verify' : 'bid_document.reject', table: 'bid_documents', id, route: 'PATCH /api/admin/bid-documents/[id]', before: { status: 'uploaded' }, after: { status: values.status, display_name: d.display_name } });
  return NextResponse.json({ ok: true, status: values.status, ...audited });
}
