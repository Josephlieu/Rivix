import { NextResponse } from 'next/server';
import { getSessionCustomer } from '@/lib/session-customer';
import { selectedLocale } from '@/i18n/server';
import { effectiveLocale } from '@/i18n/config';
import { checkBuild } from '@/lib/deal-room/estimate';
import { accountCurrency, buildEstimate, buildInput, buildView, currentRules, dealCatalog, dealSettings, draftBuild, rulesForPage, BUILD_COLUMNS } from '@/lib/deal-room/server';

// The Deal Room for a signed-in customer (2026-12-01, approved). Only while an admin has it switched live.
// GET: the catalogue (industries with published families, each with its approved "from" price in the account's
//   currency or "Price on quote", images, backed certifications), the customer's draft build and its indicative
//   estimate (calculated in code; never the minimum price, a supplier or a cost).
// PUT { industry_key, headcount, lines: [{ family_id, per_person }], program }: saves the draft and answers the new estimate.
const notLive = () => NextResponse.json({ error: 'The Deal Room is not open yet.', code: 'not_live' }, { status: 404 });
export async function GET() {
  const me = await getSessionCustomer(); if ('denied' in me) return me.denied;
  const { admin, customer } = me;
  if (!(await dealSettings(admin)).live) return notLive();
  const locale = effectiveLocale(await selectedLocale('customer'), 'customer');
  const currency = await accountCurrency(admin, customer.id);
  const [catalog, draft] = await Promise.all([dealCatalog(admin, locale, currency), draftBuild(admin, customer.id, customer.user_id, currency)]);
  const { rules, estimate } = await buildEstimate(admin, buildInput(draft), currency);
  return NextResponse.json({ currency, catalog, build: buildView(draft), estimate, rules: rules ? rulesForPage(rules.rules) : null, handler: customer.rep_id ? 'rep' : 'team' });
}
export async function PUT(req: Request) {
  const me = await getSessionCustomer(); if ('denied' in me) return me.denied;
  const { admin, customer } = me;
  if (!(await dealSettings(admin)).live) return notLive();
  const rules = await currentRules(admin);
  const chk = checkBuild(await req.json().catch(() => null), rules?.rules.options.max_logos ?? 0);
  if ('errors' in chk) return NextResponse.json({ error: chk.errors.join(' '), code: 'invalid' }, { status: 400 });
  // Only published families can be in a build.
  const ids = chk.build.lines.map((l) => l.family_id);
  if (ids.length) {
    const { data } = await admin.from('product_families').select('id').in('id', ids).eq('visible_to_customers', true).eq('active', true);
    if ((data ?? []).length !== ids.length) return NextResponse.json({ error: 'A product in the build is no longer available.', code: 'invalid' }, { status: 400 });
  }
  const currency = await accountCurrency(admin, customer.id);
  const draft = await draftBuild(admin, customer.id, customer.user_id, currency);
  const { data, error } = await admin.from('deal_builds').update({ industry_key: chk.build.industry_key, headcount: chk.build.headcount, lines: chk.build.lines, program: chk.build.program, currency })
    .eq('id', draft.id as string).eq('status', 'draft').select(BUILD_COLUMNS).single();
  if (error || !data) return NextResponse.json({ error: 'The build was not saved.', code: 'failed' }, { status: 500 });
  const { estimate } = await buildEstimate(admin, chk.build, currency);
  return NextResponse.json({ build: buildView(data as Record<string, unknown>), estimate });
}
