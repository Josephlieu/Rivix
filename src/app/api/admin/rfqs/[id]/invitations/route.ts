import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { isId } from '@/lib/supplier-hub/admin';
import { audit } from '@/lib/audit';

// Invite suppliers to an RFQ (2026-11-27): { supplier_ids }. Active suppliers only; a revoked invitation is never undone.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('RFQ not found.', 404);
  const body = await readJson(req); if (!body) return bad('Bad request');
  const ids = Array.isArray(body.supplier_ids) ? [...new Set((body.supplier_ids as unknown[]).filter(isId))] : [];
  if (!ids.length) return bad('Choose at least one supplier.');
  const { data: rfq } = await c.admin.from('rfqs').select('number, status').eq('id', id).maybeSingle();
  if (!rfq) return bad('RFQ not found.', 404);
  if (!['draft', 'open'].includes(rfq.status as string)) return bad(`Suppliers cannot be invited while the RFQ is ${rfq.status}.`, 409);
  const { data: sups } = await c.admin.from('suppliers').select('id, code, active').in('id', ids);
  if ((sups ?? []).length !== ids.length || (sups ?? []).some((s) => !s.active)) return bad('Every supplier must exist and be switched on.', 409);
  const { data: existing } = await c.admin.from('rfq_invitations').select('supplier_id, revoked_at').eq('rfq_id', id).in('supplier_id', ids);
  if ((existing ?? []).some((e) => e.revoked_at)) return bad('A revoked invitation cannot be renewed on the same RFQ.', 409);
  const fresh = ids.filter((s) => !(existing ?? []).some((e) => e.supplier_id === s));
  if (fresh.length) {
    const { error } = await c.admin.from('rfq_invitations').insert(fresh.map((s) => ({ rfq_id: id, supplier_id: s, invited_by: c.who.userId })));
    if (error) return bad(error.message, 500);
  }
  let audited: { auditWarning?: string } = {};
  for (const s of fresh) { const r = await audit(c.admin, c.actor, { action: 'rfq_invitation.add', table: 'rfq_invitations', id: `${id}:${s}`, route: 'POST /api/admin/rfqs/[id]/invitations', after: { rfq_number: rfq.number, supplier_code: (sups ?? []).find((x) => x.id === s)?.code } }); if (r.auditWarning) audited = r; }
  return NextResponse.json({ invited: fresh.length, ...audited });
}
