import { NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { QUOTE_COLUMNS, asQuote, deny } from '@/lib/quote-intake/server';
import { checkQuoteFields, isId } from '@/lib/quote-intake/validate';

// Add a supplier quote line by hand (2026-12-01, admin only), to a supplier-quote document (a file or pasted email). Its
// values are marked "typed by an admin"; it starts "extracted" and needs a check like any other line.
export async function POST(req: Request) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  if (!isId(b.document_id)) return deny(400, 'invalid', 'Choose the document this line comes from.');
  const { data: doc } = await c.admin.from('quote_documents').select('id, kind, supplier_id').eq('id', b.document_id).maybeSingle();
  if (!doc || (doc as { kind: string }).kind !== 'supplier_quote') return deny(400, 'invalid', 'The document is not a supplier quote.');
  const { values, errors } = checkQuoteFields(b);
  if (!values.supplier_description) errors.push('Supplier description is required.');
  if ((values.moq_qty ?? null) === null !== ((values.moq_unit ?? null) === null)) errors.push('MOQ and its unit go together.');
  if (errors.length) return deny(400, 'invalid', errors.join(' '), { errors });
  const sources = Object.fromEntries(Object.entries(values).filter(([, v]) => v !== null && v !== undefined).map(([k]) => [k, { ref: `typed by ${c.who.email}`, verified: null }]));
  const { data, error } = await c.admin.from('supplier_quote_lines').insert({ ...values, document_id: b.document_id, supplier_id: (doc as { supplier_id: string }).supplier_id, sources, status: 'extracted', updated_by_email: c.who.email }).select(QUOTE_COLUMNS).single();
  if (error) return deny(400, 'invalid', 'The line was not saved (check the values).');
  const audited = await audit(c.admin, c.actor, { action: 'pricing_quote_line.add', table: 'supplier_quote_lines', id: (data as { id: string }).id, route: 'POST /api/admin/pricing/quote-lines', after: values });
  return NextResponse.json({ line: asQuote(data as Record<string, unknown>), ...audited }, { status: 201 });
}
