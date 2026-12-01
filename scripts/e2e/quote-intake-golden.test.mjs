// e2e-time-limit: 10 min
// Golden test for quote intake and competitive pricing (2026-12-01, approved): the real supplier workbook and the real
// competitor quote reproduce the SOP's appendix 9 under our rounding (once, at the pack price; never under the floor).
// THE DATA IS NOT IN THE REPO: the fixture, the workbook and the competitor PDF are read from audit-docs/pricing (local
// only, gitignored); without them every check here is SKIPPED. Expected values (and the differences from the SOP's
// tables, found 2026-12-01) are in the fixture, not in this file. Even the client's name for the guard check is read
// from the workbook at run time.
//   Offline: every number of the fixture equals its cell in the real workbook; the landed cost of each item's supplier
//     equals the workbook's own landed cell (column K); the annual landed total equals its cell; each item's best
//     supplier, recommended pack price, margin, "under the competitor", reviewer option, holds and manager sign-off.
//   Live (test project, production build; the AI stand-in answers from the fixture): the workbook uploaded once per
//     supplier and the competitor PDF uploaded, read into lines (every workbook number verified at its cell), checked,
//     and the same results through the API; lab coats after the supplier confirms the pack price; the gloves accepted,
//     signed off by a second admin and exported at the expected price. The client's name in a request stops the workbook from going
//     to the AI.
import fs from 'fs';
import readXlsxFile from 'read-excel-file/node';
import { hub, ok } from './supplier-hub-lib.mjs';
import { pricing } from './quote-intake-lib.mjs';

const DIR = 'audit-docs/pricing';
const FIX = `${DIR}/golden/golden-fixture.json`;
const skip = (why) => console.log('SKIP', `quote intake golden test: ${why}`);
if (!fs.existsSync(FIX)) { skip(`${FIX} not found (local only)`); process.exit(0); }
const g = JSON.parse(fs.readFileSync(FIX, 'utf8'));
if (!fs.existsSync(`${DIR}/${g.workbook}`) || !fs.existsSync(`${DIR}/${g.competitor_pdf}`)) { skip('the workbook or the competitor PDF is not in audit-docs/pricing'); process.exit(0); }
const C = await import('../../src/lib/quote-intake/calc.ts');
const wbBytes = fs.readFileSync(`${DIR}/${g.workbook}`), pdfBytes = fs.readFileSync(`${DIR}/${g.competitor_pdf}`);
const sheets = await readXlsxFile(wbBytes, { parseNumber: (s) => s });
const cell = (ref) => { const [sh, addr] = ref.split('!'); const m = /^([A-Z]+)(\d+)$/.exec(addr); const col = [...m[1]].reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1; return sheets.find((s) => s.sheet === sh)?.data[Number(m[2]) - 1]?.[col] ?? null; };
const sameNum = (a, b) => Math.abs(Number(a) - Number(b)) <= 1e-9 * Math.max(1, Math.abs(Number(a)));

// ===================================================================================================================
// Offline
// ===================================================================================================================
const bad = [];
for (const q of g.quotes) for (const [field, ref] of Object.entries(q.cells ?? {})) {
  const v = cell(ref);
  if (field === 'supplier_description') { if (String(v ?? '').trim() !== q.supplier_description) bad.push(`${q.key} ${field} ${ref}`); }
  else if (!sameNum(v, q[field])) bad.push(`${q.key} ${field} ${ref}: ${v} vs ${q[field]}`);
}
ok(`fixture: all ${g.quotes.length} supplier lines match the real workbook, cell by cell`, bad.length === 0, bad.slice(0, 4).join('; '));
const asBad = Object.entries(g.assumptions.cells).filter(([k, ref]) => !sameNum(cell(ref), k === 'brokerage_pct' ? Number(g.assumptions[k]) / 100 : g.assumptions[k]));
ok('fixture: the assumptions are the workbook\'s (FX 1.37, CAD 7,500 freight, 65 m3, 2% brokerage)', asBad.length === 0, asBad.map(([k]) => k).join(','));
const dutyBad = g.items.filter((i) => i.assump_row && (!sameNum(Number(cell(`Assumptions!B${i.assump_row}`)) * 100, i.duty) || !sameNum(cell(`Assumptions!C${i.assump_row}`), i.m3)));
ok('fixture: duty % and m3 per piece of every item are the workbook\'s', dutyBad.length === 0, dutyBad.map((i) => i.code).join(','));

