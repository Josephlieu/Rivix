// Supplier Hub Phase 1: the pure rules and supplier ACCESS (2026-11-28, approved). Proves:
//   - offline: the bid check (no landed cost from suppliers; carton needs a count; validity), price per RFQ unit (a carton
//     price converted half-up; piece vs pair not comparable), the evaluation (USD per carton vs CAD per pair through the
//     pricing engine; a missing or unverified certification disqualifies the cheapest; validity; the required-by flag;
//     ties by lead time, then submission time), what a supplier is told ("awarded" / "closed, not awarded"), the customer
//     name warning, file checks by content (and the 20 MB / 10 MB limits), neutral names, the invite email and the
//     authenticator advice for China;
//   - live (TEST project): invitations (the token only after "#", never in the path or query, only its hash stored,
//     single use, revoked, expired, rate limits per caller); sign-in (rate limits per email and per caller; non-suppliers
//     refused); two-step sign-in required; approval, suspension, reactivation; only pending logins deleted (route and
//     database); a switched-off supplier; the NDA (not published, required, accepted with the language shown, asked again
//     for a new version, published versions locked); a supplier's own session gets nothing from the database or storage;
//     customers, reps and admins are refused on every supplier route; audit rows, with no token or password in them.
// Needs the server on port 10001 (node scripts/e2e/run-on-test-project.mjs). ZZ SH data only, removed at the end.
import fs from 'fs';
import { hub, ok, PDF, PNG, sha, HUB_TABLES } from './supplier-hub-lib.mjs';

const B = await import('../../src/lib/supplier-hub/bid.ts');
const R = await import('../../src/lib/supplier-hub/ranking.ts');
const C = await import('../../src/lib/supplier-hub/constants.ts');
const N = await import('../../src/lib/supplier-hub/names.ts');
const F = await import('../../src/lib/supplier-hub/files.ts');
const E = await import('../../src/lib/supplier-hub/emails.ts');

// =====================================================================================================================
// Offline
// =====================================================================================================================
const T = '2026-11-28';
const good = { unit_price: '5.25', currency: 'usd', price_unit: 'pair', incoterm: 'fob', named_place: 'Ningbo', production_lead_days: '30', valid_until: '2027-01-31' };
const v = B.checkBid(good, T);
ok('bid: a complete bid is accepted (currency and Incoterm upper-cased)', 'value' in v && v.value.currency === 'USD' && v.value.incoterm === 'FOB' && v.value.production_lead_days === 30);
const landed = B.checkBid({ ...good, landed_cost: '9.99', freight_cad: '100', duty_rate: '0.18' }, T);
ok('bid: a supplier can never send landed cost, freight or duty (refused, field by field)', 'errors' in landed && ['landed_cost', 'freight_cad', 'duty_rate'].every((k) => landed.errors.some((e) => e.field === k && e.code === 'landed_cost_not_allowed')));
const carton = B.checkBid({ ...good, price_unit: 'carton' }, T);
ok('bid: a carton price needs the units per carton', 'errors' in carton && carton.errors.some((e) => e.code === 'carton_needs_count'));
const past = B.checkBid({ ...good, valid_until: '2026-11-27' }, T);
ok('bid: a validity date in the past is refused', 'errors' in past && past.errors.some((e) => e.code === 'validity_past'));
ok('bid: only the Incoterms the pricing engine calculates (EXW, FOB, CIF, DDP)', JSON.stringify(B.BID_INCOTERMS) === '["EXW","FOB","CIF","DDP"]' && 'errors' in B.checkBid({ ...good, incoterm: 'DAP' }, T));
ok('bid: quantity breaks must rise', 'errors' in B.checkBid({ ...good, quantity_breaks: [{ min_qty: 500, unit_price: '5' }, { min_qty: 100, unit_price: '4' }] }, T));
const per = B.pricePerRfqUnit({ unit_price: '61.00', price_unit: 'carton', units_per_carton: 12 }, 'pair');
ok('unit: 61.00 per carton of 12 → 5.0833 per pair (half up, 4 places), marked converted', per.ok && per.price === '5.0833' && per.converted);
ok('unit: 0.0005 per carton of 2 → 0.0003 (half up)', B.pricePerRfqUnit({ unit_price: '0.0005', price_unit: 'carton', units_per_carton: 2 }, 'pair').price === '0.0003');
ok('unit: a price per piece is not comparable with an RFQ in pairs', !B.pricePerRfqUnit({ unit_price: '5', price_unit: 'piece', units_per_carton: null }, 'pair').ok);

