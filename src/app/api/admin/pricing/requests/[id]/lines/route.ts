import { NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { PRICING_LINE_COLUMNS, deny } from '@/lib/quote-intake/server';
import { checkRequestLine, isId } from '@/lib/quote-intake/validate';

// Add an item to a pricing request (2026-12-01, admin only): master item, client description, client pack and case,
// annual quantity, required specs, longest acceptable lead time.
export async function POST(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return deny(404, 'not_found', 'Request not found.');
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  const { data: rq } = await c.admin.from('pricing_requests').select('id, status').eq('id', id).maybeSingle();
  if (!rq) return deny(404, 'not_found', 'Request not found.');
  if ((rq as { status: string }).status !== 'open') return deny(409, 'closed', 'The request is closed.');
  const { values, errors } = checkRequestLine(b, 'create');
  if (errors.length) return deny(400, 'invalid', errors.join(' '), { errors });
  const { data: item } = await c.admin.from('master_items').select('id, active').eq('id', values.master_item_id as string).maybeSingle();
  if (!item || !(item as { active: boolean }).active) return deny(400, 'invalid', 'Master item not found or not active.');
  const { count } = await c.admin.from('pricing_request_lines').select('id', { count: 'exact', head: true }).eq('request_id', id);
  const { data, error } = await c.admin.from('pricing_request_lines').insert({ ...values, request_id: id, sort: count ?? 0 }).select(PRICING_LINE_COLUMNS).single();
  if (error) return deny(400, 'invalid', 'The item was not added (check the values).');
  const audited = await audit(c.admin, c.actor, { action: 'pricing_line.add', table: 'pricing_request_lines', id: (data as { id: string }).id, route: 'POST /api/admin/pricing/requests/[id]/lines', after: { request_id: id, ...values } });
  return NextResponse.json({ line: data, ...audited }, { status: 201 });
}
