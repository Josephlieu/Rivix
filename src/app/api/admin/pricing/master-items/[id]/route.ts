import { NextResponse } from 'next/server';
import { adminCtx, beforeAfter, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { ITEM_COLUMNS, asItem, deny } from '@/lib/quote-intake/server';
import { checkMasterItem, isId } from '@/lib/quote-intake/validate';

// Edit a pricing master item (2026-12-01, admin only; audited with before and after).
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return deny(404, 'not_found', 'Item not found.');
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  const { data: before } = await c.admin.from('master_items').select(ITEM_COLUMNS).eq('id', id).maybeSingle();
  if (!before) return deny(404, 'not_found', 'Item not found.');
  const { values, errors } = checkMasterItem(b, 'update');
  const cur = asItem(before as Record<string, unknown>);
  const tgt = String(values.target_margin_pct ?? cur.target_margin_pct), min = String(values.min_margin_pct ?? cur.min_margin_pct);
  if (Number(min) > Number(tgt)) errors.push('The minimum margin cannot be above the target margin.');
  if (errors.length) return deny(400, 'invalid', errors.join(' '), { errors });
  const diff = beforeAfter(cur as unknown as Record<string, unknown>, values);
  if (!diff.changed) return NextResponse.json({ item: cur, unchanged: true });
  const { data, error } = await c.admin.from('master_items').update({ ...values, updated_by_email: c.who.email }).eq('id', id).select(ITEM_COLUMNS).single();
  if (error) return error.code === '23505' ? deny(409, 'duplicate', 'That code is already used.') : deny(400, 'invalid', 'The item was not saved (check the values).');
  const audited = await audit(c.admin, c.actor, { action: 'pricing_item.edit', table: 'master_items', id, route: 'PATCH /api/admin/pricing/master-items/[id]', before: diff.before, after: diff.after });
  return NextResponse.json({ item: asItem(data as Record<string, unknown>), ...audited });
}
