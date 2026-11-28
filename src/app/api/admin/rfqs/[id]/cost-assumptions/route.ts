import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { isId } from '@/lib/supplier-hub/admin';
import { audit } from '@/lib/audit';

// RIVIX's landed-cost assumptions for one RFQ (2026-11-27, admin only, never shown to suppliers): exchange rates with their
// source and date, freight mode, order costs (freight, insurance, brokerage, ...), freight per supplier, duty, importer of
// record and transit days. The pricing engine uses them in the evaluation; a supplier never enters any of this.
const COSTS = ['originTransport', 'exportHandling', 'freight', 'insurance', 'clearance', 'brokerage', 'destinationHandling', 'domesticDelivery'];
const amount = (v: unknown) => v && typeof v === 'object' && /^\d{1,10}(\.\d{1,2})?$/.test(String((v as { amount?: unknown }).amount)) && /^[A-Z]{3}$/.test(String((v as { currency?: unknown }).currency)) ? { amount: String((v as { amount: unknown }).amount), currency: String((v as { currency: unknown }).currency) } : null;
export async function PUT(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('RFQ not found.', 404);
  const b = await readJson(req); if (!b) return bad('Bad request');
  const a: Record<string, unknown> = {}, errors: string[] = [];
  if (Array.isArray(b.fx)) {
    const fx = (b.fx as Array<Record<string, unknown>>).map((f) => ({ from: String(f.from ?? '').toUpperCase(), to: 'CAD', rate: String(f.rate ?? ''), date: String(f.date ?? ''), source: String(f.source ?? '').trim() }));
    if (fx.some((f) => !/^[A-Z]{3}$/.test(f.from) || !/^\d{1,6}(\.\d{1,6})?$/.test(f.rate) || Number(f.rate) <= 0 || !/^\d{4}-\d{2}-\d{2}$/.test(f.date) || !f.source || f.source.length > 200)) errors.push('Each exchange rate needs a currency, a rate, its date and its source.');
    else a.fx = fx;
  }
  if (b.fxBuffer !== undefined && b.fxBuffer !== '') { if (!/^0(\.\d{1,4})?$/.test(String(b.fxBuffer))) errors.push('The FX buffer is a fraction such as 0.02.'); else a.fxBuffer = String(b.fxBuffer); }
  if (b.freightMode !== undefined) { if (!['ocean', 'air_cargo', 'express_courier'].includes(String(b.freightMode))) errors.push('Freight mode: ocean, air cargo or express courier.'); else a.freightMode = b.freightMode; }
  if (b.importerOfRecord !== undefined) { if (!['rivix', 'supplier'].includes(String(b.importerOfRecord))) errors.push('Importer of record: RIVIX or the supplier.'); else a.importerOfRecord = b.importerOfRecord; }
  if (b.costs && typeof b.costs === 'object') {
    const costs: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(b.costs as Record<string, unknown>)) { if (!COSTS.includes(k)) { errors.push(`Unknown cost "${k}".`); continue; } const m = amount(v); if (!m) errors.push(`${k}: an amount and a currency.`); else costs[k] = m; }
    a.costs = costs;
  }
  if (b.freightBySupplier && typeof b.freightBySupplier === 'object') {
    const per: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(b.freightBySupplier as Record<string, unknown>)) { const m = amount(v); if (!isId(k) || !m) errors.push('Freight per supplier: an amount and a currency for a supplier.'); else per[k] = m; }
    a.freightBySupplier = per;
  }
  if (b.duty && typeof b.duty === 'object') {
    const d = b.duty as Record<string, unknown>;
    if (!String(d.hsCode ?? '').trim() || !/^0(\.\d{1,4})?$|^1(\.0{1,4})?$/.test(String(d.rate ?? ''))) errors.push('Duty: an HS code and a rate such as 0.18.');
    else a.duty = { hsCode: String(d.hsCode).trim().slice(0, 20), tariffTreatment: String(d.tariffTreatment ?? 'MFN').slice(0, 20), rate: String(d.rate) };
  }
  if (b.transitDays !== undefined && b.transitDays !== '') { const n = Number(b.transitDays); if (!Number.isInteger(n) || n < 0 || n > 365) errors.push('Transit days: a whole number.'); else a.transitDays = n; }
  if (errors.length) return bad(errors.join(' '));
  const { data: r } = await c.admin.from('rfqs').select('number').eq('id', id).maybeSingle(); if (!r) return bad('RFQ not found.', 404);
  const { error } = await c.admin.from('rfq_admin').upsert({ rfq_id: id, cost_assumptions: a, updated_by: c.who.userId, updated_by_email: c.who.email }, { onConflict: 'rfq_id' });
  if (error) return bad(error.message, 500);
  const audited = await audit(c.admin, c.actor, { action: 'rfq.cost_assumptions', table: 'rfq_admin', id, route: 'PUT /api/admin/rfqs/[id]/cost-assumptions', after: a });
  return NextResponse.json({ assumptions: a, ...audited });
}
