import { NextResponse } from 'next/server';
import { adminCtx } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { RULE_COLUMNS } from '@/lib/deal-room/server';

// Approve a pending Deal Room rules version (2026-12-01, admin only): a DIFFERENT admin from the one who saved it (the
// database refuses self-approval and any other change). Audited.
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const { data: row } = await c.admin.from('deal_rule_versions').select('id, status, created_by, version').eq('id', id).maybeSingle();
  if (!row) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const r = row as { status: string; created_by: string; version: number };
  if (r.status !== 'pending') return NextResponse.json({ error: 'Already approved.' }, { status: 409 });
  if (r.created_by === c.who.userId) return NextResponse.json({ error: 'Another admin must approve it.', code: 'second_admin' }, { status: 403 });
  const { data, error } = await c.admin.from('deal_rule_versions').update({ status: 'approved', approved_by: c.who.userId, approved_by_email: c.who.email, approved_at: new Date().toISOString() }).eq('id', id).select(RULE_COLUMNS).single();
  if (error) return NextResponse.json({ error: 'Not approved.' }, { status: 409 });
  const audited = await audit(c.admin, c.actor, { action: 'deal_rules.approve', table: 'deal_rule_versions', id, route: 'POST /api/admin/deal-room/rules/[id]/approve', after: { version: r.version } });
  return NextResponse.json({ rules: data, ...audited });
}