// The evaluation: an RFQ of 1200 pairs needing one certification.
const rfqE = { quantity: 1200, unit: 'pair', required_by: '2027-01-20', closes_at: '2026-12-01T00:00:00Z' };
const A = { fx: [{ from: 'USD', to: 'CAD', rate: '1.40', date: '2026-11-28', source: 'Bank of Canada' }], freightMode: 'ocean', importerOfRecord: 'rivix', transitDays: 20,
  costs: { freight: { amount: '1200', currency: 'USD' }, brokerage: { amount: '300', currency: 'CAD' } }, duty: { hsCode: '6403.40', rate: '0.18' } };
const bidE = (id, o) => ({ bid_id: id, supplier_id: `s-${id}`, revision: 1, submitted_at: '2026-11-28T10:00:00Z', unit_price: '7.50', currency: 'CAD', price_unit: 'pair', units_per_carton: null, moq: null, moq_unit: null, incoterm: 'DDP', production_lead_days: 20, valid_until: '2027-02-01', origin_country: 'CN', ...o });
const proof = (id, o) => ({ bid_id: id, standard_id: 'STD', document_type: 'third_party_certificate', status: 'verified', expires_on: '2027-06-30', ...o });
const cheap = bidE('cheap', { unit_price: '36.00', currency: 'USD', price_unit: 'carton', units_per_carton: 12, incoterm: 'FOB' }); // 3.00 USD a pair
const ddp = bidE('ddp');
let ev = R.evaluateBids(rfqE, ['STD'], [cheap, ddp], [proof('cheap'), proof('ddp')], A, T);
const ec = ev.find((x) => x.bid_id === 'cheap'), ed = ev.find((x) => x.bid_id === 'ddp');
ok('evaluate: USD per carton (FOB) vs CAD per pair (DDP) both get a landed cost in CAD per pair', ec.landed_unit_cad !== null && ed.landed_unit_cad !== null, `${ec.landed_unit_cad} / ${ed.landed_unit_cad}`);
ok('evaluate: DDP adds nothing (freight, brokerage and duty are in the supplier\'s price) → 7.50 CAD', Number(ed.landed_unit_cad) === 7.5);
ok('evaluate: FOB adds the buyer\'s freight, brokerage and duty on top of 3.00 USD × 1.40', Number(ec.landed_unit_cad) > 4.2 && Number(ec.landed_unit_cad) < 7.5 && ec.flags.includes('carton_price_converted'));
ok('evaluate: with proofs, the cheaper landed bid ranks 1', ec.rank === 1 && ed.rank === 2);
ev = R.evaluateBids(rfqE, ['STD'], [cheap, ddp], [proof('ddp')], A, T);
ok('evaluate: the cheapest bid WITHOUT the required certification is disqualified; the other ranks 1', ev.find((x) => x.bid_id === 'cheap').disqualified && ev.find((x) => x.bid_id === 'cheap').rank === null && ev.find((x) => x.bid_id === 'cheap').disqualify_reasons[0] === 'missing_certification:STD' && ev.find((x) => x.bid_id === 'ddp').rank === 1);
for (const [why, p] of [['only uploaded (not verified)', proof('cheap', { status: 'uploaded' })], ['expired', proof('cheap', { expires_on: '2026-11-27' })], ['a manufacturer declaration', proof('cheap', { document_type: 'manufacturer_declaration' })], ['for another standard', proof('cheap', { standard_id: 'OTHER' })], ['without an expiry date', proof('cheap', { expires_on: null })]]) {
  ok(`evaluate: a proof that is ${why} does not count (disqualified)`, R.evaluateBids(rfqE, ['STD'], [cheap], [p], A, T)[0].disqualified);
}
ok('evaluate: a bid whose validity has passed is disqualified', R.evaluateBids(rfqE, [], [bidE('old', { valid_until: '2026-11-27' })], [], A, T)[0].disqualify_reasons.includes('validity_expired'));
const slow = R.evaluateBids(rfqE, [], [bidE('slow', { production_lead_days: 40 }), bidE('fast', { production_lead_days: 10 })], [], A, T);
ok('evaluate: a bid that cannot meet the required-by date is flagged (start = the close, + production + transit)', slow.find((x) => x.bid_id === 'slow').flags.includes('misses_required_by') && !slow.find((x) => x.bid_id === 'fast').flags.includes('misses_required_by'));
ok('evaluate: equal landed cost → the shorter lead time ranks first', slow.find((x) => x.bid_id === 'fast').rank === 1 && slow.find((x) => x.bid_id === 'slow').rank === 2);
const tie = R.evaluateBids(rfqE, [], [bidE('late', { submitted_at: '2026-11-28T12:00:00Z' }), bidE('early', { submitted_at: '2026-11-28T09:00:00Z' })], [], A, T);
ok('evaluate: equal cost and lead time → the earlier submission ranks first', tie.find((x) => x.bid_id === 'early').rank === 1 && tie.find((x) => x.bid_id === 'late').rank === 2);
const pc = R.evaluateBids(rfqE, [], [bidE('pc', { price_unit: 'piece' })], [], A, T)[0];
ok('evaluate: a price per piece on a pairs RFQ has no landed cost and no rank (flagged not comparable)', pc.landed_unit_cad === null && pc.rank === null && pc.flags.some((f) => f.startsWith('not_comparable')));
const nofx = R.evaluateBids(rfqE, [], [bidE('eur', { currency: 'EUR', incoterm: 'FOB' })], [], A, T)[0];
ok('evaluate: a currency without an exchange rate is flagged, never guessed', nofx.rank === null && nofx.flags.some((f) => /exchange_rate|no_landed_cost/.test(f)));
ok('evaluate: a moq above the RFQ quantity is flagged', R.evaluateBids(rfqE, [], [bidE('moq', { moq: 200, moq_unit: 'carton', units_per_carton: 12 })], [], A, T)[0].flags.includes('moq_above_quantity'));

