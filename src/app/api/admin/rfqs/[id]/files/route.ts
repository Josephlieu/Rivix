import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { RFQ_BUCKET, RFQ_FILE_KINDS } from '@/lib/supplier-hub/constants';
import { checkRfqFile, neutralName } from '@/lib/supplier-hub/files';
import { reencodeImage } from '@/lib/image-reencode';
import { isOwnPendingPath } from '@/lib/certificate-files';
import { ADMIN_FILE_COLUMNS, customerWords, isId, rfqWarnings } from '@/lib/supplier-hub/admin';
import { customerMentions } from '@/lib/supplier-hub/names';
import { audit } from '@/lib/audit';

// RFQ file, step 2 (2026-11-27): { path, kind, original_name? }. Only this admin's own pending file. The type comes from
// the CONTENT; images are re-encoded (no metadata); the file gets a neutral name ("RFQ-2026-0001-drawing-1.pdf") and its
// original name is never stored (it is only checked once for the customer's name). Suppliers see it only after an admin
// ticks "checked, no customer details" (release); branding artwork not before the award.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('RFQ not found.', 404);
  const body = await readJson(req); if (!body) return bad('Bad request');
  const path = String(body.path ?? '');
  if (!isOwnPendingPath(path, c.who.userId)) return bad('Upload the file first.');
  const drop = () => c.admin.storage.from(RFQ_BUCKET).remove([path]);
  const kind = String(body.kind ?? '');
  if (!(RFQ_FILE_KINDS as readonly string[]).includes(kind)) { await drop(); return bad('Choose what kind of file this is.'); }
  const { data: rfq } = await c.admin.from('rfqs').select('id, number, status').eq('id', id).maybeSingle();
  if (!rfq) { await drop(); return bad('RFQ not found.', 404); }
  if (rfq.status === 'cancelled') { await drop(); return bad('This RFQ is cancelled.', 409); }
  const { data: blob } = await c.admin.storage.from(RFQ_BUCKET).download(path);
  if (!blob) return bad('The upload did not finish. Please try again.');
  let bytes: Uint8Array = new Uint8Array(await blob.arrayBuffer());
  const chk = checkRfqFile(bytes);
  if ('error' in chk) { await drop(); return bad(`Refused: ${chk.error}.`); }
  if (chk.type === 'image/jpeg' || chk.type === 'image/png' || chk.type === 'image/webp') {
    const clean = await reencodeImage(bytes, chk.type);
    if ('error' in clean) { await drop(); return bad(`Refused: ${clean.error}.`); }
    bytes = clean.bytes;
  }
  await drop();
  const words = await customerWords(c.admin, id);
  const originalWarnings = customerMentions({ 'original file name': typeof body.original_name === 'string' ? body.original_name : '' }, words);
  // A PDF is served as uploaded (only images are re-encoded), so its readable text and metadata (author, title, XMP) are
  // checked for the customer's name or code and the uploader's own email address.
  if (chk.type === 'application/pdf') {
    const text = Buffer.from(bytes).toString('latin1');
    originalWarnings.push(...customerMentions({ 'file contents': text }, words));
    if (c.who.email && text.toLowerCase().includes(c.who.email.toLowerCase())) originalWarnings.push({ field: 'file contents', found: 'your email address' });
  }
  const { count } = await c.admin.from('rfq_files').select('id', { count: 'exact', head: true }).eq('rfq_id', id).eq('kind', kind);
  const name = neutralName(rfq.number, kind, (count ?? 0) + 1, chk.type);
  const finalPath = `${id}/${crypto.randomUUID()}.${name.split('.').pop()}`;
  const up = await c.admin.storage.from(RFQ_BUCKET).upload(finalPath, bytes, { contentType: chk.type, upsert: false });
  if (up.error) return bad('The file could not be stored.', 500);
  const { data, error } = await c.admin.from('rfq_files').insert({ rfq_id: id, kind, display_name: name, file_path: finalPath, mime_type: chk.type, file_size: bytes.length, file_sha256: crypto.createHash('sha256').update(bytes).digest('hex'), uploaded_by: c.who.userId }).select(ADMIN_FILE_COLUMNS).single();
  if (error) { await c.admin.storage.from(RFQ_BUCKET).remove([finalPath]); return bad(error.message, 500); }
  const audited = await audit(c.admin, c.actor, { action: 'rfq_file.upload', table: 'rfq_files', id: data.id, route: 'POST /api/admin/rfqs/[id]/files', after: { rfq_number: rfq.number, kind, display_name: name, file_sha256: data.file_sha256 } });
  return NextResponse.json({ file: data, warnings: [...originalWarnings, ...(await rfqWarnings(c.admin, id))], ...audited }, { status: 201 });
}
