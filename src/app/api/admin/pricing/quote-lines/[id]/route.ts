import { NextResponse } from 'next/server';
import { adminCtx, beforeAfter, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { QUOTE_COLUMNS, asQuote, deny } from '@/lib/quote-intake/server';
import { checkQuoteFields, isId, reasonOf } from '@/lib/quote-intake/validate';

// One supplier quote line (2026-12-01, admin only, audited). PATCH { action, ... }:
//   edit          { fields..., reason }  correct values (a checked line goes back to "extracted" and needs a new check);
//                 the corrected fields are marked "corrected by <admin>"
//   check         { reason? }            the line is used for pricing from now on. Needs a master item and a spec match; a
//                 line with a value not found in its source needs a reason
//   reject        { reason }             never used for pricing
//   confirm_basis { basis, reason }      PRICE_CONFLICT: which price is right ("inner_pack" or "case"), as confirmed by the supplier
const S = (v: unknown) => v as Record<string, { ref: string | null; verified: boolean | null }>;
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return deny(404, 'not_found', 'Line not found.');
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  const { data: cur } = await c.admin.from('supplier_quote_lines').select(QUOTE_COLUMNS).eq('id', id).maybeSingle();
  if (!cur) return deny(404, 'not_found', 'Line not found.');
  const before = asQuote(cur as Record<string, unknown>) as unknown as Record<string, unknown>;
  const reason = reasonOf(b.reason);
  const route = 'PATCH /api/admin/pricing/quote-lines/[id]';
  let update: Record<string, unknown>, action: 'pricing_quote_line.edit' | 'pricing_quote_line.check' | 'pricing_quote_line.reject';
  if (b.action === 'edit') {
    const { values, errors } = checkQuoteFields(b);
    if (!reason) errors.push('Say what was corrected and why (3 characters or more).');
    const moqQ = values.moq_qty !== undefined ? values.moq_qty : before.moq_qty, moqU = values.moq_unit !== undefined ? values.moq_unit : before.moq_unit;
    if ((moqQ === null) !== (moqU === null)) errors.push('MOQ and its unit go together.');
    if (errors.length) return deny(400, 'invalid', errors.join(' '), { errors });
    const diff = beforeAfter(before, values);
    if (!diff.changed) return NextResponse.json({ line: before, unchanged: true });
    const sources = { ...S(before.sources) };
    for (const k of Object.keys(diff.after)) sources[k] = { ref: `corrected by ${c.who.email}`, verified: null };
    update = { ...values, sources, status: before.status === 'rejected' ? 'rejected' : 'extracted', checked_by: null, checked_by_email: null, checked_at: null };
    if ('price_per_inner_pack' in diff.after || 'price_per_case' in diff.after) update.confirmed_price_basis = null;
    action = 'pricing_quote_line.edit';
    const { data, error } = await c.admin.from('supplier_quote_lines').update({ ...update, updated_by_email: c.who.email }).eq('id', id).select(QUOTE_COLUMNS).single();
    if (error) return deny(400, 'invalid', 'The line was not saved (check the values).');
    const audited = await audit(c.admin, c.actor, { action, table: 'supplier_quote_lines', id, route, note: reason!, before: diff.before, after: { ...diff.after, status: update.status } });
    return NextResponse.json({ line: asQuote(data as Record<string, unknown>), ...audited });
  }
  if (b.action === 'check') {
    if (before.status === 'checked') return deny(409, 'already', 'Already checked.');
    if (before.status === 'rejected') return deny(409, 'rejected', 'A rejected line cannot be checked. Add it again if it is right.');
    if (!before.master_item_id) return deny(400, 'invalid', 'Match the line to a master item first.');
    if (!before.spec_match) return deny(400, 'invalid', 'Set the spec match (exact, partial or different) first.');
    const notFound = Object.entries(S(before.sources)).filter(([, s]) => s && s.verified === false).map(([k]) => k);
    if (notFound.length && !reason) return deny(400, 'reason_required', `Not found in the source: ${notFound.join(', ')}. Check them against the file and give a reason to check the line.`);
    update = { status: 'checked', checked_by: c.who.userId, checked_by_email: c.who.email, checked_at: new Date().toISOString() };
    action = 'pricing_quote_line.check';
  } else if (b.action === 'reject') {
    if (!reason) return deny(400, 'reason_required', 'Say why the line is rejected (3 characters or more).');
    update = { status: 'rejected', checked_by: null, checked_by_email: null, checked_at: null };
    action = 'pricing_quote_line.reject';
  } else if (b.action === 'confirm_basis') {
    if (b.basis !== 'inner_pack' && b.basis !== 'case') return deny(400, 'invalid', 'Basis: inner_pack or case.');
    if (!reason) return deny(400, 'reason_required', 'Say how the supplier confirmed it (3 characters or more).');
    if (!before.price_per_inner_pack || !before.price_per_case) return deny(400, 'invalid', 'The line does not have both a pack and a case price.');
    update = { confirmed_price_basis: b.basis };
    action = 'pricing_quote_line.edit';
  } else return deny(400, 'invalid', 'Action: edit, check, reject or confirm_basis.');
  const { data, error } = await c.admin.from('supplier_quote_lines').update({ ...update, updated_by_email: c.who.email }).eq('id', id).select(QUOTE_COLUMNS).single();
  if (error) return deny(400, 'invalid', 'The line was not saved.');
  const audited = await audit(c.admin, c.actor, { action, table: 'supplier_quote_lines', id, route, note: reason ?? (b.action === 'confirm_basis' ? 'price basis confirmed' : undefined),
    before: { status: before.status, confirmed_price_basis: before.confirmed_price_basis }, after: { ...update, checked_by: undefined, action: b.action } });
  return NextResponse.json({ line: asQuote(data as Record<string, unknown>), ...audited });
}