ok('outcome: the winner sees "awarded", others "closed, not awarded"', C.supplierOutcome('awarded', true) === 'awarded' && C.supplierOutcome('awarded', false) === 'not_awarded');
ok('outcome: an open RFQ past its deadline reads "closed"; draft never reaches a supplier', C.supplierOutcome('open', false, '2026-01-01T00:00:00Z') === 'closed' && C.supplierOutcome('open', false, '2999-01-01T00:00:00Z') === 'open' && C.supplierOutcome('cancelled', false) === 'cancelled');

ok('names: the customer name is found whatever the case or accents', N.customerMentions({ spec: 'Embroider MAPLÉWOOD Outfitters logo' }, ['Maplewood Outfitters']).length === 1);
ok('names: the customer code is found as a word, not inside another word', N.customerMentions({ title: 'Boots for C-1042' }, ['C-1042']).length === 1 && N.customerMentions({ title: 'Boots XC-10425' }, ['C-1042']).length === 0);
ok('names: nothing found when the text is clean', N.customerMentions({ title: 'Safety boot, steel toe', spec: 'CSA green triangle' }, ['Maplewood Outfitters', 'C-1042']).length === 0);

ok('files: the RFQ file limit is one constant, 20 MB (the bucket setting matches it)', C.RFQ_FILE_MAX_BYTES === 20 * 1024 * 1024 && C.BID_DOCUMENT_MAX_BYTES === 10 * 1024 * 1024);
ok('files: PDF and PNG are recognised by their content', 'type' in F.checkRfqFile(PDF('x')) && F.checkRfqFile(PNG).type === 'image/png');
ok('files: an HTML page named .pdf is refused (the content decides)', 'error' in F.checkRfqFile(Buffer.from('<html><script>alert(1)</script></html>')));
const zip = (names) => Buffer.concat([Buffer.from([0x50, 0x4b, 0x03, 0x04]), Buffer.from(names.join(' '), 'latin1')]);
ok('files: an Excel workbook is accepted; a macro workbook or a Word file is refused', F.sniff(zip(['[Content_Types].xml', 'xl/workbook.xml'])) !== null && F.sniff(zip(['[Content_Types].xml', 'xl/workbook.xml', 'xl/vbaProject.bin'])) === null && F.sniff(zip(['[Content_Types].xml', 'word/document.xml'])) === null);
ok('files: over the limit is refused', F.checkRfqFile(Buffer.alloc(11), 10).code === 'file_too_large' && F.checkSupplierDocument(Buffer.concat([PDF('big'), Buffer.alloc(10 * 1024 * 1024)])).code === 'file_too_large');
ok('files: a supplier document may be PDF, JPEG or PNG only (no WebP, no Excel)', 'error' in F.checkSupplierDocument(Buffer.concat([Buffer.from('RIFF'), Buffer.alloc(4), Buffer.from('WEBP')])) && 'error' in F.checkSupplierDocument(zip(['[Content_Types].xml', 'xl/workbook.xml'])));
ok('files: neutral names ("RFQ-2026-0001-branding-artwork-2.pdf")', F.neutralName('RFQ-2026-0001', 'branding_artwork', 2, 'application/pdf') === 'RFQ-2026-0001-branding-artwork-2.pdf');

