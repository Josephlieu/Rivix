// e2e-time-limit: 12 min
// Deal Room, phases 1 and 2 (2026-12-01, approved). TEST PROJECT ONLY; made-up prices only (no real price anywhere).
//   Offline: the rules and build checks; the estimate exactly (tiers, terms added or compounded, the cap, options,
//     promises, rounding once at the unit price, the range); a line NEVER below its family's minimum; clamping happens
//     only for families the floor warning lists, and only when the discount passes that family's room (exhaustive over
//     every tier edge and term); no warning = no clamping anywhere; the public estimate carries nothing about the minimum.
//   Live (production build on the test project): the live switch; price list and rules versions (approved at once, or
//     pending for a SECOND admin, never self-approved, never changed or deleted once approved; every other admin
//     alerted; audited); floor warnings through the API; industries and their order (an industry with no visible family
//     is hidden); the customer catalogue ("from" price or "Price on quote", badges only when backed); the estimate through
//     the API equals the offline one; bad builds refused; "Send this build" (privacy line, unticked opt-in, consent proof
//     with the IP only when ticked), the request reaches the customer's rep (or every admin without a rep), the rep and
//     admin see the build, another rep or customer does not; consent proof is append-only; "Add to my quote cart";
//     a leak scan of every customer and rep response (no minimum price, supplier, cost, margin or cap); refusals for
//     visitors, reps, suppliers and password-only admins. Then the page in headless Chrome, in English and French.
//   node --experimental-strip-types --no-warnings --import ./scripts/e2e/ts-resolve.mjs scripts/e2e/deal-room.test.mjs
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { setTimeout as sleep } from 'timers/promises';
import { hub, ok, BASE } from './supplier-hub-lib.mjs';

const E = await import('../../src/lib/deal-room/estimate.ts');
const R = {
  basis: 'people', tiers: [{ min: 50, pct: '3' }, { min: 250, pct: '6' }, { min: 1000, pct: '10' }], terms: { one_time: '0', annual: '2', multi_year: '4' }, combine: 'add', max_combined_pct: '12',
  options: { embroidery_per_logo_unit: '3.50', max_logos: 2, name_tag_unit: '1.50', fit_kit_flat: '150.00' },
  promises: { free_embroidery_min_units: 2000, free_shipping: { provinces: ['ON', 'BC'], min_total: '5000.00' } }, range: { low_pct: '5', high_pct: '10' },
};
const ID = { F1: '11111111-1111-4111-8111-111111111111', F2: '22222222-2222-4222-8222-222222222222', F3: '33333333-3333-4333-8333-333333333333' };
const PRICES = new Map([[ID.F1, { family_id: ID.F1, currency: 'CAD', from_price: '18.40', min_price: '15.00' }], [ID.F2, { family_id: ID.F2, currency: 'CAD', from_price: '42.00', min_price: '39.50' }]]);
const prog = (o = {}) => ({ province: null, sites: 1, term: 'one_time', timeline: null, logos: 0, name_tags: false, colour: null, fit_kit: false, ...o });
const build = (headcount, lines, p = {}) => ({ industry_key: null, headcount, lines: lines.map(([f, n]) => ({ family_id: ID[f], per_person: n })), program: prog(p) });

// ===================================================================================================================
// Offline
// ===================================================================================================================
const DICT = await import('../../src/i18n/dictionaries.ts');
{
  const staff = DICT.clientMessagesFor('en-CA', 'staff'), pub = DICT.clientMessagesFor('en-CA', 'public'), cust = DICT.clientMessagesFor('fr-CA', 'customer');
  const has = (m, g) => Object.keys(m).some((k) => k.startsWith(`${g}.`));
  ok('wording by side: rep and admin pages get no Supplier Hub, Deal Room or account wording; the root layout only the public groups; the portal the Deal Room in French',
    !has(staff, 'supplier') && !has(staff, 'nda') && !has(staff, 'dealRoom') && !has(staff, 'account') && has(staff, 'staff') && has(staff, 'catalog')
    && !has(pub, 'supplier') && !has(pub, 'portal') && !has(pub, 'dealRoom') && has(pub, 'login') && has(cust, 'dealRoom') && !has(cust, 'supplier') && !has(cust, 'email'));
}
const chk = E.checkRules(R);
ok('rules: a valid set passes and is kept as given (provinces sorted)', 'rules' in chk && chk.rules.promises.free_shipping.provinces.join() === 'BC,ON');
const bad = E.checkRules({ ...R, tiers: [{ min: 100, pct: '5' }, { min: 50, pct: '3' }], max_combined_pct: '70', range: { low_pct: '5', high_pct: '200' }, promises: { free_embroidery_min_units: null, free_shipping: { provinces: ['XX'], min_total: '1' } } });
ok('rules: thresholds that go down, a cap over 60%, a range over 100%, an unknown province are refused (each named)', 'errors' in bad && ['thresholds must go up', 'cap', 'Likely range', 'provinces'].every((w) => bad.errors.some((e) => e.includes(w))));
ok('rules: a bigger tier giving a smaller discount is refused; a float percent is refused', 'errors' in E.checkRules({ ...R, tiers: [{ min: 50, pct: '6' }, { min: 100, pct: '3' }] }) && 'errors' in E.checkRules({ ...R, max_combined_pct: 12 }));
const b0 = E.checkBuild({ headcount: 0, lines: [{ family_id: ID.F1, per_person: 1 }, { family_id: ID.F1, per_person: 1 }, { family_id: ID.F2, per_person: 51 }], program: { province: 'XX', logos: 3 } }, 2);
ok('build: headcount 0, a product twice, 51 per person, an unknown province and too many logos are refused', 'errors' in b0 && b0.errors.length >= 5);
ok('build: a valid build is cleaned (defaults for the program, unknown keys dropped)', (() => { const x = E.checkBuild({ headcount: 300, lines: [{ family_id: ID.F1, per_person: 3, price: '0.01' }], program: { term: 'annual', min_price: '0' } }); return 'build' in x && x.build.program.sites === 1 && x.build.program.term === 'annual' && !('price' in x.build.lines[0]) && !('min_price' in x.build.program); })());

