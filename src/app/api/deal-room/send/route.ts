import { NextRequest, NextResponse } from 'next/server';
import { getSessionCustomer } from '@/lib/session-customer';
import { selectedLocale } from '@/i18n/server';
import { effectiveLocale } from '@/i18n/config';
import { messagesFor } from '@/i18n/dictionaries';
import { audit } from '@/lib/audit';
import { submitOrderRequest } from '@/lib/order-request-submit';
import { acceptanceIp } from '@/lib/supplier-hub/nda-record';
import { CONSENT_VERSION, accountCurrency, buildEstimate, buildInput, dealSettings, draftBuild } from '@/lib/deal-room/server';

// "Send this build" (2026-12-01, approved). Body: { contact_name, contact_title, company, email, phone, renewal_date,
// notes, privacy_ack: true, marketing_opt_in }. The build is frozen with its estimate (as the customer saw it, calculated
// again here, in code) and filed as a request of kind "deal_room" for the customer's rep (or every admin when there is
// none): in-app alert and email, as any quote request. Contact details are plain text. The marketing opt-in is
// separate, never pre-ticked; when ticked, a consent record (email, exact wording, version, time, IP) is kept (append-only).
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '').slice(0, max) : null);
export async function POST(req: NextRequest) {
  const me = await getSessionCustomer(); if ('denied' in me) return me.denied;
  const { admin, customer, loginEmail } = me;
  if (!(await dealSettings(admin)).live) return NextResponse.json({ error: 'The Deal Room is not open yet.', code: 'not_live' }, { status: 404 });
  const b = await req.json().catch(() => null) as Record<string, unknown> | null;
  if (!b) return NextResponse.json({ error: 'Bad request', code: 'invalid' }, { status: 400 });
  const errors: string[] = [];
  const contact = { contact_name: text(b.contact_name, 200), contact_title: text(b.contact_title, 200), company: text(b.company, 200), email: text(b.email, 254), phone: text(b.phone, 40), notes: text(b.notes, 2000) };
  if (!contact.contact_name || contact.contact_name.length < 2) errors.push('Your name is required.');
  if (!contact.email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(contact.email)) errors.push('A valid email is required.');
  const renewal = b.renewal_date === undefined || b.renewal_date === null || b.renewal_date === '' ? null : typeof b.renewal_date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.renewal_date) ? b.renewal_date : (errors.push('Renewal date: YYYY-MM-DD.'), null);
  if (b.privacy_ack !== true) errors.push('Please read the privacy line.');
  if (errors.length) return NextResponse.json({ error: errors.join(' '), code: 'invalid' }, { status: 400 });

  const locale = effectiveLocale(await selectedLocale('customer'), 'customer');
  const currency = await accountCurrency(admin, customer.id);
  const draft = await draftBuild(admin, customer.id, customer.user_id, currency);
  const input = buildInput(draft);
  if (!input.lines.length) return NextResponse.json({ error: 'Add at least one product to the build.', code: 'empty' }, { status: 400 });
  const { rules, estimate } = await buildEstimate(admin, input, currency);
  if (!rules || !estimate) return NextResponse.json({ error: 'The Deal Room is not ready yet.', code: 'no_rules' }, { status: 409 });

  // The request in the rep's list (the open-request limit applies, as for every request).
  const { data: fams } = await admin.from('product_families').select('id, code, name').in('id', input.lines.map((l) => l.family_id));
  const name = new Map(((fams ?? []) as Array<{ id: string; code: string; name: string }>).map((f) => [f.id, f]));
  const logos = input.program.logos;
  const items = estimate.lines.map((l) => ({ product_name: name.get(l.family_id)?.name ?? 'Product', family_code: name.get(l.family_id)?.code, sizes: [{ size: 'Size split to confirm', qty: l.units }], branding: logos > 0 ? `${logos} embroidered logo${logos === 1 ? '' : 's'}` : null }));
  const note = [`Deal Room build: ${input.headcount} people, indicative ${currency} ${estimate.total} (likely ${estimate.range.low} to ${estimate.range.high}).`, contact.notes].filter(Boolean).join('\n');
  const sent = await submitOrderRequest(admin, customer, { kind: 'deal_room', buildId: draft.id as string, items, note, source: null });
  if (!sent.ok) return NextResponse.json({ error: sent.error, code: 'not_sent' }, { status: sent.status });
  const { data: rep } = customer.rep_id ? await admin.from('reps').select('id, active').eq('id', customer.rep_id).maybeSingle() : { data: null };
  const { error } = await admin.from('deal_builds').update({
    status: 'sent', rep_id: rep && (rep as { active: boolean }).active ? customer.rep_id : null, rule_version_id: rules.id, estimate, ...contact, renewal_date: renewal,
    privacy_shown: true, marketing_opt_in: b.marketing_opt_in === true, locale, sent_at: new Date().toISOString(),
  }).eq('id', draft.id as string).eq('status', 'draft');
  if (error) console.error('deal build not frozen:', error.code);
  let consent = false;
  if (b.marketing_opt_in === true) {
    const wording = messagesFor(locale)['dealRoom.consent'] ?? messagesFor('en-CA')['dealRoom.consent'];
    const c = await admin.from('deal_marketing_consents').insert({ build_id: draft.id, customer_id: customer.id, user_id: customer.user_id, email: contact.email, consent_text: wording, consent_version: CONSENT_VERSION, locale, ip_address: acceptanceIp((n) => req.headers.get(n), process.env) });
    consent = !c.error; if (c.error) console.error('consent not recorded:', c.error.code);
  }
  const audited = await audit(admin, { userId: customer.user_id, role: 'customer', email: loginEmail }, { action: 'deal_build.send', table: 'deal_builds', id: draft.id as string, route: 'POST /api/deal-room/send',
    after: { request_id: sent.request.id, headcount: input.headcount, lines: input.lines.length, currency, total: estimate.total, rule_version: rules.version, handled_by: sent.handledBy, marketing_opt_in: b.marketing_opt_in === true, consent_recorded: consent } });
  return NextResponse.json({ ok: true, request: sent.request, handledBy: sent.handledBy, ...audited }, { status: 201 });
}
