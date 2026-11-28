import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { RFQ_BUCKET } from '@/lib/supplier-hub/constants';
import { isId } from '@/lib/supplier-hub/admin';
import { audit } from '@/lib/audit';

// One RFQ file (2026-11-27, admins). GET: a download (5-minute link, attachment). POST { action: 'release', checked: true }
// = "checked, no customer details" (suppliers see it from then on; artwork only after the award) | { action: 'withdraw' }
// (suppliers stop seeing it; never undone). DELETE: only before release (the database refuses afterwards).
type P = { params: Promise<{ id: string; fileId: string }> };
const load = async (c: { admin: import('@supabase/supabase-js').SupabaseClient }, id: string, fileId: string) =>
  (await c.admin.from('rfq_files').select('id, kind, display_name, file_path, released_at, withdrawn_at').eq('id', fileId).eq('rfq_id', id).maybeSingle()).data;
export async function GET(_req: NextRequest, { params }: P) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id, fileId } = await params; if (!isId(id) || !isId(fileId)) return bad('File not found.', 404);
  const f = await load(c, id, fileId); if (!f) return bad('File not found.', 404);
  const { data } = await c.admin.storage.from(RFQ_BUCKET).createSignedUrl(f.file_path, 300, { download: f.display_name });
  if (!data?.signedUrl) return bad('Could not open the file.', 500);
  return NextResponse.json({ url: data.signedUrl, name: f.display_name });
}
export async function POST(req: NextRequest, { params }: P) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id, fileId } = await params; if (!isId(id) || !isId(fileId)) return bad('File not found.', 404);
  const body = await readJson(req); if (!body) return bad('Bad request');
  const f = await load(c, id, fileId); if (!f) return bad('File not found.', 404);
  if (body.action === 'release') {
    if (body.checked !== true) return bad('Tick "checked, no customer details" to release the file.');
    if (f.released_at) return bad('Already released.', 409);
    const { error } = await c.admin.from('rfq_files').update({ released_at: new Date().toISOString(), released_by: c.who.userId, released_by_email: c.who.email }).eq('id', fileId).is('released_at', null);
    if (error) return bad(/artwork_before_award/.test(error.message) ? 'Branding artwork is shared only after the award.' : error.message, 409);
    const audited = await audit(c.admin, c.actor, { action: 'rfq_file.release', table: 'rfq_files', id: fileId, route: 'POST /api/admin/rfqs/[id]/files/[fileId]', after: { display_name: f.display_name, checked_no_customer_details: true } });
    return NextResponse.json({ ok: true, ...audited });
  }
  if (body.action === 'withdraw') {
    if (!f.released_at) return bad('Only a released file is withdrawn; delete an unreleased one instead.', 409);
    if (f.withdrawn_at) return bad('Already withdrawn.', 409);
    const { error } = await c.admin.from('rfq_files').update({ withdrawn_at: new Date().toISOString(), withdrawn_by: c.who.userId, withdrawn_by_email: c.who.email }).eq('id', fileId).is('withdrawn_at', null);
    if (error) return bad(error.message, 409);
    const audited = await audit(c.admin, c.actor, { action: 'rfq_file.withdraw', table: 'rfq_files', id: fileId, route: 'POST /api/admin/rfqs/[id]/files/[fileId]', after: { display_name: f.display_name, withdrawn: true } });
    return NextResponse.json({ ok: true, ...audited });
  }
  return bad("action must be 'release' or 'withdraw'.");
}
export async function DELETE(_req: NextRequest, { params }: P) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id, fileId } = await params; if (!isId(id) || !isId(fileId)) return bad('File not found.', 404);
  const f = await load(c, id, fileId); if (!f) return bad('File not found.', 404);
  if (f.released_at) return bad('A released file cannot be deleted. Withdraw it instead.', 409);
  const { error } = await c.admin.from('rfq_files').delete().eq('id', fileId);
  if (error) return bad(/rfq_file_released/.test(error.message) ? 'A released file cannot be deleted. Withdraw it instead.' : error.message, 409);
  await c.admin.storage.from(RFQ_BUCKET).remove([f.file_path]);
  const audited = await audit(c.admin, c.actor, { action: 'rfq_file.delete', table: 'rfq_files', id: fileId, route: 'DELETE /api/admin/rfqs/[id]/files/[fileId]', before: { display_name: f.display_name }, after: null });
  return NextResponse.json({ ok: true, ...audited });
}
