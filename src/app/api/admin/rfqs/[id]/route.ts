import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, beforeAfter, readJson } from '@/lib/catalog-route';
import { ADMIN_FILE_COLUMNS, ADMIN_RFQ_COLUMNS, checkRfq, isId, rfqWarnings } from '@/lib/supplier-hub/admin';
import { audit } from '@/lib/audit';

// One RFQ for admins (2026-11-27): the RFQ, its admin-only data (customer link, internal notes, cost assumptions), the
// required standards, files, invitations and bids, and the automatic warnings (the linked customer's name or code in the
// text or a file name). PATCH: the text only while draft (a change clears the text check); standards while draft; the
// customer link and internal notes at any time.
type P = { params: Promise<{ id: string }> };
export async function GET(_req: NextRequest, { params }: P) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('RFQ not found.', 404);
  const { data: rfq } = await c.admin.from('rfqs').select(ADMIN_RFQ_COLUMNS).eq('id', id).maybeSingle();
  if (!rfq) return bad('RFQ not found.', 404);
  const [adm, std, files, inv, bids, award] = await Promise.all([
    c.admin.from('rfq_admin').select('customer_id, source_request_id, internal_notes, cost_assumptions, updated_by_email, updated_at, customer:customers(company_name, customer_code)').eq('rfq_id', id).maybeSingle(),
    c.admin.from('rfq_standards').select('standard_id, required, standard:standards(designation, checked)').eq('rfq_id', id),
    c.admin.from('rfq_files').select(ADMIN_FILE_COLUMNS).eq('rfq_id', id).order('created_at'),
    c.admin.from('rfq_invitations').select('supplier_id, invited_at, first_viewed_at, revoked_at, revoked_by_email, supplier:suppliers(code, name)').eq('rfq_id', id),
    c.admin.from('bids').select('id, supplier_id, current_revision, first_submitted_at, last_submitted_at, supplier:suppliers(code, name)').eq('rfq_id', id),
    c.admin.from('awards').select('id, bid_id, revision, reason, amount_cad, awarded_by_email, awarded_at, approval_status, second_approver_email, second_approved_at').eq('rfq_id', id).maybeSingle(),
  ]);
  return NextResponse.json({ rfq, admin: adm.data, standards: std.data ?? [], files: files.data ?? [], invitations: inv.data ?? [], bids: bids.data ?? [], award: award.data ?? null, warnings: await rfqWarnings(c.admin, id) });
}
export async function PATCH(req: NextRequest, { params }: P) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('RFQ not found.', 404);
  const body = await readJson(req); if (!body) return bad('Bad request');
  const { data: before } = await c.admin.from('rfqs').select(ADMIN_RFQ_COLUMNS).eq('id', id).maybeSingle();
  if (!before) return bad('RFQ not found.', 404);
  const f = checkRfq(body, 'update'); if (f.errors.length) return bad(f.errors.join(' '));
  const textKeys = Object.keys(f.values).filter((k) => k !== 'closes_at');
  if ('closes_at' in f.values) return bad('Change the closing time with "Extend" (it is audited with a reason).');
  if (textKeys.length && before.status !== 'draft') return bad('The RFQ text is locked once it is open.', 409);
  let audited: { auditWarning?: string } = {};
  const d = beforeAfter(before, f.values);
  if (d.changed) {
    const { error } = await c.admin.from('rfqs').update(d.after).eq('id', id);
    if (error) return bad(/rfq_text_locked/.test(error.message) ? 'The RFQ text is locked once it is open.' : error.message, 409);
    const r = await audit(c.admin, c.actor, { action: 'rfq.edit', table: 'rfqs', id, route: 'PATCH /api/admin/rfqs/[id]', before: d.before, after: d.after }); if (r.auditWarning) audited = r;
  }
  if ('standard_ids' in body) {
    if (before.status !== 'draft') return bad('Standards can only change while the RFQ is a draft.', 409);
    const ids = Array.isArray(body.standard_ids) ? (body.standard_ids as unknown[]).filter(isId) : [];
    await c.admin.from('rfq_standards').delete().eq('rfq_id', id);
    if (ids.length) await c.admin.from('rfq_standards').insert(ids.map((s) => ({ rfq_id: id, standard_id: s, required: true })));
    const r = await audit(c.admin, c.actor, { action: 'rfq.edit', table: 'rfq_standards', id, route: 'PATCH /api/admin/rfqs/[id]', after: { standards: ids.length } }); if (r.auditWarning) audited = r;
  }
  if ('customer_id' in body || 'internal_notes' in body) {
    const v: Record<string, unknown> = { updated_by: c.who.userId, updated_by_email: c.who.email };
    if ('customer_id' in body) v.customer_id = isId(body.customer_id) ? body.customer_id : null;
    if ('internal_notes' in body) v.internal_notes = typeof body.internal_notes === 'string' ? body.internal_notes.trim().slice(0, 4000) || null : null;
    await c.admin.from('rfq_admin').upsert({ rfq_id: id, ...v }, { onConflict: 'rfq_id' });
    const r = await audit(c.admin, c.actor, { action: 'rfq.edit', table: 'rfq_admin', id, route: 'PATCH /api/admin/rfqs/[id]', after: { customer_linked: 'customer_id' in v ? Boolean(v.customer_id) : undefined, internal_notes_changed: 'internal_notes' in v } }); if (r.auditWarning) audited = r;
  }
  const { data } = await c.admin.from('rfqs').select(ADMIN_RFQ_COLUMNS).eq('id', id).single();
  return NextResponse.json({ rfq: data, warnings: await rfqWarnings(c.admin, id), ...audited });
}