let e = E.estimate(build(300, [['F1', 3], ['F2', 1], ['F3', 1]], { term: 'annual', logos: 2, name_tags: true, fit_kit: true, province: 'ON' }), chk.rules, PRICES, 'CAD');
const L = (f) => e.lines.find((l) => l.family_id === ID[f]);
ok('scenario A: 300 people reach the 6% tier, annual adds 2% (8%, under the 12% cap); the next tier (10%) needs 700 more people', e.discount.combined_pct === '8' && e.tier.current.min === 250 && e.tier.next.min === 1000 && e.tier.next.more_needed === 700 && e.discount.capped === false);
ok('scenario A: F1 18.40 less 8% = 16.928, rounded once to 16.93; 900 units = 15,237.00', L('F1').unit_price === '16.93' && L('F1').units === 900 && L('F1').line_total === '15237.00' && !L('F1').clamped);
ok('scenario A: F2 42.00 less 8% = 38.64 would be under its minimum 39.50: the minimum is used (clamped), 300 units = 11,850.00', L('F2').unit_price === '39.50' && L('F2').line_total === '11850.00' && L('F2').clamped === true);
ok('scenario A: F3 has no approved price: "Price on quote", outside the total', L('F3').price_on_quote && L('F3').unit_price === null && e.priced_lines === 2);
ok('scenario A: options on the 1,200 priced units: embroidery 2 x 3.50 = 8,400.00; name tags 1,800.00; fit kit 150.00; total 37,437.00', e.options.embroidery.charge === '8400.00' && e.options.name_tags.charge === '1800.00' && e.options.fit_kit.charge === '150.00' && e.subtotal === '27087.00' && e.total === '37437.00');
ok('scenario A: range: total less 5% (35,565.15) would be under units x minimum + options (35,700.00), so 35,700.00; high 41,180.70', e.range.low === '35700.00' && e.range.high === '41180.70');
ok('scenario A: free shipping to Ontario (a promise: ON and BC from 5,000.00); free embroidery not yet (1,500 units < 2,000)', e.shipping === 'free' && e.promises.some((p) => p.kind === 'free_shipping' && p.province === 'ON') && !e.options.embroidery.free);
e = E.estimate(build(300, [['F1', 3]]), chk.rules, PRICES, 'CAD');
ok('scenario B: 300 people, one-time: 6%; 18.40 -> 17.296 -> 17.30; 15,570.00 (range 14,791.50 to 17,127.00); shipping quoted separately', e.lines[0].unit_price === '17.30' && e.total === '15570.00' && e.range.low === '14791.50' && e.range.high === '17127.00' && e.shipping === 'quoted_separately');
e = E.estimate(build(1000, [['F1', 2]], { term: 'multi_year', logos: 1, province: 'QC' }), { ...chk.rules, combine: 'compound' }, PRICES, 'CAD');
ok('scenario C: compounded 10% and 4% = 13.6%, capped at 12%: 16.19 x 2,000 = 32,380.00; free embroidery from 2,000 units; Quebec gets no free shipping', e.discount.combined_pct === '12' && e.discount.capped === true && e.lines[0].unit_price === '16.19' && e.total === '32380.00' && e.options.embroidery.free && e.options.embroidery.charge === '0.00' && e.shipping === 'quoted_separately');
e = E.estimate(build(700, [['F1', 3]], { logos: 2, province: 'BC' }), chk.rules, PRICES, 'CAD');
ok('scenario D: 2,100 units: free embroidery (2 logos, no charge) and free shipping to BC; 36,330.00', e.total === '36330.00' && e.options.embroidery.free && e.shipping === 'free');
ok('currency: a price list in another currency is not used (price on quote; never converted)', E.estimate(build(300, [['F1', 1]]), chk.rules, PRICES, 'USD').lines[0].price_on_quote);

// The floor: never below the minimum; clamping only where the warning says, only past the family's room.
const heads = [1, 10, 49, 50, 51, 249, 250, 251, 999, 1000, 1001, 2000, 100000];
const warn = E.floorWarnings(chk.rules, [...PRICES.values()]);
ok('floor warning: with a 12% cap, F2 (room 5.95%: 42.00 -> 36.96 < 39.50) is listed; F1 (room 18.48%) is not', warn.length === 1 && warn[0].family_id === ID.F2 && warn[0].kind === 'reaches_minimum' && warn[0].lowest_unit === '36.96' && warn[0].room_pct === '5.95');
let never = true, onlyPastRoom = true, neverUnder = true;
for (const combine of ['add', 'compound']) for (const h of heads) for (const term of E.TERMS) {
  const x = E.estimate(build(h, [['F1', 1], ['F2', 1]], { term }), { ...chk.rules, combine }, PRICES, 'CAD');
  const d = Number(x.discount.combined_pct) / 100;
  for (const l of x.lines) {
    const p = PRICES.get(l.family_id);
    if (Number(l.unit_price) < Number(p.min_price)) neverUnder = false;
    if (l.family_id === ID.F1 && l.clamped) never = false;
    if (l.family_id === ID.F2 && l.clamped !== (d > 1 - 39.5 / 42)) onlyPastRoom = false;
  }
}
ok(`floor: no line is ever below its minimum (${heads.length} headcounts x 3 terms x added/compounded)`, neverUnder);
ok('floor: the family the warning does not list (F1) is never clamped, whatever the tier and term', never);
ok('floor: the listed family (F2) is clamped exactly when the combined discount passes its room (1 - 39.50/42.00)', onlyPastRoom);
const R5 = { ...chk.rules, max_combined_pct: '5', range: { low_pct: '0', high_pct: '10' } }; // a 5% range bottom alone would show F2's floor (warned below)
let none = true;
for (const h of heads) for (const term of E.TERMS) if (E.estimate(build(h, [['F1', 1], ['F2', 1]], { term }), R5, PRICES, 'CAD').lines.some((l) => l.clamped)) none = false;
ok('floor: with a 5% cap (and no range bottom) there is no warning, and no line is clamped anywhere', E.floorWarnings(R5, [...PRICES.values()]).length === 0 && none);
ok('floor warning: a range bottom that would go under the minimum is listed too (5% cap, 5% range bottom: 39.90 -> 37.91 < 39.50)', E.floorWarnings({ ...R5, range: { low_pct: '5', high_pct: '10' } }, [...PRICES.values()]).some((w) => w.family_id === ID.F2 && w.kind === 'range_shows_minimum'));
const pub = E.publicEstimate(E.estimate(build(300, [['F1', 3], ['F2', 1]], { term: 'annual' }), chk.rules, PRICES, 'CAD'));
const pubText = JSON.stringify(pub);
ok('the public estimate has no clamped flag, no "capped" and no minimum price', !/clamped|capped|min_price|"15\.00"/.test(pubText));

