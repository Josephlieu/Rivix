import { NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { deny } from '@/lib/quote-intake/server';
import { isId } from '@/lib/quote-intake/validate';

// Pricing requests (SOP 4.2; 2026-12-01, admin only). GET: newest first. POST { title, customer_id | prospect_name, due_date }.
// The client's name is stored here and NEVER sent to the AI.
const COLS = 'id, number, title, customer_id, prospect_name, due_date, status, created_by_email, created_at, updated_at, customer:customers(company_name, customer_code)';
export async function GET() {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { data, error } = await c.admin.from('pricing_requests').select(COLS).order('created_at', { ascending: false }).limit(500);
  if (error) return deny(500, 'failed', 'Could not load the pricing requests.');
  return NextResponse.json({ requests: data ?? [] });
}
export async function POST(req: Request) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  const title = typeof b.title === 'string' ? b.title.trim().slice(0, 200) : '';
  const customer = b.customer_id ?? null, prospect = typeof b.prospect_name === 'string' && b.prospect_name.trim() ? b.prospect_name.trim().slice(0, 200) : null;
  const errors: string[] = [];
  if (!title) errors.push('Title is required.');
  if (customer !== null && !isId(customer)) errors.push('Choose a customer.');
  if (customer && prospect) errors.push('Either a customer or a prospect, not both.');
  const due = b.due_date === undefined || b.due_date === null || b.due_date === '' ? null : typeof b.due_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.due_date) ? b.due_date : (errors.push('Due date: YYYY-MM-DD.'), null);
  if (errors.length) return deny(400, 'invalid', errors.join(' '), { errors });
  if (customer) { const { data: cu } = await c.admin.from('customers').select('id').eq('id', customer).maybeSingle(); if (!cu) return deny(400, 'invalid', 'Customer not found.'); }
  const { data, error } = await c.admin.from('pricing_requests').insert({ title, customer_id: customer, prospect_name: prospect, due_date: due, created_by: c.who.userId, created_by_email: c.who.email }).select(COLS).single();
  if (error) return deny(400, 'invalid', 'The request was not saved.');
  const audited = await audit(c.admin, c.actor, { action: 'pricing_request.create', table: 'pricing_requests', id: (data as { id: string }).id, route: 'POST /api/admin/pricing/requests', after: { title, customer_id: customer, prospect_name: prospect, due_date: due } });
  return NextResponse.json({ request: data, ...audited }, { status: 201 });
}
