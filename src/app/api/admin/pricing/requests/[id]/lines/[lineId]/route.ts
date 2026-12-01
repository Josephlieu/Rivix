import { NextResponse } from 'next/server';
import { adminCtx, beforeAfter, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { PRICING_LINE_COLUMNS, deny } from '@/lib/quote-intake/server';
import { checkRequestLine, isId } from '@/lib/quote-intake/validate';

// Edit or remove an item of a pricing request (2026-12-01, admin only). A change alters the calculation's inputs, so any
// earlier hold clearance or decision on the line stops counting (the review page asks again). An item that has review
// events is never removed (its history stays).
async function load(c: Exclude<Awaited<ReturnType<typeof adminCtx>>, NextResponse>, id: string, lineId: string) {
  if (!isId(id) || !isId(lineId)) return null;
  const { data } = await c.admin.from('pricing_request_lines').select(PRICING_LINE_COLUMNS).eq('id', lineId).eq('request_id', id).maybeSingle();
  return data as Record<string, unknown> | null;
}
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string; lineId: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id, lineId } = await params;
  const before = await load(c, id, lineId); if (!before) return deny(404, 'not_found', 'Item not found.');
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  const { values, errors } = checkRequestLine(b, 'update');
  const pack = (values.client_pack_qty ?? before.client_pack_qty) as number | null, kase = (values.client_case_qty ?? before.client_case_qty) as number | null;
  if (pack && kase && kase % pack !== 0) errors.push('The client case must be a whole number of client packs.');
  if (errors.length) return deny(400, 'invalid', errors.join(' '), { errors });
  const diff = beforeAfter(before, values);
  if (!diff.changed) return NextResponse.json({ line: before, unchanged: true });
  const { data, error } = await c.admin.from('pricing_request_lines').update(values).eq('id', lineId).select(PRICING_LINE_COLUMNS).single();
  if (error) return deny(400, 'invalid', 'The item was not saved (check the values).');
  const audited = await audit(c.admin, c.actor, { action: 'pricing_line.edit', table: 'pricing_request_lines', id: lineId, route: 'PATCH /api/admin/pricing/requests/[id]/lines/[lineId]', before: diff.before, after: diff.after });
  return NextResponse.json({ line: data, ...audited });
}
export async function DELETE(_req: Request, { params }: { params: Promise<{ id: string; lineId: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id, lineId } = await params;
  const before = await load(c, id, lineId); if (!before) return deny(404, 'not_found', 'Item not found.');
  const { count } = await c.admin.from('price_reviews').select('id', { count: 'exact', head: true }).eq('request_line_id', lineId);
  if (count) return deny(409, 'has_history', 'This item has review history and is kept. Reject it instead.');
  const { error } = await c.admin.from('pricing_request_lines').delete().eq('id', lineId);
  if (error) return deny(409, 'in_use', 'The item could not be removed.');
  const audited = await audit(c.admin, c.actor, { action: 'pricing_line.remove', table: 'pricing_request_lines', id: lineId, route: 'DELETE /api/admin/pricing/requests/[id]/lines/[lineId]', before });
  return NextResponse.json({ ok: true, ...audited });
}