{
  // The client's name (read from the workbook's title cell at run time; never written anywhere) is found in the cells the
  // AI would get, so a request for that client would never send this workbook (the live guard is tested in quote-intake).
  const X = await import('../../src/lib/quote-intake/extract.ts');
  const clientName = String(cell('Best price per item!A1') ?? '').split(/\s+[–-]\s+/)[0];
  const grid = sheets.map((sh) => ({ sheet: sh.sheet, rows: sh.data.map((row) => row.map((v) => (v === null || v === undefined ? null : String(v)))) }));
  ok('golden: the client\'s name is in the workbook\'s cells, so the guard would stop it going to the AI for that client', clientName.length > 3 && X.customerWordsIn(X.gridText(grid).text, [clientName]).length === 1);
}
const A = { id: 'golden', version: 1, ...g.assumptions };
const itemOf = (code, prefix = '') => { const i = g.items.find((x) => x.code === code); return { id: prefix + i.code, code: prefix + i.code, description: i.description, unit: i.unit, standard_sell_pack_qty: i.pack, standard_case_qty: i.case, duty_rate_pct: i.duty, volume_per_piece_m3: i.m3, target_margin_pct: g.margins.target, min_margin_pct: g.margins.min, medical: false }; };
const quoteOf = (q, over = {}) => ({ id: q.key, supplier_id: q.supplier, supplier_code: `Supplier ${q.supplier}`, supplier_name: `Supplier ${q.supplier}`, master_item_id: q.item, supplier_description: q.supplier_description, unit: q.unit, pcs_per_inner_pack: q.pcs_per_inner_pack, inner_packs_per_case: q.inner_packs_per_case, pcs_per_case: q.pcs_per_case, price_per_inner_pack: q.price_per_inner_pack, price_per_case: q.price_per_case, currency: q.currency, incoterm: q.incoterm, moq_qty: q.moq?.[0] ?? null, moq_unit: q.moq?.[1] ?? null, lead_time_days: q.lead_time_days, quote_date: null, valid_until: null, price_estimated: q.price_estimated, spec_match: q.spec_match, spec_note: q.spec_note, confirmed_price_basis: null, status: 'checked', sources: {}, ...over });
const quotes = g.quotes.map((q) => quoteOf(q));
const market = g.market.map((m, i) => ({ id: `m${i}`, master_item_id: m.item, source_name: g.competitor, description: m.description, pack_qty: m.pack_qty, case_qty: m.case_qty, price: m.price, price_basis: m.price_basis, currency: m.currency, date_checked: m.date_checked, assumed_note: m.assumed_note, status: 'checked' }));
const lineOf = (code) => { const i = g.items.find((x) => x.code === code); return { id: `l-${code}`, master_item_id: code, client_description: i.description, client_pack_qty: i.pack, client_case_qty: i.case, annual_qty: i.annual, max_lead_time_days: null }; };
const run = (code, qs = quotes) => C.analyzeLine({ line: lineOf(code), item: itemOf(code), quotes: qs, market, a: A, today: g.today });
const compare = (e, an) => {
  const pr = an.price, miss = [];
  // A tie (the same landed cost from several suppliers, as the fixture marks with tie: true): any of them may be shown first.
  const tied = e.tie ? g.quotes.filter((q) => q.item === e.item && q.price_per_inner_pack === g.quotes.find((x) => x.key === e.best).price_per_inner_pack).map((q) => q.key) : [e.best ?? null];
  if (!tied.includes(an.best)) miss.push(`best ${an.best} vs ${tied.join('|')}`);
  if (e.best) {
    if (pr?.landed_per_piece !== e.landed) miss.push(`landed ${pr?.landed_per_piece} vs ${e.landed}`);
    if (pr?.recommended_per_client_pack !== e.pack) miss.push(`pack ${pr?.recommended_per_client_pack} vs ${e.pack}`);
    if (e.margin && pr?.margin_pct !== e.margin) miss.push(`margin ${pr?.margin_pct} vs ${e.margin}`);
    if (e.under && pr?.under_competitor_pct !== e.under) miss.push(`under ${pr?.under_competitor_pct} vs ${e.under}`);
    if ((an.option?.per_client_pack ?? null) !== (e.option ?? null)) miss.push(`option ${an.option?.per_client_pack} vs ${e.option}`);
    if ((an.manager_reasons.length > 0) !== e.manager) miss.push(`manager ${an.manager_reasons.length > 0} vs ${e.manager}`);
  }
  if (JSON.stringify([...an.holds_open].sort()) !== JSON.stringify([...e.holds].sort())) miss.push(`holds ${an.holds_open} vs ${e.holds}`);
  return miss;
};
for (const e of g.expect) {
  const miss = compare(e, run(e.item));
  ok(`golden ${e.item}: ${e.best ? `best ${e.best}, landed ${e.landed}, $${e.pack} per client pack${e.sop_pack && e.sop_pack !== e.pack ? ` (the SOP shows $${e.sop_pack}: it rounded per piece first)` : ''}${e.holds.length ? `, hold ${e.holds.join(', ')}` : ''}` : 'NO_QUOTE'}`, miss.length === 0, miss.join('; '));
}
for (const e of g.expect.filter((x) => x.workbook)) {
  const q = g.quotes.find((x) => x.key === e.workbook_quote), it = itemOf(e.item);
  const pp = C.pricePerPiece({ ...quoteOf(q), confirmed_price_basis: q.price_per_inner_pack && q.price_per_case ? 'inner_pack' : null }, { n: 1n, d: 50n });
  const landed = C.landedPerPiece(pp.perPiece, 'USD', 'FOB', it, A);
  const wb = Number(cell(`Best price per item!${e.workbook}`));
  ok(`golden ${e.item}: landed cost equals the workbook's own cell ${e.workbook} (${wb})`, Math.abs(Number(landed.n) / Number(landed.d) - wb) < 1e-12);
}
{
  let total = 0;
  for (const e of g.expect.filter((x) => x.workbook)) {
    const it = g.items.find((i) => i.code === e.item); if (!it.annual) continue;
    const q = g.quotes.find((x) => x.key === e.workbook_quote);
    const pp = C.pricePerPiece({ ...quoteOf(q), confirmed_price_basis: q.price_per_inner_pack && q.price_per_case ? 'inner_pack' : null }, { n: 1n, d: 50n });
    const l = C.landedPerPiece(pp.perPiece, 'USD', 'FOB', itemOf(e.item), A); total += (Number(l.n) / Number(l.d)) * it.annual;
  }
  ok(`golden: estimated annual landed cost CAD ${total.toFixed(2)} equals the workbook's ${g.annual_landed_total_workbook.cell} (the SOP's "about 217,900")`, Math.abs(total - Number(cell(g.annual_landed_total_workbook.cell))) < 0.01);
}
{
  const e = g.expect.find((x) => x.after_confirm), ac = e.after_confirm;
  const an = run(e.item, quotes.map((q) => (q.id === ac.quote ? { ...q, confirmed_price_basis: ac.basis } : q)));
  ok(`golden ${e.item} after the supplier confirms the pack price: ${ac.best} wins at $${ac.pack} (the SOP's appendix figure)`, an.best === ac.best && an.price.landed_per_piece === ac.landed && an.price.recommended_per_client_pack === ac.pack && an.price.margin_pct === ac.margin && an.option?.per_client_pack === ac.option && an.holds_open.length === 0, JSON.stringify(an.price));
}

