import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { isOwnPendingPath, safeName } from '@/lib/certificate-files';
import { PASTED_TEXT_MAX, checkPricingFile } from '@/lib/quote-intake/extract';
import { BUCKET, QUOTE_DOC_COLUMNS, deny, sha256 } from '@/lib/quote-intake/server';
import { isId } from '@/lib/quote-intake/validate';

// Quote document, step 2 (2026-12-01, admin only). A supplier's quote (with its supplier and request) or a competitor's
// price list (with the competitor's name), as one of:
//   { path, original_name }  a file uploaded in step 1 (only this admin's own pending file). Its type is taken from the
//                            CONTENT (Excel without macros, CSV, PDF, JPEG/PNG/WebP); anything else is refused and deleted.
//                            It is moved into the private bucket and only ever leaves it as a download.
//   { pasted_text }          an email's text, pasted.
// no_customer_name_confirmed: the admin ticked "no customer name in this file" (needed before a photo or scan, which the
// server cannot read, is sent to the AI).
const EXT: Record<string, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx', 'text/csv': 'csv' };
export async function POST(req: Request) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  const path = typeof b.path === 'string' ? b.path : null;
  const drop = async () => { if (path && isOwnPendingPath(path, c.who.userId)) await c.admin.storage.from(BUCKET).remove([path]); };
  const kind = b.kind === 'supplier_quote' || b.kind === 'competitor_price' ? b.kind : null;
  const errors: string[] = [];
  if (!kind) errors.push('Kind: supplier_quote or competitor_price.');
  const requestId = b.request_id === undefined || b.request_id === null ? null : isId(b.request_id) ? b.request_id : (errors.push('request_id is not an id.'), null);
  const supplierId = kind === 'supplier_quote' ? (isId(b.supplier_id) ? b.supplier_id : (errors.push('Choose the supplier.'), null)) : null;
  const competitor = kind === 'competitor_price' ? (typeof b.competitor_name === 'string' && b.competitor_name.trim() ? b.competitor_name.trim().slice(0, 200) : (errors.push('Name the competitor or market source.'), null)) : null;
  if (kind === 'supplier_quote' && !requestId) errors.push('A supplier quote belongs to a pricing request.');
  const pasted = typeof b.pasted_text === 'string' ? b.pasted_text : null;
  if (!!pasted === !!path) errors.push('Send a file or pasted text (one of them).');
  if (pasted !== null && (!pasted.trim() || pasted.length > PASTED_TEXT_MAX)) errors.push(`Pasted text: 1 to ${PASTED_TEXT_MAX.toLocaleString('en-CA')} characters.`);
  if (path && !isOwnPendingPath(path, c.who.userId)) errors.push('Upload the file first.');
  if (errors.length) { await drop(); return deny(400, 'invalid', errors.join(' '), { errors }); }
  if (requestId) { const { data: rq } = await c.admin.from('pricing_requests').select('id, status').eq('id', requestId).maybeSingle(); if (!rq) { await drop(); return deny(404, 'not_found', 'Request not found.'); } if ((rq as { status: string }).status !== 'open') { await drop(); return deny(409, 'closed', 'The request is closed.'); } }
  if (supplierId) { const { data: s } = await c.admin.from('suppliers').select('id').eq('id', supplierId).maybeSingle(); if (!s) { await drop(); return deny(400, 'invalid', 'Supplier not found.'); } }

  const id = crypto.randomUUID();
  let row: Record<string, unknown>;
  if (pasted !== null) {
    row = { id, source_type: 'email_text', pasted_text: pasted, file_sha256: sha256(pasted) };
  } else {
    const { data: blob } = await c.admin.storage.from(BUCKET).download(path!);
    if (!blob) return deny(400, 'invalid', 'The upload did not finish. Please try again.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    const name = typeof b.original_name === 'string' ? safeName(b.original_name) : 'document';
    const chk = checkPricingFile(bytes, name);
    if ('error' in chk) { await drop(); return deny(400, chk.code, `Refused: ${chk.error}.`); }
    const finalPath = `docs/${id}.${EXT[chk.type]}`;
    const up = await c.admin.storage.from(BUCKET).upload(finalPath, bytes, { contentType: chk.type, upsert: false });
    await drop();
    if (up.error) return deny(500, 'failed', 'The file could not be stored.');
    row = { id, source_type: chk.source, file_path: finalPath, file_name: name.slice(0, 200), mime_type: chk.type, file_size: bytes.length, file_sha256: sha256(bytes) };
  }
  const { data, error } = await c.admin.from('quote_documents').insert({
    ...row, request_id: requestId, kind, supplier_id: supplierId, competitor_name: competitor, no_customer_name_confirmed: b.no_customer_name_confirmed === true,
    uploaded_by: c.who.userId, uploaded_by_email: c.who.email,
  }).select(QUOTE_DOC_COLUMNS).single();
  if (error) { if (row.file_path) await c.admin.storage.from(BUCKET).remove([row.file_path as string]); return deny(400, 'invalid', 'The document was not saved.'); }
  const audited = await audit(c.admin, c.actor, { action: 'pricing_document.upload', table: 'quote_documents', id, route: 'POST /api/admin/pricing/documents',
    after: { kind, request_id: requestId, supplier_id: supplierId, competitor_name: competitor, source_type: row.source_type, file_sha256: row.file_sha256, file_size: row.file_size ?? null, no_customer_name_confirmed: b.no_customer_name_confirmed === true } });
  return NextResponse.json({ document: data, ...audited }, { status: 201 });
}
