import { NextResponse } from 'next/server';
import { adminCtx } from '@/lib/catalog-route';

// Supplier logins (2026-11-27, two-step admins): status, supplier, email, approval and two-step state.
export async function GET() {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { data } = await c.admin.from('supplier_users').select('user_id, supplier_id, status, approved_by_email, approved_at, created_at, supplier:suppliers(code, name)').order('created_at', { ascending: false });
  const rows = (data ?? []) as unknown as Array<{ user_id: string }>;
  const users = await Promise.all(rows.map(async (r) => { const { data: u } = await c.admin.auth.admin.getUserById(r.user_id); return { ...r, email: u.user?.email ?? null, twoStep: (u.user?.factors ?? []).some((f) => f.status === 'verified') }; }));
  return NextResponse.json({ users });
}
