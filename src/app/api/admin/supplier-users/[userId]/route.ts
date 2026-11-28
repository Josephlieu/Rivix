import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { isId } from '@/lib/supplier-hub/admin';
import { audit } from '@/lib/audit';

// One supplier login (2026-11-27, two-step admins). PATCH { action: approve | suspend | reactivate }. DELETE: only a
// PENDING login (the login is removed too); approved ones are suspended instead (the database refuses otherwise).
type P = { params: Promise<{ userId: string }> };
export async function PATCH(req: NextRequest, { params }: P) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { userId } = await params; if (!isId(userId)) return bad('Login not found.', 404);
  const body = await readJson(req); if (!body) return bad('Bad request');
  const { data: su } = await c.admin.from('supplier_users').select('status, supplier_id').eq('user_id', userId).maybeSingle();
  if (!su) return bad('Login not found.', 404);
  const moves: Record<string, [string[], string, 'supplier_user.approve' | 'supplier_user.suspend' | 'supplier_user.reactivate']> = {
    approve: [['pending'], 'approved', 'supplier_user.approve'], suspend: [['approved', 'pending'], 'suspended', 'supplier_user.suspend'], reactivate: [['suspended'], 'approved', 'supplier_user.reactivate'],
  };
  const m = moves[String(body.action)];
  if (!m) return bad("action must be 'approve', 'suspend' or 'reactivate'.");
  if (!m[0].includes(su.status)) return bad(`A ${su.status} login cannot be changed that way.`, 409);
  const values = m[1] === 'approved' ? { status: 'approved', approved_by: c.who.userId, approved_by_email: c.who.email, approved_at: new Date().toISOString() } : { status: m[1] };
  const { error } = await c.admin.from('supplier_users').update(values).eq('user_id', userId).eq('status', su.status);
  if (error) return bad(error.message, 409);
  const audited = await audit(c.admin, c.actor, { action: m[2], table: 'supplier_users', id: userId, route: 'PATCH /api/admin/supplier-users/[userId]', before: { status: su.status }, after: { status: m[1], supplier_id: su.supplier_id } });
  return NextResponse.json({ ok: true, status: m[1], ...audited });
}
export async function DELETE(_req: NextRequest, { params }: P) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { userId } = await params; if (!isId(userId)) return bad('Login not found.', 404);
  const { data: su } = await c.admin.from('supplier_users').select('status, supplier_id').eq('user_id', userId).maybeSingle();
  if (!su) return bad('Login not found.', 404);
  if (su.status !== 'pending') return bad('Only a pending login can be deleted. Suspend this one instead.', 409);
  const { error } = await c.admin.from('supplier_users').delete().eq('user_id', userId).eq('status', 'pending');
  if (error) return bad(/supplier_user_not_pending/.test(error.message) ? 'Only a pending login can be deleted. Suspend this one instead.' : error.message, 409);
  await c.admin.auth.admin.deleteUser(userId);
  const audited = await audit(c.admin, c.actor, { action: 'supplier_user.delete', table: 'supplier_users', id: userId, route: 'DELETE /api/admin/supplier-users/[userId]', before: { status: 'pending', supplier_id: su.supplier_id }, after: null });
  return NextResponse.json({ ok: true, ...audited });
}