const mail = E.supplierInviteEmail({ to: 'x@example.com', supplier: 'ZZ Co', link: 'https://example.com/supplier-join#abc', days: 7 });
ok('invite email: English and Chinese, the link, 7 days, authenticator apps that work in China', mail.text.includes('https://example.com/supplier-join#abc') && mail.text.includes('7 days') && /Microsoft Authenticator/.test(mail.text) && /Authy/.test(mail.text) && /供应商平台/.test(mail.text) && !/Google Authenticator/.test(mail.text));
const msg = (l) => JSON.parse(fs.readFileSync(`src/i18n/messages/${l}.json`, 'utf8'));
const en = msg('en-CA'), zh = msg('zh-CN');
ok('two-step page text: names Microsoft Authenticator, Authy or any TOTP app, and warns Google Authenticator may not be available in China (EN and ZH)', /Microsoft Authenticator/.test(en.supplier.mfa.apps) && /Authy/.test(en.supplier.mfa.apps) && /TOTP/.test(en.supplier.mfa.apps) && /Google Authenticator may not/.test(en.supplier.mfa.apps) && /Microsoft Authenticator/.test(zh.supplier.mfa.apps) && /Google Authenticator 在中国可能无法安装/.test(zh.supplier.mfa.apps));
const flat = (o, p = '') => Object.entries(o).flatMap(([k, x]) => (x && typeof x === 'object' ? flat(x, `${p}${k}.`) : [`${p}${k}`]));
const enKeys = [...flat(en.supplier, 'supplier.'), ...flat(en.nda, 'nda.')], zhKeys = new Set([...flat(zh.supplier, 'supplier.'), ...flat(zh.nda, 'nda.')]);
const review = JSON.parse(fs.readFileSync('src/i18n/messages/zh-CN.review.json', 'utf8')).keys;
ok(`supplier text: all ${enKeys.length} English keys have a Chinese text, each marked for review`, enKeys.every((k) => zhKeys.has(k) && review[k]?.status));

