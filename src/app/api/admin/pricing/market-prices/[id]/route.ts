import { NextResponse } from 'next/server';
import { adminCtx, beforeAfter, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { MARKET_COLUMNS, asMarket, deny } from '@/lib/quote-intake/server';
import { checkMarketFields, isId, reasonOf } from '@/lib/quote-intake/validate';

// One market or competitor price (2026-12-01, admin only, audited). PATCH { action: 'edit', fields..., reason } (a checked
// price goes back to "extracted") | { action: 'check' } (needs an item, a price, a pack or case quantity for its basis, a
// currency and the date checked) | { action: 'reject', reason }.
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return deny(404, 'not_found', 'Price not found.');
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  const { data: cur } = await c.admin.from('market_prices').select(MARKET_COLUMNS).eq('id', id).maybeSingle();
  if (!cur) return deny(404, 'not_found', 'Price not found.');
  const before = asMarket(cur as Record<string, unknown>) as unknown as Record<string, unknown>;
  const reason = reasonOf(b.reason);
  const route = 'PATCH /api/admin/pricing/market-prices/[id]';
  if (b.action === 'edit') {
    const { values, errors } = checkMarketFields(b);
    if (!reason) errors.push('Say what was corrected and why (3 characters or more).');
    if (errors.length) return deny(400, 'invalid', errors.join(' '), { errors });
    const diff = beforeAfter(before, values);
    if (!diff.changed) return NextResponse.json({ price: before, unchanged: true });
    const sources = { ...(before.sources as Record<string, unknown>) };
    for (const k of Object.keys(diff.after)) sources[k] = { ref: `corrected by ${c.who.email}`, verified: null };
    const update = { ...values, sources, status: before.status === 'rejected' ? 'rejected' : 'extracted', checked_by: null, checked_by_email: null, checked_at: null, updated_by_email: c.who.email };
    const { data, error } = await c.admin.from('market_prices').update(update).eq('id', id).select(MARKET_COLUMNS).single();
    if (error) return deny(400, 'invalid', 'The price was not saved (check the values).');
    const audited = await audit(c.admin, c.actor, { action: 'pricing_market_price.edit', table: 'market_prices', id, route, note: reason!, before: diff.before, after: diff.after });
    return NextResponse.json({ price: asMarket(data as Record<string, unknown>), ...audited });
  }
  let update: Record<string, unknown>, action: 'pricing_market_price.check' | 'pricing_market_price.reject';
  if (b.action === 'check') {
    if (before.status !== 'extracted') return deny(409, 'not_extracted', before.status === 'checked' ? 'Already checked.' : 'A rejected price cannot be checked.');
    const missing: string[] = [];
    if (!before.master_item_id) missing.push('the master item');
    if (!before.price) missing.push('the price');
    if (!(before.price_basis === 'case' ? before.case_qty : before.pack_qty)) missing.push(`the ${before.price_basis} quantity`);
    if (!before.currency) missing.push('the currency');
    if (!before.date_checked) missing.push('the date checked');
    if (missing.length) return deny(400, 'incomplete', `Set ${missing.join(', ')} first.`);
    update = { status: 'checked', checked_by: c.who.userId, checked_by_email: c.who.email, checked_at: new Date().toISOString() };
    action = 'pricing_market_price.check';
  } else if (b.action === 'reject') {
    if (!reason) return deny(400, 'reason_required', 'Say why the price is rejected (3 characters or more).');
    update = { status: 'rejected', checked_by: null, checked_by_email: null, checked_at: null };
    action = 'pricing_market_price.reject';
  } else return deny(400, 'invalid', 'Action: edit, check or reject.');
  const { data, error } = await c.admin.from('market_prices').update({ ...update, updated_by_email: c.who.email }).eq('id', id).select(MARKET_COLUMNS).single();
  if (error) return deny(400, 'invalid', 'The price was not saved.');
  const audited = await audit(c.admin, c.actor, { action, table: 'market_prices', id, route, note: reason ?? undefined, before: { status: before.status }, after: { status: update.status } });
  return NextResponse.json({ price: asMarket(data as Record<string, unknown>), ...audited });
}
