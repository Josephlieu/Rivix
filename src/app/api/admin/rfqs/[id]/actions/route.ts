import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { isId, rfqWarnings } from '@/lib/supplier-hub/admin';
import { audit, type AuditAction } from '@/lib/audit';

// RFQ steps (2026-11-27, two-step admins), each audited:
//   text_check { acknowledge_warnings? }: "checked text, no customer details" (refused while the automatic warning finds the
//                linked customer's name or code, unless the admin acknowledges it); needed before opening;
//   open (needs the text check, a future closing time and at least one invited supplier) | close | cancel;
//   extend { closes_at, reason }: a later closing time (reopens a closed RFQ); never after an award or a cancellation.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('RFQ not found.', 404);
  const body = await readJson(req); if (!body) return bad('Bad request');
  const { data: r } = await c.admin.from('rfqs').select('id, number, status, closes_at, text_checked_at').eq('id', id).maybeSingle();
  if (!r) return bad('RFQ not found.', 404);
  const action = String(body.action);
  const entry = (a: AuditAction, before: Record<string, unknown>, after: Record<string, unknown>, note?: string) => ({ action: a, table: 'rfqs', id, route: 'POST /api/admin/rfqs/[id]/actions', before, after, note: note ?? null });
  const fail = (e: { message: string } | null) => {
    const m = e?.message ?? '';
    if (/rfqs_open_needs_text_check/.test(m)) return bad('Tick "checked text, no customer details" first.', 409);
    if (/rfq_deadline_past/.test(m)) return bad('The closing time is in the past. Extend it first.', 409);
    if (/rfq_bad_status_change|rfq_finished/.test(m)) return bad(`Not possible while the RFQ is ${r.status}.`, 409);
    return bad(m || 'Could not save.', 409);
  };
  if (action === 'text_check') {
    if (r.status !== 'draft') return bad('Only a draft is checked (the text is locked once open).', 409);
    const warnings = await rfqWarnings(c.admin, id);
    if (warnings.length && body.acknowledge_warnings !== true) return NextResponse.json({ error: 'The customer\'s name or code appears in the RFQ. Remove it, or confirm it is not identifying.', code: 'customer_mentioned', warnings }, { status: 409 });
    const { error } = await c.admin.from('rfqs').update({ text_checked_at: new Date().toISOString(), text_checked_by: c.who.userId, text_checked_by_email: c.who.email }).eq('id', id).eq('status', 'draft');
    if (error) return fail(error);
    const audited = await audit(c.admin, c.actor, entry('rfq.text_check', { text_checked: Boolean(r.text_checked_at) }, { text_checked: true, warnings_acknowledged: warnings.map((w) => w.field) }));
    return NextResponse.json({ ok: true, warnings, ...audited });
  }
  if (action === 'open') {
    const { count } = await c.admin.from('rfq_invitations').select('supplier_id', { count: 'exact', head: true }).eq('rfq_id', id).is('revoked_at', null);
    if (!count) return bad('Invite at least one supplier first.', 409);
    const { error } = await c.admin.from('rfqs').update({ status: 'open' }).eq('id', id); if (error) return fail(error);
    const audited = await audit(c.admin, c.actor, entry('rfq.open', { status: r.status }, { status: 'open', closes_at: r.closes_at }));
    return NextResponse.json({ ok: true, ...audited });
  }
  if (action === 'close' || action === 'cancel') {
    const to = action === 'close' ? 'closed' : 'cancelled';
    const { error } = await c.admin.from('rfqs').update({ status: to }).eq('id', id); if (error) return fail(error);
    const audited = await audit(c.admin, c.actor, entry(action === 'close' ? 'rfq.close' : 'rfq.cancel', { status: r.status }, { status: to }));
    return NextResponse.json({ ok: true, ...audited });
  }
  if (action === 'extend') {
    const t = typeof body.closes_at === 'string' ? Date.parse(body.closes_at) : NaN;
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (Number.isNaN(t) || t <= Date.now()) return bad('Give a closing time in the future.');
    if (t <= Date.parse(r.closes_at)) return bad('An extension must be later than the current closing time.');
    if (!reason || reason.length > 1000) return bad('Give the reason for the extension.');
    const update: Record<string, unknown> = { closes_at: new Date(t).toISOString() };
    if (r.status === 'closed') update.status = 'open';
    const { error } = await c.admin.from('rfqs').update(update).eq('id', id); if (error) return fail(error);
    const audited = await audit(c.admin, c.actor, entry('rfq.extend', { closes_at: r.closes_at, status: r.status }, { closes_at: update.closes_at, status: update.status ?? r.status }, reason));
    return NextResponse.json({ ok: true, ...audited });
  }
  return bad("action must be 'text_check', 'open', 'close', 'cancel' or 'extend'.");
}
