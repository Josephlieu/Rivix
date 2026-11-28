import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { ADMIN_RFQ_COLUMNS, isId, rfqWarnings } from '@/lib/supplier-hub/admin';
import { specLines } from '@/lib/catalog-families';
import { audit } from '@/lib/audit';

// A draft RFQ from a customer's quote request (2026-11-27): copies one item's product, spec text and sizes; the customer,
// the request and the item's branding text are kept in rfq_admin only (never shown to suppliers). The customer's name is NOT copied, and the RFQ
// cannot open until an admin ticks "checked text, no customer details" (the automatic warning helps).
export async function POST(req: NextRequest, { params }: { params: Promise<{ requestId: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { requestId } = await params; if (!isId(requestId)) return bad('Request not found.', 404);
  const body = (await readJson(req)) ?? {};
  const { data: r } = await c.admin.from('order_requests').select('id, customer_id, kind, items').eq('id', requestId).maybeSingle();
  if (!r) return bad('Request not found.', 404);
  const items = (r.items ?? []) as Array<{ product_name: string; sizes: Array<{ size: string; qty: number }>; spec?: Record<string, unknown>; branding?: string | null }>;
  const n = Number(body.item ?? 0);
  const it = items[Number.isInteger(n) ? n : 0];
  if (!it) return bad('That item is not in the request.');
  const quantity = it.sizes.reduce((s, x) => s + x.qty, 0);
  // The branding text often names the customer or their logo: it stays in the admin-only notes, never in the RFQ text.
  const spec = specLines({ ...(it.spec ?? {}), branding: null } as never).join('\n').slice(0, 10000);
  const closes = new Date(Date.now() + 14 * 86_400_000).toISOString();
  const { data, error } = await c.admin.from('rfqs').insert({ title: String(it.product_name).slice(0, 200), spec, quantity: Math.max(1, quantity), unit: 'piece', size_mix: it.sizes.slice(0, 40), closes_at: closes, created_by: c.who.userId }).select(ADMIN_RFQ_COLUMNS).single();
  if (error) return bad(error.message);
  await c.admin.from('rfq_admin').insert({ rfq_id: data.id, customer_id: r.customer_id, source_request_id: r.id, internal_notes: it.branding ? `Branding (not shared with suppliers before the award): ${it.branding}`.slice(0, 4000) : null, updated_by: c.who.userId, updated_by_email: c.who.email });
  const audited = await audit(c.admin, c.actor, { action: 'rfq.create', table: 'rfqs', id: data.id, route: 'POST /api/admin/rfqs/from-request/[requestId]', after: { rfq_number: data.number, from_request: r.id, item: n } });
  return NextResponse.json({ rfq: data, warnings: await rfqWarnings(c.admin, data.id), ...audited }, { status: 201 });
}
