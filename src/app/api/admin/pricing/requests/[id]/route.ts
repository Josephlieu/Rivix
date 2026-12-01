import { NextResponse } from 'next/server';
import { adminCtx, beforeAfter, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { deny, loadRequest } from '@/lib/quote-intake/server';
import { isId } from '@/lib/quote-intake/validate';

// One pricing request (2026-12-01, admin only). GET: the request, its items, documents, quote lines, competitor prices and,
// per item, the full calculation (ranking, landed cost, target/cap/floor/recommended, margin, flags, holds, questions) and
// its review state. All arithmetic in code (calc.ts). PATCH { title, due_date, status }.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return deny(404, 'not_found', 'Request not found.');
  const r = await loadRequest(c.admin, id);
  if (!r) return deny(404, 'not_found', 'Request not found.');
  if (!r.assumptions) return deny(500, 'failed', 'No pricing assumptions: run the setup SQL first.');
  return NextResponse.json({
    request: r.request, assumptions: r.assumptions, today: r.today, documents: r.documents, quotes: r.quotes, market: r.market, items: r.items,
    lines: r.lines.map((l) => ({ line: l.line, analysis: l.analysis, inputs_sha256: l.inputs_sha256, state: { ...l.state }, status: l.status, approved: l.approved })),
  });
}
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return deny(404, 'not_found', 'Request not found.');
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  const { data: before } = await c.admin.from('pricing_requests').select('id, title, due_date, status').eq('id', id).maybeSingle();
  if (!before) return deny(404, 'not_found', 'Request not found.');
  const v: Record<string, unknown> = {}, errors: string[] = [];
  if (b.title !== undefined) { const t = typeof b.title === 'string' ? b.title.trim().slice(0, 200) : ''; if (!t) errors.push('Title is required.'); else v.title = t; }
  if (b.due_date !== undefined) { if (b.due_date === null || b.due_date === '') v.due_date = null; else if (typeof b.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.due_date)) v.due_date = b.due_date; else errors.push('Due date: YYYY-MM-DD.'); }
  if (b.status !== undefined) { if (b.status === 'open' || b.status === 'closed') v.status = b.status; else errors.push('Status: open or closed.'); }
  if (errors.length) return deny(400, 'invalid', errors.join(' '), { errors });
  const diff = beforeAfter(before as Record<string, unknown>, v);
  if (!diff.changed) return NextResponse.json({ ok: true, unchanged: true });
  const { error } = await c.admin.from('pricing_requests').update(v).eq('id', id);
  if (error) return deny(400, 'invalid', 'The request was not saved.');
  const audited = await audit(c.admin, c.actor, { action: 'pricing_request.edit', table: 'pricing_requests', id, route: 'PATCH /api/admin/pricing/requests/[id]', before: diff.before, after: diff.after });
  return NextResponse.json({ ok: true, ...audited });
}
