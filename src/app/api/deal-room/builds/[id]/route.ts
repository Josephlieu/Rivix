import { NextResponse } from 'next/server';
import { catalogViewer } from '@/lib/catalog-public';
import { BUILD_COLUMNS, buildView } from '@/lib/deal-room/server';

// A sent Deal Room build (2026-12-01): for the rep it was sent to (or the customer's current rep, as the request board), any two-step admin, or the customer who sent it.
// The build as sent: lines, program, the indicative estimate as the customer saw it (never the minimum price, a
// supplier or a cost), and the contact details typed (plain text). Anyone else gets "not found".
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const v = await catalogViewer(); if ('denied' in v) return v.denied;
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const { data } = await v.admin.from('deal_builds').select(`${BUILD_COLUMNS}, customer:customers(company_name, customer_code, rep_id)`).eq('id', id).eq('status', 'sent').maybeSingle();
  const b = data as (Record<string, unknown> & { customer: { company_name: string; customer_code: string; rep_id: string | null } | null }) | null;
  const allowed = !!b && (v.kind === 'admin' || (v.kind === 'rep' && (b.rep_id === v.rep.id || b.customer?.rep_id === v.rep.id)) || (v.kind === 'customer' && b.customer_id === v.customer.id));
  if (!b || !allowed) return NextResponse.json({ error: 'Not found' }, { status: 404 });
  const ids = ((b.lines as Array<{ family_id: string }>) ?? []).map((l) => l.family_id);
  const { data: fams } = ids.length ? await v.admin.from('product_families').select('id, code, name').in('id', ids) : { data: [] };
  return NextResponse.json({ build: { ...buildView(b), customer: b.customer ? { company_name: b.customer.company_name, customer_code: b.customer.customer_code } : null }, families: (fams ?? []).map((f) => ({ id: (f as { id: string }).id, code: (f as { code: string }).code, name: (f as { name: string }).name })) });
}
