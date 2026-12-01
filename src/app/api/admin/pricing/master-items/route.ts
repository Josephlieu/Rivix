import { NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { ITEM_COLUMNS, asItem, deny } from '@/lib/quote-intake/server';
import { checkMasterItem } from '@/lib/quote-intake/validate';

// Pricing master items (SOP 4.1; 2026-12-01, admin only). GET: all, by code. POST: create (audited).
export async function GET() {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { data, error } = await c.admin.from('master_items').select(ITEM_COLUMNS).order('code').limit(5000);
  if (error) return deny(500, 'failed', 'Could not load the master items.');
  return NextResponse.json({ items: ((data ?? []) as Record<string, unknown>[]).map(asItem) });
}
export async function POST(req: Request) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  const { values, errors } = checkMasterItem(b, 'create');
  if (errors.length) return deny(400, 'invalid', errors.join(' '), { errors });
  const { data, error } = await c.admin.from('master_items').insert({ ...values, updated_by_email: c.who.email }).select(ITEM_COLUMNS).single();
  if (error) return error.code === '23505' ? deny(409, 'duplicate', 'That code is already used.') : deny(400, 'invalid', 'The item was not saved (check the values).');
  const audited = await audit(c.admin, c.actor, { action: 'pricing_item.create', table: 'master_items', id: (data as { id: string }).id, route: 'POST /api/admin/pricing/master-items', after: values });
  return NextResponse.json({ item: asItem(data as Record<string, unknown>), ...audited }, { status: 201 });
}
