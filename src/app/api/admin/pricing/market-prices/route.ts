import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { MARKET_COLUMNS, asMarket, currentAssumptions, deny, todayVancouver } from '@/lib/quote-intake/server';
import { checkMarketFields, isId } from '@/lib/quote-intake/validate';

// Market and competitor prices (SOP 4.4; 2026-12-01, admin only). GET [?item=<master item id>]: newest first, each marked
// stale when checked more than the assumptions' stale_after_days ago. POST: add one by hand (starts "extracted"; checked
// like any other line).
export async function GET(req: NextRequest) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const item = req.nextUrl.searchParams.get('item');
  let q = c.admin.from('market_prices').select(`${MARKET_COLUMNS}, item:master_items(code, description)`).order('created_at', { ascending: false }).limit(2000);
  if (item) { if (!isId(item)) return deny(400, 'invalid', 'item is not an id.'); q = q.eq('master_item_id', item); }
  const [{ data, error }, a] = await Promise.all([q, currentAssumptions(c.admin)]);
  if (error) return deny(500, 'failed', 'Could not load the prices.');
  const today = todayVancouver(), days = a?.stale_after_days ?? 90;
  const stale = (d: string | null) => !!d && (Date.parse(`${today}T00:00:00Z`) - Date.parse(`${d}T00:00:00Z`)) / 86_400_000 > days;
  return NextResponse.json({ prices: ((data ?? []) as Record<string, unknown>[]).map((r) => ({ ...asMarket(r), stale: stale(r.date_checked as string | null) })), stale_after_days: days });
}
export async function POST(req: Request) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  const { values, errors } = checkMarketFields(b);
  for (const [k, label] of [['source_name', 'Source'], ['description', 'Description']] as const) if (!values[k]) errors.push(`${label} is required.`);
  if (errors.length) return deny(400, 'invalid', errors.join(' '), { errors });
  const sources = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== undefined).map(([k]) => [k, { ref: `typed by ${c.who.email}`, verified: null }]));
  const { data, error } = await c.admin.from('market_prices').insert({ ...values, sources, status: 'extracted', updated_by_email: c.who.email }).select(MARKET_COLUMNS).single();
  if (error) return deny(400, 'invalid', 'The price was not saved (check the values).');
  const audited = await audit(c.admin, c.actor, { action: 'pricing_market_price.add', table: 'market_prices', id: (data as { id: string }).id, route: 'POST /api/admin/pricing/market-prices', after: values });
  return NextResponse.json({ price: asMarket(data as Record<string, unknown>), ...audited }, { status: 201 });
}
