import { NextResponse } from 'next/server';
import { getSessionCustomer } from '@/lib/session-customer';
import { audit } from '@/lib/audit';
import { addLine } from '@/lib/quote-cart';
import { accountCurrency, buildInput, dealSettings, draftBuild } from '@/lib/deal-room/server';

// "Add to my quote cart" (2026-12-01): each product of the draft build becomes a quote cart line (the quote cart's own
// rules apply: published families only, the minimum per line, at most 25 lines), with its units as "Size split to confirm".
export async function POST() {
  const me = await getSessionCustomer(); if ('denied' in me) return me.denied;
  const { admin, customer, loginEmail } = me;
  if (!(await dealSettings(admin)).live) return NextResponse.json({ error: 'The Deal Room is not open yet.', code: 'not_live' }, { status: 404 });
  const draft = await draftBuild(admin, customer.id, customer.user_id, await accountCurrency(admin, customer.id));
  const input = buildInput(draft);
  if (!input.lines.length) return NextResponse.json({ error: 'Add at least one product to the build.', code: 'empty' }, { status: 400 });
  const results: Array<{ family_id: string; ok: boolean; error?: string }> = [];
  for (const l of input.lines) {
    const r = await addLine(admin, customer.id, { family_id: l.family_id, spec: {}, sizes: [{ size: 'Size split to confirm', qty: input.headcount * l.per_person }] });
    results.push(r.status === 201 ? { family_id: l.family_id, ok: true } : { family_id: l.family_id, ok: false, error: r.error });
  }
  const added = results.filter((r) => r.ok).length;
  const audited = await audit(admin, { userId: customer.user_id, role: 'customer', email: loginEmail }, { action: 'deal_build.to_quote', table: 'deal_builds', id: draft.id as string, route: 'POST /api/deal-room/to-quote', after: { added, refused: results.length - added } });
  return NextResponse.json({ added, results, ...audited }, { status: added ? 201 : 400 });
}
