import { NextResponse } from 'next/server';
import { adminCtx } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { PRICE_COLUMNS } from '@/lib/deal-room/server';

// Approve a pending Deal Room price list version (2026-12-01, admin only): a DIFFERENT admin from the one who saved it
// (the database refuses self-approval and any other change). Audited.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const { data: row } = await c.admin.from('deal_price_lists').select('id, status, created_by, family_id, version, currency').eq('id', id).maybeSingle();
  if (!row) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const r = row as { status: string; created_by: string; family_id: string; version: number; currency: string };
  if (r.status !== 'pending') return NextResponse.json({ error: 'Already approved.' }, { status: 409 });
  if (r.created_by === c.who.userId) return NextResponse.json({ error: 'Another admin must approve it.', code: 'second_admin' }, { status: 403 });
  const { data, error } = await c.admin.from('deal_price_lists').update({ status: 'approved', approved_by: c.who.userId, approved_by_email: c.who.email, approved_at: new Date().toISOString() }).eq('id', id).select(PRICE_COLUMNS).single();
  if (error) return NextResponse.json({ error: 'Not approved.' }, { status: 409 });
  const audited = await audit(c.admin, c.actor, { action: 'deal_price.approve', table: 'deal_price_lists', id, route: 'POST /api/admin/deal-room/price-lists/[id]/approve', after: { family_id: r.family_id, currency: r.currency, version: r.version } });
  return NextResponse.json({ price_list: data, ...audited });
}
