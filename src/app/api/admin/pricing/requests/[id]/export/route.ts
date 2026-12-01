import { NextRequest, NextResponse } from 'next/server';
import writeXlsxFile from 'write-excel-file/node';
import { adminCtx } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { deny } from '@/lib/quote-intake/server';
import { isId } from '@/lib/quote-intake/validate';

// The approved lines of a request as Excel (SOP step 7, for now; 2026-12-01, admin only, audited).
//   ?copy=client    item, client pack, price per pack (CAD), packs and pieces per case, price per case, lead time, valid
//                   until. NO supplier: this is the copy that may leave the company.
//   ?copy=internal  the same plus the supplier (code and name) and the quote line: internal only.
// The rows come from approved_price_lines, the same hand-off a quote builder will read later.
export const runtime = 'nodejs';
type Row = { request_line_id: string; item_description: string; client_pack_qty: number; packs_per_case: number; case_qty: number; price_per_pack: string; price_per_case: string; currency: string; lead_time_days: number | null; valid_until: string | null; approved_at: string; supplier_quote_line_id: string; supplier: { code: string; name: string } | null; line: { sort: number } | null };
export async function GET(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return deny(404, 'not_found', 'Request not found.');
  const copy = req.nextUrl.searchParams.get('copy');
  if (copy !== 'client' && copy !== 'internal') return deny(400, 'invalid', 'copy: client or internal.');
  const { data: rq } = await c.admin.from('pricing_requests').select('id, number, title').eq('id', id).maybeSingle();
  if (!rq) return deny(404, 'not_found', 'Request not found.');
  const { data: lines } = await c.admin.from('pricing_request_lines').select('id').eq('request_id', id);
  const ids = ((lines ?? []) as Array<{ id: string }>).map((l) => l.id);
  const { data } = ids.length ? await c.admin.from('approved_price_lines')
    .select('request_line_id, item_description, client_pack_qty, packs_per_case, case_qty, price_per_pack::text, price_per_case::text, currency, lead_time_days, valid_until, approved_at, supplier_quote_line_id, supplier:suppliers(code, name), line:pricing_request_lines(sort)')
    .in('request_line_id', ids) : { data: [] };
  const rows = ((data ?? []) as unknown as Row[]).sort((a, b) => (a.line?.sort ?? 0) - (b.line?.sort ?? 0));
  if (!rows.length) return deny(409, 'nothing_approved', 'No approved lines to export yet.');
  const money = (s: string) => Number(s); // cents-exact text from the database; Excel shows it with 2 decimals
  const head = ['Item', 'Client pack (pieces)', 'Price per pack (CAD)', 'Packs per case', 'Pieces per case', 'Price per case (CAD)', 'Lead time (days)', 'Valid until'];
  const header = [...head, ...(copy === 'internal' ? ['Supplier (internal only)', 'Quote line (internal)'] : [])].map((value) => ({ value, fontWeight: 'bold' as const }));
  const body = rows.map((r) => [
    { value: r.item_description }, { value: r.client_pack_qty, type: Number }, { value: money(r.price_per_pack), type: Number, format: '#,##0.00' },
    { value: r.packs_per_case, type: Number }, { value: r.case_qty, type: Number }, { value: money(r.price_per_case), type: Number, format: '#,##0.00' },
    r.lead_time_days === null ? { value: 'to confirm' } : { value: r.lead_time_days, type: Number }, { value: r.valid_until ?? 'to confirm' },
    ...(copy === 'internal' ? [{ value: r.supplier ? `${r.supplier.code} · ${r.supplier.name}` : '' }, { value: r.supplier_quote_line_id }] : []),
  ]);
  const validUntil = rows.map((r) => r.valid_until).filter((v): v is string => !!v).sort()[0] ?? null;
  const sheet = [header, ...body, [], [{ value: `Prices in CAD before tax. Quote valid until ${validUntil ?? 'to confirm'} (the shortest supplier validity).` }]];
  const buffer = await writeXlsxFile(sheet as never, { sheet: copy === 'internal' ? 'Approved (internal)' : 'Quote' } as never).toBuffer();
  const audited = await audit(c.admin, c.actor, { action: 'pricing.export', table: 'pricing_requests', id, route: 'GET /api/admin/pricing/requests/[id]/export', note: `${copy} copy`,
    after: { copy, rows: rows.length, valid_until: validUntil } });
  const warning = { ...audited }; // a file cannot carry JSON: a failed audit write is passed on as a header
  const rqn = (rq as { number: string }).number;
  return new NextResponse(new Uint8Array(buffer), { headers: {
    'Content-Type': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'Content-Disposition': `attachment; filename="${rqn}-${copy === 'internal' ? 'INTERNAL-approved-prices' : 'quote-lines'}.xlsx"`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...(warning.auditWarning ? { 'X-Audit-Warning': 'not-recorded' } : {}),
  } });
}