// The SQL files (local only): the test-only cleanup (120) never reaches a launch file; the rollback (119) refuses real records.
{
  const DEL = 'audit-docs/deliverables', T120 = `${DEL}/test-project/120-deal-room-test-cleanup.sql`, T119 = `${DEL}/test-project/119-deal-room-rollback.sql`;
  if (!fs.existsSync(T120) || !fs.existsSync(T119)) console.log('SKIP', 'the SQL files are local only (audit-docs)');
  else {
    const golive = fs.readdirSync(DEL).filter((f) => /^golive-.*-development\.sql$/.test(f));
    const named = golive.filter((f) => fs.readFileSync(`${DEL}/${f}`, 'utf8').includes('delete_test_deal_room_data'));
    const creates = golive.filter((f) => /create\s+(or\s+replace\s+)?function\s+public\.delete_test_/i.test(fs.readFileSync(`${DEL}/${f}`, 'utf8')));
    ok(`no launch file (golive-*-development.sql, ${golive.length} files) contains the Deal Room test-only cleanup (120), and none creates any delete_test_ function`, golive.length > 0 && named.length === 0 && creates.length === 0, [...named, ...creates].join(', '));
    const t = fs.readFileSync(T120, 'utf8');
    ok('120 is guarded to the test project, says TEST PROJECT ONLY, is callable by the server key only and deletes only ZZ rows',
      /select \(:'USER' = 'postgres\.unccpzsmhatsjaoowtxs'\)/.test(t) && /TEST PROJECT ONLY/.test(t) && /revoke all on function public\.delete_test_deal_room_data\([^)]*\) from public, anon, authenticated;/.test(t)
      && /grant execute on function public\.delete_test_deal_room_data\([^)]*\) to service_role;/.test(t) && /code like 'ZZ-%'/.test(t) && /company_name like 'ZZ %'/.test(t) && /note like 'ZZ %'/.test(t) && /key like 'zz-%'/.test(t));
    const r = fs.readFileSync(T119, 'utf8');
    ok('119 refuses when a deal_room request or a build of a real (not ZZ) customer exists, or any price list, rule version or consent; checked before and inside the transaction',
      /r\.kind = 'deal_room' and c\.company_name not like 'ZZ %'/.test(r) && /from public\.deal_builds b join public\.customers c on c\.id = b\.customer_id where c\.company_name not like 'ZZ %'/.test(r)
      && /from public\.deal_price_lists/.test(r) && /from public\.deal_marketing_consents/.test(r) && (r.match(/from deal_rollback_blockers where n > 0/g) ?? []).length === 2 && /select \(:'USER' = 'postgres\.unccpzsmhatsjaoowtxs'\)/.test(r));
  }
}

