import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { ADMIN_RFQ_COLUMNS, checkRfq, isId } from '@/lib/supplier-hub/admin';
import { audit } from '@/lib/audit';

// RFQs (2026-11-27, two-step admins). GET: every RFQ with its invitation and bid counts (admin only; suppliers never see
// counts). POST: a new draft (neutral number); the customer link and internal notes go to rfq_admin, never to suppliers.
export async function GET() {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const [{ data: rfqs }, { data: inv }, { data: bids }] = await Promise.all([
    c.admin.from('rfqs').select(ADMIN_RFQ_COLUMNS).order('created_at', { ascending: false }).limit(200),
    c.admin.from('rfq_invitations').select('rfq_id, revoked_at'), c.admin.from('bids').select('rfq_id, current_revision'),
  ]);
  const n = (rows: Array<{ rfq_id: string }> | null, id: string, f: (r: never) => boolean = () => true) => (rows ?? []).filter((r) => r.rfq_id === id && f(r as never)).length;
  return NextResponse.json({ rfqs: (rfqs ?? []).map((r) => ({ ...r, invited: n(inv, r.id as string, (x: { revoked_at: string | null }) => !x.revoked_at), bids: n(bids, r.id as string, (x: { current_revision: number }) => x.current_revision > 0) })) });
}
export async function POST(req: NextRequest) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const body = await readJson(req); if (!body) return bad('Bad request');
  const f = checkRfq(body, 'create'); if (f.errors.length) return bad(f.errors.join(' '));
  if (Date.parse(String(f.values.closes_at)) <= Date.now()) return bad('The closing time must be in the future.');
  const customerId = isId(body.customer_id) ? body.customer_id : null;
  const notes = typeof body.internal_notes === 'string' ? body.internal_notes.trim().slice(0, 4000) || null : null;
  const { data, error } = await c.admin.from('rfqs').insert({ ...f.values, created_by: c.who.userId }).select(ADMIN_RFQ_COLUMNS).single();
  if (error) return bad(error.message);
  await c.admin.from('rfq_admin').insert({ rfq_id: data.id, customer_id: customerId, internal_notes: notes, updated_by: c.who.userId, updated_by_email: c.who.email });
  const stds = Array.isArray(body.standard_ids) ? (body.standard_ids as unknown[]).filter(isId) : [];
  if (stds.length) await c.admin.from('rfq_standards').insert(stds.map((s) => ({ rfq_id: data.id, standard_id: s, required: true })));
  const audited = await audit(c.admin, c.actor, { action: 'rfq.create', table: 'rfqs', id: data.id, route: 'POST /api/admin/rfqs', after: { rfq_number: data.number, title: data.title, quantity: data.quantity, unit: data.unit, closes_at: data.closes_at, customer_linked: Boolean(customerId), standards: stds.length } });
  return NextResponse.json({ rfq: data, ...audited }, { status: 201 });
}
