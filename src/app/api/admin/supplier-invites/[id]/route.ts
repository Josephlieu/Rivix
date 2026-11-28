import { NextResponse } from 'next/server';
import { adminCtx, bad } from '@/lib/catalog-route';
import { isId } from '@/lib/supplier-hub/admin';
import { audit } from '@/lib/audit';

// Revoke an unused supplier invite (2026-11-27). Invites are never deleted (history).
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('Invite not found.', 404);
  const { data } = await c.admin.from('supplier_invites').update({ revoked_at: new Date().toISOString(), revoked_by: c.who.userId }).eq('id', id).is('used_at', null).is('revoked_at', null).select('id, email');
  if (!data?.length) return bad('This invite was already used or revoked (or does not exist).', 409);
  const audited = await audit(c.admin, c.actor, { action: 'supplier_invite.revoke', table: 'supplier_invites', id, route: 'DELETE /api/admin/supplier-invites/[id]', after: { revoked: true } });
  return NextResponse.json({ ok: true, ...audited });
}