// ===================================================================================================================
// Live
// ===================================================================================================================
const h = hub('r');
const { a, call } = h;
const auditWarnings = [];
{ const raw = h.call; h.call = async (...args) => { const res = await raw(...args); if (res.j?.auditWarning) auditWarnings.push(`${args[0]} ${args[1]}`); return res; }; }
const seen = []; // every customer and rep response, for the leak scan
const watch = (who, res) => { seen.push({ who, text: res.text }); return res; };
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DB_HOST = new URL(h.U).host;
const ALLOWED = new Set([new URL(BASE).host, DB_HOST]);
class CDP {
  constructor(url) { this.ws = new WebSocket(url); this.n = 0; this.wait = new Map(); this.on = []; this.ws.onmessage = (ev) => { const m = JSON.parse(String(ev.data)); if (m.id) { const w = this.wait.get(m.id); this.wait.delete(m.id); if (m.error) w?.no(new Error(m.error.message)); else w?.yes(m.result); } else this.on.forEach((f) => f(m)); }; }
  open() { return new Promise((yes, no) => { this.ws.onopen = yes; this.ws.onerror = no; }); }
  send(method, params = {}) { const id = ++this.n; this.ws.send(JSON.stringify({ id, method, params })); return new Promise((yes, no) => this.wait.set(id, { yes, no })); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.value; }
}
const tag = String(h.t).slice(-5);
const ids = { families: [], products: [], standards: [], rules: [], industries: [] };
let settingsBefore = null, chrome = null, profile = null;
try {
  const { data: sb } = await a.from('deal_room_settings').select('live, second_approval').eq('id', 1).single(); settingsBefore = sb;
  const admA = await h.mk('adminA', { role: 'admin' }), admB = await h.mk('adminB', { role: 'admin' }), admP = await h.mk('adminP', { role: 'admin' });
  const A1 = await h.signIn(admA.email), B1 = await h.signIn(admB.email);
  await h.signIn(admP.email); const Ppw = await h.signIn(admP.email, { two: false });
  const ru = await h.mk('rep', { role: 'rep' }); const repRow = await h.repRow(ru); const Rp = await h.signIn(ru.email, { two: false });
  const ru2 = await h.mk('rep2', { role: 'rep' }); await h.repRow(ru2); const Rp2 = await h.signIn(ru2.email, { two: false });
  const cust = await h.customer(repRow); const Cu = await h.signIn(cust.user.email, { two: false });
  const cu2 = await h.mk('cust2');
  const { data: c2row, error: c2err } = await a.from('customers').insert({ user_id: cu2.id, company_name: `ZZ SH Second Outfitters ${h.t}`, contact_email: cu2.email, customer_code: '', rep_id: null }).select('id, company_name, customer_code').single();
  if (c2err) throw c2err; h.ids.customers.push(c2row.id);
  const cust2 = { user: cu2, row: c2row }; const Cu2 = await h.signIn(cu2.email, { two: false });
  const supRec = await h.supplier(A1.cookie, 'Deal Room'); const sl = await h.supplierLogin('sup', supRec, admA); const Su = await h.supplierSignIn(sl.email);

  // ---- Families (made-up), one backed standard and one unbacked --------------------------------------------------------
  const fam = async (n, name, visible = true) => { const { data, error } = await a.from('product_families').insert({ code: `ZZ-DR${tag}-${n}`, name: `ZZ DR ${name} ${tag}`, category: 'workwear', visible_to_customers: visible, active: true, typical_sizes: ['S', 'M', 'L'] }).select('id, code').single(); if (error) throw error; ids.families.push(data.id); return data; };
  const F1 = await fam(1, 'Work shirt'), F2 = await fam(2, 'Hi-vis vest'), F3 = await fam(3, 'Coverall'), FH = await fam(4, 'Hidden', false);
  const std = async (n) => { const d = (await a.from('standards').insert({ designation: `ZZ DR ${n} ${tag}`, standard: n, edition: '2016', checked: true, checked_on: '2026-11-20', checked_by_email: 'zz' }).select('id, designation').single()).data; ids.standards.push(d.id); return d; };
  const sOk = await std('OK'), sDecl = await std('DECL');
  const P1 = (await a.from('products').insert({ name: `ZZ DR Product ${tag}`, sourcing: 'made_to_spec', category: 'workwear', family_id: F1.id }).select('id').single()).data; ids.products.push(P1.id);
  for (const s of [sOk, sDecl]) await a.from('product_compliance').insert({ product_id: P1.id, standard_id: s.id });
  const certRow = (sid, o = {}) => ({ product_id: P1.id, standard_id: sid, file_path: `zz-dr/${tag}/${sid}`, file_name: 'x.pdf', file_size: 1, mime_type: 'application/pdf', file_sha256: 'a'.repeat(64), document_type: 'third_party_certificate', issuing_body: 'ZZ Lab', expires_on: '2030-12-31', status: 'verified', verified_by: admA.id, verified_by_email: 'zz', verified_at: new Date().toISOString(), ...o });
  const cr = await a.from('certificates').insert([certRow(sOk.id), certRow(sDecl.id, { document_type: 'manufacturer_declaration' })]);
  for (const s of [sOk, sDecl]) await a.from('family_standards').insert({ family_id: F1.id, standard_id: s.id });
  ok('setup: 4 made-up families (1 hidden), one backed and one unbacked standard on F1', !cr.error, cr.error?.message);

  // ---- Who may use it --------------------------------------------------------------------------------------------------
  const adminRoutes = [['GET', '/api/admin/deal-room/settings'], ['PATCH', '/api/admin/deal-room/settings', { live: true }], ['GET', '/api/admin/deal-room/price-lists'], ['POST', '/api/admin/deal-room/rules', { rules: R, note: 'x' }], ['GET', '/api/admin/deal-room/industries']];
  const refused = [];
  for (const [label, ck] of [['visitor', null], ['customer', Cu.cookie], ['rep', Rp.cookie], ['supplier', Su.cookie], ['password-only admin', Ppw.cookie]]) for (const [m, u, b] of adminRoutes) { const r = await call(m, u, ck, b); if (r.status !== 401 && r.status !== 403) refused.push(`${label} ${m} ${u}: ${r.status}`); }
  for (const [label, ck] of [['visitor', null], ['rep', Rp.cookie], ['supplier', Su.cookie], ['admin', A1.cookie]]) for (const [m, u, b] of [['GET', '/api/deal-room'], ['PUT', '/api/deal-room', build(10, [])], ['POST', '/api/deal-room/send', {}]]) { const r = await call(m, u, ck, b); if (r.status !== 401 && r.status !== 403) refused.push(`${label} ${m} ${u}: ${r.status}`); }
  ok('admin routes refused for a visitor, customer, rep, supplier and password-only admin; customer routes for everyone but customers', refused.length === 0, refused.slice(0, 3).join('; '));
  await call('PATCH', '/api/admin/deal-room/settings', A1.cookie, { live: false, second_approval: false });
  const off = watch('customer', await call('GET', '/api/deal-room', Cu.cookie));
  const portalOff = await (await fetch(`${BASE}/portal`, { headers: { Cookie: Cu.cookie } })).text();
  ok('switched off: the Deal Room answers "not open yet" and the portal has no Deal Room link', off.status === 404 && off.j.code === 'not_live' && !portalOff.includes('/portal/deal-room'));

  // ---- Versions -------------------------------------------------------------------------------------------------------
  const price = (ck, f, from, min) => call('POST', '/api/admin/deal-room/price-lists', ck, { family_id: f.id, currency: 'CAD', from_price: from, min_price: min, note: 'ZZ made-up test price' });
  let x = await price(A1.cookie, F1, '18.40', '15.00');
  ok('a price list version saved by one admin is approved at once (switch off), audited', x.status === 201 && x.j.price_list.status === 'approved' && x.j.price_list.version === 1);
  const { data: alertsB } = await a.from('notifications').select('title').eq('recipient_user_id', admB.id).eq('kind', 'deal_room');
  const { data: alertsA } = await a.from('notifications').select('title').eq('recipient_user_id', admA.id).eq('kind', 'deal_room');
  ok('every OTHER admin gets an in-app alert for the new version (not the admin who saved it)', (alertsB ?? []).some((n) => n.title.includes(F1.code)) && !(alertsA ?? []).some((n) => n.title.includes(F1.code)));
  x = await price(A1.cookie, F2, '42.00', '43.00');
  const xf = await call('POST', '/api/admin/deal-room/price-lists', A1.cookie, { family_id: F2.id, from_price: 42, min_price: '39.50' });
  ok('refused: a minimum above the "from" price; a price given as a number (not text)', x.status === 400 && xf.status === 400);
  await call('PATCH', '/api/admin/deal-room/settings', A1.cookie, { second_approval: true });
  x = await price(B1.cookie, F2, '42.00', '39.50');
  const self = await call('POST', `/api/admin/deal-room/price-lists/${x.j.price_list?.id}/approve`, B1.cookie, {});
  const other = await call('POST', `/api/admin/deal-room/price-lists/${x.j.price_list?.id}/approve`, A1.cookie, {});
  ok('with "second admin approves" on: a new version waits; its author cannot approve it (403); another admin can', x.j.price_list?.status === 'pending' && self.status === 403 && other.status === 200 && other.j.price_list.status === 'approved' && other.j.price_list.approved_by_email === admA.email.toLowerCase());
  await call('PATCH', '/api/admin/deal-room/settings', A1.cookie, { second_approval: false });
  const pl1 = (await a.from('deal_price_lists').select('id').eq('family_id', F1.id).single()).data;
  const u1 = await a.from('deal_price_lists').update({ min_price: 1 }).eq('id', pl1.id), d1 = await a.from('deal_price_lists').delete().eq('id', pl1.id);
  const lockedErr = (r) => r.error?.code === '42501' || /deal_version_locked/.test(r.error?.message ?? '');
  ok('an approved price list is never changed or deleted (even with the server key)', lockedErr(u1) && lockedErr(d1) && (await a.from('deal_price_lists').select('min_price::text').eq('id', pl1.id).single()).data.min_price.startsWith('15'));
  x = await call('POST', '/api/admin/deal-room/rules', A1.cookie, { rules: R, note: 'ZZ made-up test rules' });
  if (x.j.rules?.id) ids.rules.push(x.j.rules.id);
  ok('rules saved (approved), with the floor warning for F2 named', x.status === 201 && x.j.rules.status === 'approved' && x.j.warnings.length === 1 && x.j.warnings[0].family_id === F2.id && x.j.warnings[0].family.includes(F2.code), JSON.stringify(x.j.warnings));
  const xr = await call('POST', '/api/admin/deal-room/rules', A1.cookie, { rules: { ...R, max_combined_pct: '99' }, note: 'ZZ bad' });
  ok('rules: an invalid set and a missing reason are refused', xr.status === 400 && (await call('POST', '/api/admin/deal-room/rules', A1.cookie, { rules: R, note: '' })).status === 400);
  const gw = await call('GET', '/api/admin/deal-room/price-lists', A1.cookie);
  ok('the price lists page shows the same floor warning', gw.j.warnings?.some((w) => w.family_id === F2.id));

  // ---- Industries -------------------------------------------------------------------------------------------------------
  const ik = `zz-${tag}`, ie = `zz-${tag}-empty`; ids.industries.push(ik, ie);
  await call('POST', '/api/admin/deal-room/industries', A1.cookie, { key: ik, name_en: 'ZZ Greenhouse', name_fr: 'ZZ Serres', sort: 1 });
  await call('POST', '/api/admin/deal-room/industries', A1.cookie, { key: ie, name_en: 'ZZ Empty', name_fr: 'ZZ Vide', sort: 2 });
  x = await call('PUT', `/api/admin/deal-room/industries/${ik}`, A1.cookie, { family_ids: [F2.id, F1.id, F3.id] });
  await call('PUT', `/api/admin/deal-room/industries/${ie}`, A1.cookie, { family_ids: [FH.id] });
  ok('industries: added, and the family order set (audited)', x.status === 200);

  // ---- The customer ---------------------------------------------------------------------------------------------------
  await call('PATCH', '/api/admin/deal-room/settings', A1.cookie, { live: true });
  const g = watch('customer', await call('GET', '/api/deal-room', Cu.cookie));
  const cf = (f) => g.j.catalog?.families.find((y) => y.id === f.id);
  ok('live: the industry with visible families is shown; the one with only a hidden family is not', g.status === 200 && g.j.catalog.industries.some((i) => i.key === ik && i.name === 'ZZ Greenhouse') && !g.j.catalog.industries.some((i) => i.key === ie));
  ok('catalogue: "from" prices 18.40 and 42.00; F3 without a price shows "Price on quote" (null); the hidden family is absent', cf(F1)?.from_price === '18.40' && cf(F2)?.from_price === '42.00' && cf(F3) && cf(F3).from_price === null && !cf(FH));
  ok('catalogue: F2 is first in the industry order, then F1, then F3', JSON.stringify([F2, F1, F3].map((f) => cf(f).industries.find((i) => i.key === ik).sort)) === '[0,1,2]');
  ok('badges: only the standard backed by a verified third-party certificate is shown (not the manufacturer\'s declaration)', JSON.stringify(cf(F1).standards) === JSON.stringify([sOk.designation]) && cf(F2).standards.length === 0);
  const portalOn = await (await fetch(`${BASE}/portal`, { headers: { Cookie: Cu.cookie } })).text();
  ok('live: the portal has the Deal Room link', portalOn.includes('/portal/deal-room'));
  const body = { industry_key: ik, headcount: 300, lines: [{ family_id: F1.id, per_person: 3 }, { family_id: F2.id, per_person: 1 }, { family_id: F3.id, per_person: 1 }], program: prog({ term: 'annual', logos: 2, name_tags: true, fit_kit: true, province: 'ON' }) };
  const p1 = watch('customer', await call('PUT', '/api/deal-room', Cu.cookie, body));
  const pe = p1.j.estimate;
  ok('the estimate through the API equals the offline one (37,437.00; range 35,700.00 to 41,180.70; F2 at 39.50; F3 on quote; free shipping to ON)', p1.status === 200 && pe.total === '37437.00' && pe.range.low === '35700.00' && pe.range.high === '41180.70' && pe.lines.find((l) => l.family_id === F2.id).unit_price === '39.50' && pe.lines.find((l) => l.family_id === F3.id).price_on_quote && pe.shipping === 'free', JSON.stringify(pe).slice(0, 300));
  const badB = [watch('customer', await call('PUT', '/api/deal-room', Cu.cookie, { ...body, lines: [{ family_id: FH.id, per_person: 1 }] })), watch('customer', await call('PUT', '/api/deal-room', Cu.cookie, { ...body, headcount: 0 })), watch('customer', await call('PUT', '/api/deal-room', Cu.cookie, { ...body, program: prog({ logos: 3 }) }))];
  ok('refused: a hidden family, headcount 0, more logos than the rules allow', badB.every((r) => r.status === 400));
  const g2 = watch('customer', await call('GET', '/api/deal-room', Cu.cookie));
  ok('the draft build is kept (headcount 300, 3 lines)', g2.j.build.headcount === 300 && g2.j.build.lines.length === 3);

  // ---- Send this build ---------------------------------------------------------------------------------------------------
  const contact = { contact_name: 'ZZ Jordan Example', contact_title: 'Safety lead', company: 'ZZ Example Farms', email: 'zz-jordan@example.invalid', phone: '555-0100', renewal_date: '2027-03-31', notes: 'ZZ two sites' };
  const noAck = watch('customer', await call('POST', '/api/deal-room/send', Cu.cookie, { ...contact }));
  const badMail = watch('customer', await call('POST', '/api/deal-room/send', Cu.cookie, { ...contact, email: 'nope', privacy_ack: true }));
  ok('send refused without the privacy line acknowledged, or with a bad email', noAck.status === 400 && badMail.status === 400);
  const s1 = watch('customer', await call('POST', '/api/deal-room/send', Cu.cookie, { ...contact, privacy_ack: true, marketing_opt_in: false }, { ip: '203.0.113.31' }));
  const { data: sentB } = await a.from('deal_builds').select('id, status, rep_id, estimate, email, marketing_opt_in, rule_version_id').eq('customer_id', cust.row.id).eq('status', 'sent');
  const { data: req1 } = await a.from('order_requests').select('id, kind, build_id, items').eq('customer_id', cust.row.id).eq('kind', 'deal_room');
  ok('sent: the build is frozen with its estimate and the rule version, for the customer\'s rep; a deal_room request points to it', s1.status === 201 && s1.j.handledBy === 'rep' && sentB?.length === 1 && sentB[0].rep_id === repRow.id && sentB[0].estimate.total === '37437.00' && req1?.length === 1 && req1[0].build_id === sentB[0].id && req1[0].items.length === 3);
  const { data: n1 } = await a.from('notifications').select('title, link').eq('recipient_user_id', ru.id).ilike('title', 'Deal Room build%');
  const { data: c1 } = await a.from('deal_marketing_consents').select('id').eq('build_id', sentB?.[0]?.id ?? '00000000-0000-4000-8000-000000000000');
  ok('the rep gets the in-app alert; no consent record when the box was not ticked', (n1 ?? []).length === 1 && n1[0].link === '/rep/requests' && (c1 ?? []).length === 0);
  const bid = sentB[0].id;
  const vRep = watch('rep', await call('GET', `/api/deal-room/builds/${bid}`, Rp.cookie)), vRep2 = await call('GET', `/api/deal-room/builds/${bid}`, Rp2.cookie), vAdm = await call('GET', `/api/deal-room/builds/${bid}`, A1.cookie), vCu = watch('customer', await call('GET', `/api/deal-room/builds/${bid}`, Cu.cookie)), vCu2 = await call('GET', `/api/deal-room/builds/${bid}`, Cu2.cookie);
  ok('the build: its rep, an admin and the customer see it (contact as typed); another rep and another customer get "not found"', vRep.status === 200 && vRep.j.build.contact_name === contact.contact_name && vRep.j.build.estimate.total === '37437.00' && vAdm.status === 200 && vCu.status === 200 && vRep2.status === 404 && vCu2.status === 404);
  const repBoard = await (await fetch(`${BASE}/rep/requests`, { headers: { Cookie: Rp.cookie } })).text();
  // The whole page is scanned; only CSS is left out (<style> blocks, style attributes and CSS rule blocks: "margin: 0" is not data).
  seen.push({ who: 'rep', text: repBoard.replace(/<style[\s\S]*?<\/style>/gi, '').replace(/\sstyle="[^"]*"/gi, '').replace(/\{[^{}"]*;[^{}"]*\}/g, '') }); // CSS rule blocks also appear inside the page's serialized data
  const hubKeys = repBoard.match(/[\\"](supplier|nda|supplierEmail)\.[a-zA-Z]+/g) ?? [];
  ok('a rep page ships no Supplier Hub message keys (only the staff and shared groups; there are no admin-only groups)', hubKeys.length === 0 && repBoard.includes('"staff.'), hubKeys.slice(0, 3).join(' '));
  ok('the rep\'s request board shows the Deal Room build with its indicative total and a link to it', repBoard.includes('Deal Room build') && repBoard.includes('37437.00') && repBoard.includes(`/rep/deal-builds/${bid}`));
  const g3 = watch('customer', await call('GET', '/api/deal-room', Cu.cookie));
  ok('after sending, a new empty draft starts', g3.j.build.lines.length === 0 && g3.j.build.id !== bid);

  // Customer without a rep, with the opt-in: every admin, and the consent proof (with the IP).
  await call('PUT', '/api/deal-room', Cu2.cookie, { ...body, lines: [{ family_id: F1.id, per_person: 2 }] });
  const s2 = watch('customer', await call('POST', '/api/deal-room/send', Cu2.cookie, { ...contact, email: 'zz-casey@example.invalid', privacy_ack: true, marketing_opt_in: true }, { ip: '203.0.113.32' }));
  const { data: b2 } = await a.from('deal_builds').select('id, rep_id').eq('customer_id', cust2.row.id).eq('status', 'sent').single();
  const { data: c2 } = await a.from('deal_marketing_consents').select('id, email, consent_text, consent_version, ip_address, locale').eq('build_id', b2.id);
  const { data: n2 } = await a.from('notifications').select('recipient_user_id').ilike('title', `Deal Room build from ${cust2.row.company_name}%`);
  ok('a customer without a rep: the build goes to every admin (in-app alert)', s2.j.handledBy === 'admin' && b2.rep_id === null && [admA.id, admB.id].every((id) => (n2 ?? []).some((n) => n.recipient_user_id === id)));
  ok('the opt-in ticked: one consent record with the typed email, the exact wording, its version, the language and the IP', c2?.length === 1 && c2[0].email === 'zz-casey@example.invalid' && /Yes, RIVIX may email me/.test(c2[0].consent_text) && c2[0].consent_version === 'deal-room-consent-1' && c2[0].ip_address === '203.0.113.32' && c2[0].locale === 'en-CA');
  const cu = await a.from('deal_marketing_consents').update({ email: 'x' }).eq('id', c2[0].id), cd = await a.from('deal_marketing_consents').delete().eq('id', c2[0].id);
  ok('consent records cannot be changed or deleted (even with the server key)', (cu.error?.code === '42501' || /append_only/.test(cu.error?.message ?? '')) && (cd.error?.code === '42501' || /append_only/.test(cd.error?.message ?? '')));

  // Add to my quote cart.
  await call('PUT', '/api/deal-room', Cu.cookie, { ...body, lines: [{ family_id: F1.id, per_person: 1 }, { family_id: F3.id, per_person: 1 }] });
  const q = watch('customer', await call('POST', '/api/deal-room/to-quote', Cu.cookie));
  const { data: draftQ } = await a.from('quote_drafts').select('id').eq('customer_id', cust.row.id).maybeSingle();
  const { data: qLines } = draftQ ? await a.from('quote_draft_lines').select('family_id, sizes').eq('draft_id', draftQ.id) : { data: [] };
  ok('"Add to my quote cart": each product becomes a quote cart line with its units ("Size split to confirm")', q.status === 201 && q.j.added === 2 && (qLines ?? []).length === 2 && qLines.every((l) => l.sizes[0].size === 'Size split to confirm' && l.sizes[0].qty === 300));

  // Leak scan.
  const leaks = [];
  for (const s of seen) for (const re of [/min_price/i, /"?minimum"?\s*:/i, /\bcost\b/i, /supplier/i, /landed/i, /margin/i, /clamped/, /capped/, /max_combined/, /"15\.00"/]) if (re.test(s.text)) leaks.push(`${s.who}: ${re}`);
  ok(`leak scan: ${seen.length} customer and rep responses carry no minimum price, supplier, cost, landed cost, margin, clamp or cap`, leaks.length === 0, [...new Set(leaks)].slice(0, 5).join('; '));
  const aud = await a.from('audit_log').select('action').in('action', ['deal_settings.edit', 'deal_price.create', 'deal_price.approve', 'deal_rules.create', 'deal_industry.create', 'deal_industry.order', 'deal_build.send', 'deal_build.to_quote']).gte('at', h.started);
  ok('every action is in the audit log', new Set((aud.data ?? []).map((r) => r.action)).size === 8, [...new Set((aud.data ?? []).map((r) => r.action))].join(','));
  ok('no route answered with an audit warning', auditWarnings.length === 0, auditWarnings.join('; '));

  // ---- The area header: only the proxy sets it; a copy sent by the browser is removed -------------------------------------
  const keysOf = (html) => new Set([...html.matchAll(/\\"([a-z][a-zA-Z]{1,20}\.[a-zA-Z0-9_.]{1,80})\\":/g)].map((m) => m[1]));
  const page = async (url, cookie, extra = {}) => (await fetch(`${BASE}${url}`, { headers: { ...(cookie ? { Cookie: cookie } : {}), ...extra } })).text();
  const same = (x, y) => x.size === y.size && [...x].every((k) => y.has(k));
  const pubFr = 'rivix_locale=fr-CA';
  const pubN = keysOf(await page('/login', pubFr)), pubF = keysOf(await page('/login', pubFr, { 'x-rivix-area': 'staff' }));
  const has = (set, g) => [...set].some((k) => k.startsWith(`${g}.`));
  ok('a public page (French sign-in) ships the same wording with a browser-sent area header as without it (the copy is removed)', pubN.size > 0 && same(pubN, pubF) && has(pubF, 'login') && has(pubF, 'errors'), `${pubN.size} vs ${pubF.size}`);
  const cuN = keysOf(await page('/portal', `${Cu.cookie}; ${pubFr}`)), cuF = keysOf(await page('/portal', `${Cu.cookie}; ${pubFr}`, { 'x-rivix-area': 'staff' }));
  ok('a customer page ships the same wording with a browser-sent area header as without it (portal, Deal Room, error wording all there)', cuN.size > 0 && same(cuN, cuF) && has(cuF, 'portal') && has(cuF, 'dealRoom') && has(cuF, 'errors'), `${cuN.size} vs ${cuF.size}`);
  const rpF = keysOf(await page('/rep/requests', Rp.cookie, { 'x-rivix-area': 'public' }));
  ok('a rep page sent a different area header still gets the staff wording only (no sign-in, customer error or Deal Room wording)', has(rpF, 'staff') && !has(rpF, 'login') && !has(rpF, 'errors') && !has(rpF, 'dealRoom'));

  // ---- The page in headless Chrome, English and French -------------------------------------------------------------------
  if (!fs.existsSync(CHROME)) { ok('Google Chrome is installed (set CHROME_PATH otherwise)', false, CHROME); throw new Error('no Chrome'); }
  profile = fs.mkdtempSync(path.join(process.env.CHROME_PROFILE_ROOT || os.tmpdir(), 'zz-chrome-profile-'));
  chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic',
    '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--disable-domain-reliability', '--no-pings', '--lang=en-CA',
    '--proxy-server=http://127.0.0.1:9', `--proxy-bypass-list=localhost;127.0.0.1;${DB_HOST}`, 'about:blank'], { stdio: 'ignore' });
  let port = null;
  for (let i = 0; i < 150 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* not yet */ } }
  const cdp = new CDP((await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((p) => p.type === 'page').webSocketDebuggerUrl);
  await cdp.open();
  const errors = [], outside = [];
  cdp.on.push((m) => {
    if (m.method === 'Network.requestWillBeSent' && /^https?:/.test(m.params.request.url) && !ALLOWED.has(new URL(m.params.request.url).host)) outside.push(m.params.request.url);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description?.split('\n')[0] ?? m.params.exceptionDetails?.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(`console: ${(m.params.args ?? []).map((v) => v.value ?? v.description ?? '').join(' ').slice(0, 160)}`);
  });
  await cdp.send('Network.enable'); await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  const visit = async (locale) => {
    await cdp.send('Page.navigate', { url: 'about:blank' }); await sleep(200); await cdp.send('Network.clearBrowserCookies');
    for (const [k, v] of Cu.jar) await cdp.send('Network.setCookie', { name: k, value: v, domain: 'localhost', path: '/' });
    await cdp.send('Network.setCookie', { name: 'rivix_locale', value: locale, domain: 'localhost', path: '/' });
    await cdp.send('Page.navigate', { url: `${BASE}/portal/deal-room` });
    for (let i = 0; i < 60; i++) { await sleep(250); if (await cdp.eval(`!!document.querySelector('[data-testid="dr-family-card"]') && !!document.querySelector('[data-testid="dr-total"]')`)) break; }
    await sleep(400);
    return cdp.eval(`({ text: document.body.innerText, total: document.querySelector('[data-testid="dr-total"]')?.innerText, label: document.querySelector('[data-testid="dr-label"]')?.innerText, cards: document.querySelectorAll('[data-testid="dr-family-card"]').length, tabs: [...document.querySelectorAll('[data-testid="dr-industry-tab"]')].map((t) => t.dataset.key), badge: document.querySelector('[data-code="${F1.code}"] [data-testid="dr-badge"]')?.innerText, badge2: document.querySelector('[data-code="${F2.code}"] [data-testid="dr-badge"]')?.innerText })`);
  };
  let v = await visit('en-CA');
  ok('page (English): industry tabs, family cards, the total and the label "Indicative CAD estimate before tax; confirmed in a written quote"', v.cards >= 3 && v.tabs.includes(ik) && !v.tabs.includes(ie) && /^\$/.test(v.total ?? '') && v.label === 'Indicative CAD estimate before tax; confirmed in a written quote', JSON.stringify(v).slice(0, 300));
  ok('page (English): the backed badge on F1, "Ask your rep about certification" on F2', v.badge === `Available certified to ${sOk.designation}` && v.badge2 === 'Ask your rep about certification', `${v.badge} | ${v.badge2}`);
  await cdp.eval(`(() => { const e = document.querySelector('[data-testid="dr-headcount-exact"]'); Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, '700'); e.dispatchEvent(new Event('input', { bubbles: true })); })()`);
  let moved = false; for (let i = 0; i < 30 && !moved; i++) { await sleep(250); moved = (await cdp.eval(`document.querySelector('[data-testid="dr-total"]')?.innerText`)) !== v.total; }
  const after = await a.from('deal_builds').select('headcount').eq('customer_id', cust.row.id).eq('status', 'draft').single();
  ok('page: changing the headcount saves the draft and the total follows (calculated by the server)', moved && after.data?.headcount === 700);
  ok('page (English): no page or console error, no outside request', !errors.length && !outside.length, [...errors, ...outside].slice(0, 3).join(' | '));
  v = await visit('fr-CA');
  ok('page (French): "Salle des offres" and the French label', v.text.includes('Salle des offres') && v.label === 'Estimation indicative en CAD, avant taxes; confirmée dans une soumission écrite' && v.badge2 === JSON.parse(fs.readFileSync('src/i18n/messages/fr-CA.json', 'utf8')).certification.askRep, `${v.label} | ${v.badge2}`);
} catch (err) {
  ok('the Deal Room test ran to the end', false, err instanceof Error ? err.stack?.split('\n').slice(0, 3).join(' | ') : String(err));
} finally {
  try { chrome?.kill(); } catch { /* gone */ }
  if (profile) { await sleep(300); fs.rmSync(profile, { recursive: true, force: true }); }
  if (settingsBefore) await a.from('deal_room_settings').update(settingsBefore).eq('id', 1);
  const { data: zzRules } = await a.from('deal_rule_versions').select('id').like('note', 'ZZ %');
  const fn = await a.rpc('delete_test_deal_room_data', { p_family_ids: ids.families, p_customer_ids: h.ids.customers, p_rule_version_ids: [...ids.rules, ...(zzRules ?? []).map((r) => r.id)], p_industry_keys: ids.industries });
  if (ids.products.length) { await a.from('certificates').delete().in('product_id', ids.products); await a.from('product_compliance').delete().in('product_id', ids.products); await a.from('products').delete().in('id', ids.products); }
  if (ids.families.length) { await a.from('family_standards').delete().in('family_id', ids.families); await a.from('quote_draft_lines').delete().in('family_id', ids.families); await a.from('product_families').delete().in('id', ids.families); }
  if (ids.standards.length) await a.from('standards').delete().in('id', ids.standards);
  const left = await Promise.all([a.from('product_families').select('id').like('code', `ZZ-DR${tag}%`), a.from('deal_rule_versions').select('id').like('note', 'ZZ %'), a.from('deal_industries').select('key').like('key', 'zz-%')]);
  const { data: s } = await a.from('deal_room_settings').select('live, second_approval').eq('id', 1).single();
  ok('Deal Room cleaned up: no ZZ family, rule version or industry left; the settings are as before', !fn.error && left.every((r) => !(r.data ?? []).length) && JSON.stringify(s) === JSON.stringify(settingsBefore ?? s), `${fn.error?.message ?? ''} ${left.map((r) => (r.data ?? []).length).join(',')}`);
  await h.cleanup();
}
