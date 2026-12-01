import { NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { audit, type AuditAction } from '@/lib/audit';
import { REVIEWER_HOLDS, isPackPrice, priceCheck, type FlagCode } from '@/lib/quote-intake/calc';
import { deny, loadRequest, type LineResult } from '@/lib/quote-intake/server';
import { isId, reasonOf } from '@/lib/quote-intake/validate';

// Review one pricing line (SOP step 6; 2026-12-01, approved; admin only). POST { action, inputs_sha256, ... }:
//   clear_hold      { hold_code, reason }   a hold the reviewer may clear (PRICE_CONFLICT, SPEC_DIFFERENT, SPEC_UNCONFIRMED,
//                                           CANNOT_WIN_ON_PRICE, SUPPLIER_QUOTE_EXPIRED); NO_QUOTE cannot be cleared
//   choose_supplier { quote_line_id, reason } a checked line other than the ranking's choice
//   accept          { price_per_pack }       must be the recommended pack price; no hold open
//   adjust          { price_per_pack, reason } any price ("Use competitor -10%" is an adjustment); no hold open
//   reject          { reason }
//   manager_signoff {}                       a SECOND admin (never the one who accepted or adjusted), when the line needs it
//                                           (annual sell value over the threshold, margin under the minimum, no annual quantity)
//   reopen          { reason }
// inputs_sha256 is what the reviewer saw: if the data changed since, the request is refused (reload). Every event is
// stored (append-only) with the full calculation and audited. When a line becomes approved, its hand-off row
// (approved_price_lines) is written; a reject or reopen removes it.
const ACTIONS = ['clear_hold', 'choose_supplier', 'accept', 'adjust', 'reject', 'manager_signoff', 'reopen'] as const;
type Action = typeof ACTIONS[number];
export async function POST(req: Request, { params }: { params: Promise<{ id: string; lineId: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id, lineId } = await params;
  if (!isId(id) || !isId(lineId)) return deny(404, 'not_found', 'Item not found.');
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  const action = ACTIONS.includes(b.action as Action) ? (b.action as Action) : null;
  if (!action) return deny(400, 'invalid', `Action: ${ACTIONS.join(', ')}.`);
  const r = await loadRequest(c.admin, id);
  const lr = r?.lines.find((l) => l.line.id === lineId);
  if (!r || !lr || !r.assumptions) return deny(404, 'not_found', 'Item not found.');
  if (b.inputs_sha256 !== lr.inputs_sha256) return deny(409, 'changed', 'The quotes, prices or assumptions changed since this page was loaded. Reload and review again.', { inputs_sha256: lr.inputs_sha256 });
  const reason = reasonOf(b.reason);
  const an = lr.analysis, st = lr.state, status = lr.status.status;
  const fail = (code: string, msg: string, s = 409) => deny(s, code, msg);
  const row: Record<string, unknown> = { request_line_id: lineId, action, inputs_sha256: lr.inputs_sha256, snapshot: lr.snapshot, assumptions_id: r.assumptions.id, actor_user_id: c.who.userId, actor_email: c.who.email };
  const itemRow = r.items.find((i) => i.id === lr.line.master_item_id)!;

  if (action === 'clear_hold') {
    const code = b.hold_code as FlagCode;
    if (!REVIEWER_HOLDS.includes(code)) return fail('not_clearable', code === 'NO_QUOTE' ? 'NO_QUOTE cannot be cleared: get a supplier price, or reject the line.' : 'This hold is not cleared by the reviewer (the manager signs off instead).', 400);
    if (!an.holds_open.includes(code)) return fail('no_such_hold', 'That hold is not open on this line.');
    if (!reason) return fail('reason_required', 'Say why the hold can be cleared (3 characters or more).', 400);
    Object.assign(row, { hold_code: code, reason });
  } else if (action === 'choose_supplier') {
    const q = an.quotes.find((x) => x.id === b.quote_line_id);
    if (!q || q.status !== 'checked' || !q.landed_per_piece) return fail('not_choosable', 'Choose a checked quote line with a landed cost.', 400);
    if (!reason) return fail('reason_required', 'Say why this supplier is chosen (3 characters or more).', 400);
    Object.assign(row, { quote_line_id: q.id, reason });
  } else if (action === 'accept' || action === 'adjust') {
    if (status !== 'open') return fail('not_open', 'This line is already decided. Reopen it first.');
    if (!an.price || !lr.exact || !an.best) return fail('no_price', 'There is no price to accept (no checked supplier line).');
    if (an.holds_open.length) return fail('holds_open', `Clear the holds first: ${an.holds_open.join(', ')}.`);
    if (!an.packs_per_case) return fail('case_not_whole', 'The client case is not a whole number of client packs: set the client case first.');
    if (!isPackPrice(b.price_per_pack)) return fail('invalid', 'Price per pack: dollars and cents, e.g. 12.34.', 400);
    if (action === 'accept' && b.price_per_pack !== an.price.recommended_per_client_pack) return fail('not_recommended', `The recommended price is ${an.price.recommended_per_client_pack}; to use another price, adjust it with a reason.`, 400);
    if (action === 'adjust' && !reason) return fail('reason_required', 'Say why the price is adjusted (3 characters or more).', 400);
    Object.assign(row, { price_per_pack: b.price_per_pack, reason: action === 'adjust' ? reason : reason ?? null, quote_line_id: an.best });
  } else if (action === 'reject') {
    if (status === 'rejected') return fail('already', 'Already rejected.');
    if (!reason) return fail('reason_required', 'Say why the line is rejected (3 characters or more).', 400);
    Object.assign(row, { reason });
  } else if (action === 'manager_signoff') {
    if (status !== 'awaiting_manager') return fail('not_needed', status === 'approved' ? 'Already approved.' : 'Nothing to sign off: accept or adjust the price first.');
    if (st.decision?.actor_user_id === c.who.userId) return fail('second_admin', 'A second admin must sign off: not the admin who accepted or adjusted the price.', 403);
    Object.assign(row, { reason, price_per_pack: st.decision?.price_per_pack ?? null });
  } else if (action === 'reopen') {
    if (status === 'open' && !st.decision_stale) return fail('already_open', 'The line is already open.');
    if (!reason) return fail('reason_required', 'Say why the line is reopened (3 characters or more).', 400);
    Object.assign(row, { reason });
  }

  const { data: ev, error } = await c.admin.from('price_reviews').insert(row).select('id').single();
  if (error) { console.error('pricing review not recorded:', error.code); return deny(500, 'failed', 'The review was not recorded. Try again.'); }
  // The line after the event: write or remove the hand-off row.
  const after = (await loadRequest(c.admin, id))!.lines.find((l) => l.line.id === lineId)!;
  let handoff: 'written' | 'removed' | null = null;
  if (after.status.status === 'approved') { await writeApproved(c, after, itemRow.description as string); handoff = 'written'; }
  else if (lr.approved) { await c.admin.from('approved_price_lines').delete().eq('request_line_id', lineId); handoff = 'removed'; }
  const chk = row.price_per_pack && lr.exact ? priceCheck(lr.exact, row.price_per_pack as string, itemRow, an.annual_qty, r.assumptions) : null;
  const audited = await audit(c.admin, c.actor, {
    action: `pricing_review.${action}` as AuditAction, table: 'price_reviews', id: (ev as { id: string }).id, route: 'POST /api/admin/pricing/requests/[id]/lines/[lineId]/review',
    note: reason ?? undefined,
    after: { request_line_id: lineId, item: an.item_code, hold_code: row.hold_code ?? null, quote_line_id: row.quote_line_id ?? null, price_per_pack: row.price_per_pack ?? null,
      recommended_per_client_pack: an.price?.recommended_per_client_pack ?? null, margin_pct: chk?.margin_pct ?? an.price?.margin_pct ?? null, status: after.status.status,
      manager_reasons: after.status.manager_reasons, handoff, inputs_sha256: lr.inputs_sha256, assumptions_version: r.assumptions.version },
  });
  return NextResponse.json({ ok: true, id: (ev as { id: string }).id, status: after.status, handoff, ...audited }, { status: 201 });
}

async function writeApproved(c: Exclude<Awaited<ReturnType<typeof adminCtx>>, NextResponse>, lr: LineResult, itemDescription: string) {
  const an = lr.analysis, d = lr.state.decision!;
  const best = an.quotes.find((q) => q.id === an.best)!;
  const cents = BigInt(d.price_per_pack!.replace('.', ''));
  const caseCents = cents * BigInt(an.packs_per_case!);
  const caseText = `${caseCents / BigInt(100)}.${String(caseCents % BigInt(100)).padStart(2, '0')}`;
  const row = {
    request_line_id: lr.line.id, review_id: d.id, signoff_review_id: lr.state.signoff?.id ?? null, master_item_id: an.master_item_id,
    item_description: an.client_item || itemDescription, client_pack_qty: an.client_pack_qty, packs_per_case: an.packs_per_case, case_qty: an.case_qty,
    price_per_pack: d.price_per_pack, price_per_case: caseText, currency: 'CAD', lead_time_days: best.lead_time_days, valid_until: best.valid_until,
    supplier_id: best.supplier_id, supplier_quote_line_id: best.id, approved_by_email: (lr.state.signoff ?? d).actor_email, approved_at: new Date().toISOString(),
  };
  const { error } = await c.admin.from('approved_price_lines').upsert(row, { onConflict: 'request_line_id' });
  if (error) console.error('approved line not written:', error.code);
}
