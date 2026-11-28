import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad } from '@/lib/catalog-route';
import { isId } from '@/lib/supplier-hub/admin';
import { audit } from '@/lib/audit';

// Take a supplier off an RFQ (2026-11-27). Once they viewed it or bid on it, the invitation is REVOKED (kept, with who and
// when; they lose access and cannot bid); before that it is removed. The database refuses a delete with history.
export async function DELETE(_req: NextRequest, { params }: { params: Promise<{ id: string; supplierId: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id, supplierId } = await params; if (!isId(id) || !isId(supplierId)) return bad('Invitation not found.', 404);
  const { data: inv } = await c.admin.from('rfq_invitations').select('first_viewed_at, revoked_at').eq('rfq_id', id).eq('supplier_id', supplierId).maybeSingle();
  if (!inv) return bad('Invitation not found.', 404);
  if (inv.revoked_at) return bad('Already revoked.', 409);
  const { count } = await c.admin.from('bids').select('id', { count: 'exact', head: true }).eq('rfq_id', id).eq('supplier_id', supplierId);
  const history = Boolean(inv.first_viewed_at) || (count ?? 0) > 0;
  if (history) {
    const { error } = await c.admin.from('rfq_invitations').update({ revoked_at: new Date().toISOString(), revoked_by: c.who.userId, revoked_by_email: c.who.email }).eq('rfq_id', id).eq('supplier_id', supplierId);
    if (error) return bad(error.message, 409);
  } else {
    const { error } = await c.admin.from('rfq_invitations').delete().eq('rfq_id', id).eq('supplier_id', supplierId);
    if (error) return bad(/invitation_has_history/.test(error.message) ? 'The supplier has opened this RFQ meanwhile; try again to revoke it.' : error.message, 409);
  }
  const audited = await audit(c.admin, c.actor, { action: history ? 'rfq_invitation.revoke' : 'rfq_invitation.remove', table: 'rfq_invitations', id: `${id}:${supplierId}`, route: 'DELETE /api/admin/rfqs/[id]/invitations/[supplierId]', after: { revoked: history, removed: !history } });
  return NextResponse.json({ ok: true, revoked: history, ...audited });
}