// =====================================================================================================================
// Live, on the test project
// =====================================================================================================================
const h = hub('a');
const { a, call, scall } = h;
try {
  const adm = await h.mk('admin', { role: 'admin' });
  const A1 = await h.signIn(adm.email);
  const ru = await h.mk('rep', { role: 'rep' }); const rep = await h.repRow(ru);
  const cust = await h.customer(rep);
  const Rp = await h.signIn(ru.email), Cu = await h.signIn(cust.user.email);
  const sup = await h.supplier(A1.cookie, 'Factory One');

  // ---- Invitations ----------------------------------------------------------------------------------------------------
  const invEmail = h.email('inv');
  const inv = await call('POST', '/api/admin/supplier-invites', A1.cookie, { supplier_id: sup.id, email: invEmail });
  const link = new URL(inv.j.link ?? 'http://x/');
  const token = link.hash.slice(1);
  ok('invite: created (email in test mode, not sent)', inv.status === 201 && inv.j.email === 'dry_run', `${inv.status} ${inv.j.email}`);
  ok('invite: the link is /supplier-join with the code only after "#" (never in the path or the query)', link.pathname === '/supplier-join' && link.search === '' && /^[A-Za-z0-9_-]{40,}$/.test(token) && !link.pathname.includes(token));
  const { data: invRow } = await a.from('supplier_invites').select('*').eq('id', inv.j.invite?.id).single();
  ok('invite: only the hash of the code is stored', invRow.token_hash === sha(`supplier-invite:${token}`) && !JSON.stringify(invRow).includes(token));
  ok('invite: valid for 7 days', Math.abs(Date.parse(invRow.expires_at) - Date.parse(invRow.created_at) - 7 * 86_400_000) < 60_000);
  const invAudit = await h.auditRows('supplier_invite.create', inv.j.invite?.id);
  ok('invite: one audit row, without the code or the link', invAudit.length === 1 && !JSON.stringify(invAudit).includes(token));
  ok('invite: the code is never accepted in the address (GET is not a route)', (await call('GET', `/api/supplier/invite?token=${token}`, null)).status === 405);
  const ip1 = `zz-${h.t}-1`;
  const chk = await call('POST', '/api/supplier/invite', null, { action: 'check', token }, { ip: ip1 });
  ok('invite: the page checks the code (sent in the request body) and gets the email and company', chk.status === 200 && chk.j.email === invEmail && chk.j.supplier === sup.name);
  ok('invite: a short password is refused', (await call('POST', '/api/supplier/invite', null, { action: 'accept', token, password: 'short' }, { ip: ip1 })).j.code === 'password_too_short');
  const acc = await call('POST', '/api/supplier/invite', null, { action: 'accept', token, password: h.pw }, { ip: ip1 });
  ok('invite: accepted → a supplier login, pending approval', acc.status === 201);
  const { data: { users: all } } = await a.auth.admin.listUsers({ perPage: 1000 });
  const su = all.find((u) => u.email === invEmail);
  const { data: link1 } = await a.from('supplier_users').select('status, supplier_id, invite_id').eq('user_id', su?.id).maybeSingle();
  ok('invite: the login has the supplier role and is linked to this supplier, pending', su?.app_metadata?.role === 'supplier' && link1?.status === 'pending' && link1?.supplier_id === sup.id);
  ok('invite: single use (a second accept and a second check are refused)', (await call('POST', '/api/supplier/invite', null, { action: 'accept', token, password: h.pw }, { ip: ip1 })).j.code === 'invite_invalid' && (await call('POST', '/api/supplier/invite', null, { action: 'check', token }, { ip: ip1 })).j.code === 'invite_invalid');
  const accAudit = await h.auditRows('supplier_invite.accept', inv.j.invite?.id);
  ok('invite: the acceptance is audited as the supplier', accAudit.length === 1 && accAudit[0].actor_role === 'supplier' && accAudit[0].actor_user_id === su?.id);
  const inv2 = await call('POST', '/api/admin/supplier-invites', A1.cookie, { supplier_id: sup.id, email: h.email('inv2') });
  const rv = await call('DELETE', `/api/admin/supplier-invites/${inv2.j.invite.id}`, A1.cookie);
  ok('invite: a withdrawn invitation no longer works', rv.status === 200 && (await call('POST', '/api/supplier/invite', null, { action: 'check', token: new URL(inv2.j.link).hash.slice(1) }, { ip: ip1 })).j.code === 'invite_invalid');
  const inv3 = await call('POST', '/api/admin/supplier-invites', A1.cookie, { supplier_id: sup.id, email: h.email('inv3') });
  await a.from('supplier_invites').update({ created_at: new Date(Date.now() - 10 * 86_400_000).toISOString(), expires_at: new Date(Date.now() - 60_000).toISOString() }).eq('id', inv3.j.invite.id);
  ok('invite: an expired invitation no longer works', (await call('POST', '/api/supplier/invite', null, { action: 'check', token: new URL(inv3.j.link).hash.slice(1) }, { ip: ip1 })).j.code === 'invite_invalid');
  ok('invite: the database refuses an invitation valid for more than 14 days', Boolean((await a.from('supplier_invites').insert({ supplier_id: sup.id, email: h.email('inv-long'), token_hash: sha(`zz-${h.t}`), expires_at: new Date(Date.now() + 15 * 86_400_000).toISOString(), created_by: adm.id, created_by_email: adm.email })).error));
  // Rate limit: 10 wrong codes from one caller in 15 minutes, then refused even with a good code; another caller is not.
  const inv4 = await call('POST', '/api/admin/supplier-invites', A1.cookie, { supplier_id: sup.id, email: h.email('inv4') });
  const tok4 = new URL(inv4.j.link).hash.slice(1), ipRL = `zz-${h.t}-rl`;
  const wrong = [];
  for (let i = 0; i < 10; i++) wrong.push((await call('POST', '/api/supplier/invite', null, { action: 'check', token: `${'x'.repeat(40)}${i}` }, { ip: ipRL })).status);
  const blocked = await call('POST', '/api/supplier/invite', null, { action: 'check', token: tok4 }, { ip: ipRL });
  const other = await call('POST', '/api/supplier/invite', null, { action: 'check', token: tok4 }, { ip: `zz-${h.t}-2` });
  ok('invite: after 10 wrong codes the caller is refused for 15 minutes (429), even with a good code', wrong.every((s) => s === 404) && blocked.status === 429 && blocked.j.code === 'too_many_attempts', `${wrong.join(',')} → ${blocked.status}`);
  ok('invite: another caller is not affected', other.status === 200);
  const { data: attempts } = await a.from('supplier_access_attempts').select('key_hash').gte('at', h.started);
  ok('rate limits keep hashes only (no IP, no email, no code)', (attempts ?? []).length > 10 && (attempts ?? []).every((x) => /^[0-9a-f]{64}$/.test(x.key_hash)));

  // ---- Sign-in -----------------------------------------------------------------------------------------------------------
  const lockUser = await h.supplierLogin('lock', sup, adm);
  const lk = [];
  for (let i = 0; i < 5; i++) lk.push((await call('POST', '/api/supplier/login', null, { email: lockUser.email, password: 'Wrong-pass-123' }, { ip: `zz-${h.t}-lk${i}` })).status);
  const lkRight = await call('POST', '/api/supplier/login', null, { email: lockUser.email, password: h.pw }, { ip: `zz-${h.t}-lk9` });
  ok('sign-in: 5 wrong passwords for one email → that email is refused for 15 minutes, from any caller', lk.every((s) => s === 401) && lkRight.status === 429, `${lk.join(',')} → ${lkRight.status}`);
  const ipW = `zz-${h.t}-ipw`, ws = [];
  for (let i = 0; i < 20; i++) ws.push((await call('POST', '/api/supplier/login', null, { email: h.email(`nobody${i}`), password: 'Wrong-pass-123' }, { ip: ipW })).status);
  for (let i = 0; i < 20; i++) h.emails.add(h.email(`nobody${i}`));
  ok('sign-in: 20 wrong tries from one caller → that caller is refused (429)', ws.every((s) => s === 401) && (await call('POST', '/api/supplier/login', null, { email: invEmail, password: h.pw }, { ip: ipW })).status === 429);
  const custLogin = await call('POST', '/api/supplier/login', null, { email: cust.user.email, password: h.pw }, { ip: `zz-${h.t}-c` });
  const admLogin = await call('POST', '/api/supplier/login', null, { email: adm.email, password: h.pw }, { ip: `zz-${h.t}-c` });
  ok('sign-in: a customer or an admin is refused on the supplier sign-in (and signed out again)', custLogin.status === 403 && custLogin.j.code === 'not_supplier' && admLogin.status === 403 && !(custLogin.headers.get('set-cookie') ?? '').match(/sb-[^=]+-auth-token=[^;]{20,}/));
  ok('sign-in: that refusal ends only the session it made (the admin\'s and customer\'s other sessions keep working)', (await call('GET', '/api/admin/supplier-users', A1.cookie)).status === 200 && (await call('GET', '/api/portal/account', Cu.cookie)).status === 200);
  const good1 = await call('POST', '/api/supplier/login', null, { email: invEmail, password: h.pw }, { ip: `zz-${h.t}-g` });
  ok('sign-in: the right password → the two-step page next, with the session cookie', good1.status === 200 && good1.j.next === '/supplier-mfa' && /sb-.*-auth-token/.test(good1.headers.get('set-cookie') ?? ''));
  h.emails.add(invEmail); h.emails.add(lockUser.email);

  // ---- Two-step, approval ----------------------------------------------------------------------------------------------
  const S1pw = await h.supplierSignIn(invEmail, { two: false });
  ok('two-step: password only → refused on every supplier route (two_step_required)', (await Promise.all(['/api/supplier/me', '/api/supplier/nda', '/api/supplier/rfqs'].map((u) => call('GET', u, S1pw.cookie)))).every((r) => r.status === 401 && r.j.code === 'two_step_required'));
  const S1 = await h.supplierSignIn(invEmail);
  const me1 = await scall('s1', 'GET', '/api/supplier/me', S1.cookie);
  ok('approval: after two-step, a pending login is told it awaits approval; RFQs and the NDA are refused', me1.j.status === 'pending' && (await call('GET', '/api/supplier/rfqs', S1.cookie)).j.code === 'awaiting_approval' && (await call('GET', '/api/supplier/nda', S1.cookie)).j.code === 'awaiting_approval');
  const appr = await call('PATCH', `/api/admin/supplier-users/${su.id}`, A1.cookie, { action: 'approve' });
  const { data: link2 } = await a.from('supplier_users').select('status, approved_by, approved_by_email').eq('user_id', su.id).single();
  ok('approval: an admin approves; who and when are recorded; audited', appr.status === 200 && link2.status === 'approved' && link2.approved_by === adm.id && (await h.auditRows('supplier_user.approve', su.id)).length === 1);
  const list1 = await call('GET', '/api/admin/supplier-users', A1.cookie);
  ok('approval: the admin list shows the login with its two-step set up', list1.j.users?.find((x) => x.user_id === su.id)?.twoStep === true);

  // ---- NDA -------------------------------------------------------------------------------------------------------------
  const { data: pubBefore } = await a.from('nda_versions').select('id').not('published_at', 'is', null).limit(1);
  if (!pubBefore?.length) ok('NDA: none published yet → no RFQ access (nda_not_published)', (await call('GET', '/api/supplier/rfqs', S1.cookie)).j.code === 'nda_not_published');
  else console.log('SKIP NDA "none published" (a published NDA already exists on the test project)');
  const { data: top } = await a.from('nda_versions').select('version').order('version', { ascending: false }).limit(1);
  const ver = (top?.[0]?.version ?? 0) + 1;
  const ndaEn = await call('POST', '/api/admin/nda-versions', A1.cookie, { version: ver, language: 'en-CA', governs: true, title: `ZZ SH NDA ${h.t}`, body: 'ZZ SH placeholder agreement (English).', is_placeholder: true });
  const ndaZh = await call('POST', '/api/admin/nda-versions', A1.cookie, { version: ver, language: 'zh-CN', governs: false, title: `ZZ SH 保密协议 ${h.t}`, body: 'ZZ SH 占位协议（中文）。', is_placeholder: true });
  const twoGov = await call('POST', '/api/admin/nda-versions', A1.cookie, { version: ver, language: 'fr-CA', governs: true, title: `ZZ SH NDA fr ${h.t}`, body: 'x' });
  ok('NDA: texts per language; only one language governs a version', ndaEn.status === 201 && ndaZh.status === 201 && twoGov.status >= 400);
  const edit = await call('PATCH', `/api/admin/nda-versions/${ndaZh.j.nda.id}`, A1.cookie, { body: 'ZZ SH 占位协议（中文，已修改）。' });
  const pub = await call('POST', '/api/admin/nda-versions/publish', A1.cookie, { version: ver });
  ok('NDA: a draft can be edited, then published (audited)', edit.status === 200 && pub.status === 200 && (await h.auditRows('nda.publish')).length >= 1);
  const lockedEdit = await call('PATCH', `/api/admin/nda-versions/${ndaEn.j.nda.id}`, A1.cookie, { body: 'changed' });
  const lockedDel = await call('DELETE', `/api/admin/nda-versions/${ndaEn.j.nda.id}`, A1.cookie);
  const dbDel = await a.from('nda_versions').delete().eq('id', ndaEn.j.nda.id);
  ok('NDA: a published version is never edited or deleted (route, and the database itself)', lockedEdit.status === 409 && lockedDel.status === 409 && /nda_published/.test(dbDel.error?.message ?? ''));
  const draftNext = await call('POST', '/api/admin/nda-versions', A1.cookie, { version: ver + 1, language: 'en-CA', governs: true, title: `ZZ SH NDA draft ${h.t}`, body: 'draft' });
  ok('NDA: an unpublished version can be deleted', (await call('DELETE', `/api/admin/nda-versions/${draftNext.j.nda.id}`, A1.cookie)).status === 200);
  ok('NDA: not accepted → no RFQ list and no RFQ (nda_required)', (await call('GET', '/api/supplier/rfqs', S1.cookie)).j.code === 'nda_required' && (await call('GET', `/api/supplier/rfqs/${h.ids.suppliers[0]}`, S1.cookie)).j.code === 'nda_required');
  const nda1 = await scall('s1', 'GET', '/api/supplier/nda', S1.cookie);
  ok('NDA: the supplier sees both languages, which governs, and the placeholder flag', nda1.j.version === ver && nda1.j.texts?.length === 2 && nda1.j.texts.find((x) => x.language === 'en-CA')?.governs === true && nda1.j.texts.every((x) => x.isPlaceholder));
  ok('NDA: an old or unknown version id is refused', (await call('POST', '/api/supplier/nda/accept', S1.cookie, { nda_version_id: '00000000-0000-4000-8000-000000000000' })).j.code === 'nda_not_current');
  const zhText = nda1.j.texts.find((x) => x.language === 'zh-CN');
  const accept = await call('POST', '/api/supplier/nda/accept', S1.cookie, { nda_version_id: zhText.id, company_name: 'ZZ SH Test Supplier', representative_name: 'ZZ Test Representative', agreed: true, authority_confirmed: true, page_language: 'zh-CN' });
  const { data: accRows } = await a.from('nda_acceptances').select('version, language_shown, supplier_id').eq('user_id', su.id);
  ok('NDA: accepted with the language shown recorded (zh-CN), then RFQs open', accept.status === 201 && accRows?.length === 1 && accRows[0].language_shown === 'zh-CN' && accRows[0].supplier_id === sup.id && (await call('GET', '/api/supplier/rfqs', S1.cookie)).status === 200);
  const accA = await h.auditRows('nda.accept');
  ok('NDA: the acceptance is audited (who, supplier, version, language shown, time)', accA.some((x) => x.actor_user_id === su.id && x.after?.language_shown === 'zh-CN' && x.after?.nda_version === ver && x.after?.accepted_at));
  // Even the server key has no right to change or delete them (42501); the append-only trigger behind that is proven by the
  // SQL after-check 8d.
  const refused = (r) => r.error?.code === '42501' || /append_only/.test(r.error?.message ?? '');
  ok('NDA: acceptances are never changed or deleted (the database refuses even the server key)', refused(await a.from('nda_acceptances').delete().eq('user_id', su.id)) && refused(await a.from('nda_acceptances').update({ language_shown: 'en-CA' }).eq('user_id', su.id)) && (await a.from('nda_acceptances').select('id').eq('user_id', su.id)).data?.length === 1);
  await call('POST', '/api/admin/nda-versions', A1.cookie, { version: ver + 1, language: 'en-CA', governs: true, title: `ZZ SH NDA v2 ${h.t}`, body: 'ZZ SH placeholder agreement, version 2.' });
  await call('POST', '/api/admin/nda-versions/publish', A1.cookie, { version: ver + 1 });
  ok('NDA: a new published version is asked for again', (await call('GET', '/api/supplier/rfqs', S1.cookie)).j.code === 'nda_required');
  await h.acceptNda(S1.cookie, 's1');
  ok('NDA: accepting the new version opens RFQs again (two acceptances kept)', (await call('GET', '/api/supplier/rfqs', S1.cookie)).status === 200 && (await a.from('nda_acceptances').select('id').eq('user_id', su.id)).data?.length === 2);

  // ---- Suspension, deletion, switched-off supplier ---------------------------------------------------------------------
  await call('PATCH', `/api/admin/supplier-users/${su.id}`, A1.cookie, { action: 'suspend' });
  ok('suspend: a suspended login is refused at once', (await call('GET', '/api/supplier/rfqs', S1.cookie)).j.code === 'suspended' && (await call('GET', '/api/supplier/me', S1.cookie)).j.status === 'suspended');
  const delApproved = await call('DELETE', `/api/admin/supplier-users/${su.id}`, A1.cookie);
  const dbDelU = await a.from('supplier_users').delete().eq('user_id', su.id);
  ok('delete: an approved or suspended login is never deleted (route 409; database refuses)', delApproved.status === 409 && /supplier_user_not_pending/.test(dbDelU.error?.message ?? ''));
  ok('delete: a login never goes back to pending (database)', /supplier_user_back_to_pending/.test((await a.from('supplier_users').update({ status: 'pending' }).eq('user_id', su.id)).error?.message ?? ''));
  await call('PATCH', `/api/admin/supplier-users/${su.id}`, A1.cookie, { action: 'reactivate' });
  ok('reactivate: access is back', (await call('GET', '/api/supplier/rfqs', S1.cookie)).status === 200);
  const pend = await h.supplierLogin('pend', sup, adm, 'pending');
  const delP = await call('DELETE', `/api/admin/supplier-users/${pend.id}`, A1.cookie);
  ok('delete: a pending login can be deleted (the login itself is removed; audited)', delP.status === 200 && !(await a.auth.admin.getUserById(pend.id)).data?.user && (await h.auditRows('supplier_user.delete', pend.id)).length === 1);
  await a.from('suppliers').update({ active: false }).eq('id', sup.id);
  ok('a switched-off supplier is refused', (await call('GET', '/api/supplier/rfqs', S1.cookie)).j.code === 'supplier_inactive');
  ok('a switched-off supplier gets no new invitation', (await call('POST', '/api/admin/supplier-invites', A1.cookie, { supplier_id: sup.id, email: h.email('inv5') })).status === 409);
  await a.from('suppliers').update({ active: true }).eq('id', sup.id);

  // ---- The database and storage, with the supplier's own session --------------------------------------------------------
  const denied = [];
  for (const tb of HUB_TABLES) { const r = await S1.sb.from(tb).select('*').limit(1); if (!r.error || r.error.code !== '42501') denied.push(`${tb}:${r.error?.code ?? 'allowed'}`); }
  ok(`database: the supplier's own session is refused on all ${HUB_TABLES.length} Supplier Hub tables (permission denied)`, denied.length === 0, denied.join(' '));
  const ins = await S1.sb.from('bid_revisions').insert({ bid_id: '00000000-0000-4000-8000-000000000000', revision: 1 });
  ok('database: a supplier cannot write a bid directly', ins.error?.code === '42501');
  const lists = await Promise.all(['rfq-files', 'supplier-documents'].map((b) => S1.sb.storage.from(b).list('', { limit: 10 })));
  ok('storage: the supplier\'s session lists nothing in either private bucket', lists.every((l) => (l.data ?? []).length === 0));

  // ---- Customers, reps and admins on the supplier routes ------------------------------------------------------------------
  const Z = '00000000-0000-4000-8000-000000000000';
  const supRoutes = [['GET', '/api/supplier/me'], ['GET', '/api/supplier/nda'], ['POST', '/api/supplier/nda/accept'], ['GET', '/api/supplier/rfqs'], ['GET', `/api/supplier/rfqs/${Z}`], ['POST', `/api/supplier/rfqs/${Z}/bid`],
    ['POST', `/api/supplier/rfqs/${Z}/bid/documents/upload-url`], ['POST', `/api/supplier/rfqs/${Z}/bid/documents`], ['GET', `/api/supplier/rfqs/${Z}/bid/documents/${Z}`], ['GET', `/api/supplier/rfqs/${Z}/files/${Z}`]];
  for (const [who, ck] of [['customer', Cu.cookie], ['rep', Rp.cookie], ['admin', A1.cookie], ['signed-out visitor', null]]) {
    const st = await Promise.all(supRoutes.map(([m, u]) => call(m, u, ck, m === 'GET' ? undefined : {})));
    const want = ck ? 'not_supplier' : 'signed_out';
    ok(`cross-role: a ${who} is refused on all ${supRoutes.length} supplier routes (${want})`, st.every((r) => (r.status === 401 || r.status === 403) && r.j.code === want), st.map((r) => r.status).join(','));
  }

  // ---- No secret in this run's audit rows ---------------------------------------------------------------------------------
  const mine = (await a.from('audit_log').select('*').gte('at', h.started).in('actor_user_id', [adm.id, su.id])).data ?? [];
  const secrets = [token, tok4, h.pw, (await A1.sb.auth.getSession()).data.session?.access_token].filter(Boolean);
  ok(`no invite code, password or session token in this run's ${mine.length} audit rows`, mine.length > 8 && !mine.some((x) => secrets.some((s) => JSON.stringify(x).includes(s))));
} catch (e) {
  ok('the supplier-hub test ran to the end', false, e instanceof Error ? e.stack?.split('\n').slice(0, 3).join(' | ') : String(e));
} finally {
  await h.cleanup();
}