// ===================================================================================================================
// Live
// ===================================================================================================================
const h = hub('g');
const auditWarnings = [];
{ const raw = h.call; h.call = async (...args) => { const res = await raw(...args); if (res.j?.auditWarning || res.headers?.get?.('x-audit-warning')) auditWarnings.push(`${args[0]} ${args[1]}`); return res; }; }
const P = pricing(h);
const { a, call } = h;
try {
  const admA = await h.mk('adminA', { role: 'admin' }), admB = await h.mk('adminB', { role: 'admin' });
  const A1 = await h.signIn(admA.email), B1 = await h.signIn(admB.email);
  const tag = String(h.t).slice(-5), pre = `ZZ-${tag}-`;
  const sups = {};
  for (const k of [...new Set(g.quotes.map((q) => q.supplier))].sort()) sups[k] = await h.supplier(A1.cookie, `Golden Supplier ${k}`);
  const ids = {};
  for (const i of g.items) { const r = await P.item(A1.cookie, { code: pre + i.code, item_family: i.family, description: i.description, unit: i.unit, standard_sell_pack_qty: i.pack, standard_case_qty: i.case, duty_rate_pct: i.duty, volume_per_piece_m3: i.m3, target_margin_pct: g.margins.target, min_margin_pct: g.margins.min }); ids[i.code] = r.j.item?.id; }
  ok(`golden live: ${g.items.length} master items created`, Object.values(ids).every(Boolean));
  const rq = await P.request(A1.cookie, { title: `ZZ golden ${tag}`, prospect_name: 'ZZ golden client' });
  const reqId = rq.j.request.id;
  const lines = {};
  for (const i of g.items) { const r = await call('POST', `/api/admin/pricing/requests/${reqId}/lines`, A1.cookie, { master_item_id: ids[i.code], client_description: i.description, client_pack_qty: i.pack, client_case_qty: i.case, annual_qty: i.annual }); lines[i.code] = r.j.line?.id; }
  ok('golden live: the request with every item', Object.values(lines).every(Boolean));

  // The stand-in's answers, built from the fixture: one per supplier for the workbook, one for the competitor PDF.
  const by = {};
  for (const [k, s] of Object.entries(sups)) by[s.name] = { lines: g.quotes.filter((q) => q.supplier === k).map((q) => ({
    supplier_description: q.supplier_description, master_item_code: pre + q.item, spec_match: q.spec_match, spec_note: q.spec_note, unit: q.unit, pcs_per_inner_pack: q.pcs_per_inner_pack,
    inner_packs_per_case: q.inner_packs_per_case, pcs_per_case: q.pcs_per_case, price_per_inner_pack: q.price_per_inner_pack, price_per_case: q.price_per_case, currency: q.currency, incoterm: q.incoterm,
    moq_qty: q.moq?.[0] ?? null, moq_unit: q.moq?.[1] ?? null, lead_time_days: q.lead_time_days, price_estimated: q.price_estimated,
    // Where each value is written: the fixture's cells, plus the case column (G: "10 boxes = 1,000") and the notes (K: "30 days.", "MOQ 200 cartons.").
    sources: { ...q.cells, ...(q.inner_packs_per_case ? { inner_packs_per_case: `All quotes by item!G${q.row}` } : {}), ...(q.lead_time_days ? { lead_time_days: `All quotes by item!K${q.row}` } : {}), ...(q.moq ? { moq_qty: `All quotes by item!K${q.row}`, moq_unit: `All quotes by item!K${q.row}` } : {}) } })) };
  P.stub(wbBytes, { by });
  P.stub(pdfBytes, { by: { [g.competitor]: { lines: g.market.map((m) => ({ description: m.description, master_item_code: pre + m.item, pack_qty: m.pack_qty, case_qty: m.case_qty, price: m.price, price_basis: m.price_basis, currency: m.currency, date_checked: m.date_checked, sources: { price: m.source_ref.replace(/^.* page /, 'page '), description: m.source_ref.replace(/^.* page /, 'page ') } })) } } });


  let lineCount = 0, unverified = 0;
  for (const [k, s] of Object.entries(sups)) {
    const up = await P.upload(A1.cookie, wbBytes, 'supplier pricing.xlsx', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', { kind: 'supplier_quote', request_id: reqId, supplier_id: s.id });
    const ex = await P.extract(A1.cookie, up.j.document.id);
    lineCount += ex.j.lines ?? 0; unverified += ex.j.unverified ?? 0;
    if (ex.status !== 200) ok(`golden live: supplier ${k} read`, false, `${ex.status} ${JSON.stringify(ex.j).slice(0, 200)}`);
  }
  ok(`golden live: the workbook read once per supplier: ${g.quotes.length} lines, every number verified at its cell`, lineCount === g.quotes.length && unverified === 0, `${lineCount} lines, ${unverified} unverified`);
  const cup = await P.upload(A1.cookie, pdfBytes, g.competitor_pdf, 'application/pdf', { kind: 'competitor_price', request_id: reqId, competitor_name: g.competitor, no_customer_name_confirmed: true });
  const cex = await P.extract(A1.cookie, cup.j.document.id);
  ok(`golden live: the competitor quote (PDF) read into ${g.market.length} prices`, cex.status === 200 && cex.j.lines === g.market.length, `${cex.status} ${JSON.stringify(cex.j).slice(0, 200)}`);

  // Check everything (as the admin would after looking at each line).
  const { data: ql } = await a.from('supplier_quote_lines').select('id').in('document_id', P.ids.documents);
  const { data: ml } = await a.from('market_prices').select('id').eq('document_id', cup.j.document.id);
  (ml ?? []).forEach((m) => P.ids.market.push(m.id));
  const res = await Promise.all([...(ql ?? []).map((q) => call('PATCH', `/api/admin/pricing/quote-lines/${q.id}`, A1.cookie, { action: 'check' })), ...(ml ?? []).map((m) => call('PATCH', `/api/admin/pricing/market-prices/${m.id}`, A1.cookie, { action: 'check' }))]);
  ok('golden live: every line and price checked', res.every((x) => x.status === 200), res.filter((x) => x.status !== 200).map((x) => x.j.error).slice(0, 3).join('; '));

  const keyOf = new Map(); // quote line id -> fixture key
  const { data: qrows } = await a.from('supplier_quote_lines').select('id, supplier_id, supplier_description, master_item_id').in('id', (ql ?? []).map((q) => q.id));
  const codeOfItem = new Map(Object.entries(ids).map(([code, id]) => [id, code]));
  for (const q of qrows ?? []) { const k = Object.entries(sups).find(([, s]) => s.id === q.supplier_id)?.[0]; keyOf.set(q.id, g.quotes.find((x) => x.supplier === k && x.supplier_description === q.supplier_description && x.item === codeOfItem.get(q.master_item_id))?.key); }
  let an = await P.analysis(A1.cookie, reqId);
  for (const e of g.expect) {
    const l = an.j.lines.find((x) => x.line.id === lines[e.item]);
    const view = { ...l.analysis, best: l.analysis.best ? keyOf.get(l.analysis.best) : null, manager_reasons: l.status.manager_reasons };
    const miss = compare(e, view);
    ok(`golden live ${e.item}: the API gives the same${e.best ? ` ($${e.pack})` : ' (NO_QUOTE)'}`, miss.length === 0, miss.join('; '));
  }
  // Lab coats: Supplier A confirms the pack price.
  const ac = g.expect.find((x) => x.after_confirm).after_confirm;
  const acId = [...keyOf].find(([, k]) => k === ac.quote)[0];
  const conf = await call('PATCH', `/api/admin/pricing/quote-lines/${acId}`, A1.cookie, { action: 'confirm_basis', basis: ac.basis, reason: 'ZZ golden: supplier confirmed the bag price' });
  an = await P.analysis(A1.cookie, reqId);
  const lc = an.j.lines.find((x) => x.line.id === lines[g.expect.find((x) => x.after_confirm).item]);
  ok(`golden live: after the supplier confirms, lab coats are $${ac.pack} (${ac.quote})`, conf.status === 200 && keyOf.get(lc.analysis.best) === ac.quote && lc.analysis.price.recommended_per_client_pack === ac.pack, `${conf.status} ${lc.analysis.price?.recommended_per_client_pack}`);
  // The gloves: accept, second-admin sign-off, export.
  const ge = g.expect[0];
  const gl = an.j.lines.find((x) => x.line.id === lines[ge.item]);
  const acc = await P.review(A1.cookie, reqId, gl.line.id, { action: 'accept', price_per_pack: ge.pack, inputs_sha256: gl.inputs_sha256 });
  const so = await P.review(B1.cookie, reqId, gl.line.id, { action: 'manager_signoff', inputs_sha256: gl.inputs_sha256 });
  ok(`golden live: ${ge.item} accepted at $${ge.pack}, signed off by a second admin, approved`, acc.status === 201 && acc.j.status.status === 'awaiting_manager' && so.status === 201 && so.j.status.status === 'approved', `${acc.status} ${so.status}`);
  const xr = await fetch(`http://localhost:10001/api/admin/pricing/requests/${reqId}/export?copy=client`, { headers: { Cookie: A1.cookie } });
  const rows = xr.status === 200 ? (await readXlsxFile(Buffer.from(await xr.arrayBuffer())))[0].data : [];
  const it = g.items.find((i) => i.code === ge.item);
  ok(`golden live: the client export: ${it.description}, box of ${it.pack}, $${ge.pack}, ${it.case / it.pack} per case, no supplier`, rows[1]?.[0] === it.description && rows[1]?.[1] === it.pack && rows[1]?.[2] === Number(ge.pack) && rows[1]?.[3] === it.case / it.pack && !JSON.stringify(rows).includes('Golden Supplier'), JSON.stringify(rows.slice(0, 2)));
  ok('golden live: no route answered with an audit warning (every action was logged)', auditWarnings.length === 0, auditWarnings.slice(0, 5).join('; '));
} catch (e) {
  ok('the golden test ran to the end', false, e instanceof Error ? e.stack?.split('\n').slice(0, 3).join(' | ') : String(e));
} finally {
  await P.cleanup(ok);
  await h.cleanup();
}
