// e2e-time-limit: 10 min
// Supplier NDA acceptance (2026-11-30, approved). Proves:
//   - offline: the pinned PDF font and its licence match their SHA-256; the company-name check, the typed-name rules, the
//     IP rule (only Vercel's own headers; a spoofed x-forwarded-for never counts) and the CSV formula guard; the new
//     texts exist in English and Chinese (Chinese "needs review"), the privacy line in English and French;
//   - live on the TEST project: version 1.0 is loaded, English, governing, and its stored SHA-256 equals the approved
//     file's; no RFQ access before accepting; the server refuses a missing name, an unticked box or a wrong version, and
//     records nothing; an acceptance records every field (both names, login email, supplier record name, the match flag,
//     the IP, the page language, the language shown, both ticks, the text's SHA-256) and is audited; a spoofed
//     x-forwarded-for does not change the recorded IP; a mismatched company name is flagged on the admin list and in the
//     CSV (never blocked); the CSV is admin-only, audited (nda.export) and formula-safe; the PDF is the exact accepted
//     text with the acceptance details (names, email, UTC time, version, hash), Chinese names included; a supplier gets
//     only their own PDF; a new published version forces re-acceptance and the old copy stays the old text; acceptances
//     are never changed or deleted, and the database refuses a hash that is not the version's;
//   - in headless Chrome: the acceptance screen (English and Chinese with the "English governs" note), "I Accept" stays
//     disabled until both names and both boxes are done; the admin's acceptances list; the privacy line (EN and FR).
// Test project only (zz-shn logins and ZZ SH rows, removed at the end; audit rows stay, by design). Server on port 10001.
import crypto from 'crypto';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { setTimeout as sleep } from 'timers/promises';
import { hub, ok, BASE } from './supplier-hub-lib.mjs';
import { checkPinnedAssets } from '../check-pinned-assets.mjs';

const R = await import('../../src/lib/supplier-hub/nda-record.ts');
const read = (f) => fs.readFileSync(f, 'utf8');
const flat = (d, p = '', o = {}) => { for (const [k, v] of Object.entries(d)) { if (typeof v === 'string') o[p + k] = v; else flat(v, `${p}${k}.`, o); } return o; };
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');
const APPROVED_FILE = 'audit-docs/nda/RIVIX-supplier-NDA-v1.0.txt';
const APPROVED_SHA = 'd4a553b6f118f4ff0462f181bd598c856423e9ed23e0603031386bd90f54d3d9';
const squash = (s) => s.replace(/\s+/g, '');

// =====================================================================================================================
// Offline
// =====================================================================================================================
const pinned = checkPinnedAssets();
ok('font: the pinned Noto Sans SC and its licence match their SHA-256 (checked before every build too)', pinned.files === 2 && pinned.problems.length === 0, pinned.problems.join('; '));
const pin = JSON.parse(read('src/assets/fonts/pinned.json'));
ok('font: from Google\'s Noto CJK repository at a fixed commit, under the SIL Open Font License (licence file kept with it)', pin.files[0].source.includes('github.com/notofonts/noto-cjk') && /^[0-9a-f]{40}$/.test(pin.files[0].commit) && /SIL Open Font License/.test(read('src/assets/fonts/NotoSansSC-OFL.txt')));
ok('font: npm run build and the test-project build both check it first', /check-pinned-assets\.mjs && next build/.test(read('package.json')) && read('scripts/e2e/run-on-test-project.mjs').includes('check-pinned-assets.mjs'));
ok('font: shipped with the two PDF routes only', (() => { const c = read('next.config.ts'); return c.includes("'/api/supplier/nda/pdf': ['./src/assets/fonts/NotoSansSC-Regular.otf'") && c.includes("'/api/admin/nda-acceptances/*/pdf': ['./src/assets/fonts/NotoSansSC-Regular.otf'"); })());
ok('the approved NDA file is the one Joseph approved (SHA-256 pinned here)', fs.existsSync(APPROVED_FILE) ? sha(fs.readFileSync(APPROVED_FILE)) === APPROVED_SHA : true, fs.existsSync(APPROVED_FILE) ? '' : 'audit-docs not present: skipped');

ok('company name: case, spaces, punctuation and Co./Ltd. words are ignored', R.companyNamesMatch('zz supplier company limited', 'ZZ Supplier Co., Ltd.') && R.companyNamesMatch('ZZ-Supplier Corp.', 'zz supplier corporation') && R.companyNamesMatch('深圳市示例服装有限责任公司', '深圳市示例服装有限公司'));
ok('company name: a different name is flagged', !R.companyNamesMatch('Other Trading Co', 'ZZ Supplier Co., Ltd.') && !R.companyNamesMatch('ZZ Supplier Two Ltd', 'ZZ Supplier Ltd') && !R.companyNamesMatch('...', '...'));
ok('typed names: 2 to 200 characters, whitespace collapsed, no control characters', R.cleanTypedName('  Jane   Doe ') === 'Jane Doe' && R.cleanTypedName(' J ') === null && R.cleanTypedName('x'.repeat(201)) === null && R.cleanTypedName('Jane\u0007Doe') === null && R.cleanTypedName(42) === null && R.cleanTypedName('张伟') === '张伟');
const hdr = (o) => (n) => o[n] ?? null;
ok('IP on Vercel: x-vercel-forwarded-for, then x-real-ip (the headers Vercel sets itself)', R.acceptanceIp(hdr({ 'x-vercel-forwarded-for': '203.0.113.5', 'x-real-ip': '203.0.113.6' }), { VERCEL: '1' }) === '203.0.113.5' && R.acceptanceIp(hdr({ 'x-real-ip': '203.0.113.6' }), { VERCEL: '1' }) === '203.0.113.6');
ok('IP: a spoofed x-forwarded-for never counts (on Vercel, locally, and in test mode)', R.acceptanceIp(hdr({ 'x-forwarded-for': '6.6.6.6', 'x-vercel-forwarded-for': '203.0.113.5' }), { VERCEL: '1' }) === '203.0.113.5' && R.acceptanceIp(hdr({ 'x-forwarded-for': '6.6.6.6' }), { VERCEL: '1' }) === 'unknown' && R.acceptanceIp(hdr({ 'x-forwarded-for': '6.6.6.6' }), {}) === 'local-dev' && R.acceptanceIp(hdr({ 'x-forwarded-for': '6.6.6.6', 'x-rivix-test-ip': '203.0.113.9' }), { RIVIX_TEST_IP: '1' }) === '203.0.113.9');
ok('IP: off Vercel, Vercel\'s headers sent by a client are ignored too; junk is never stored', R.acceptanceIp(hdr({ 'x-vercel-forwarded-for': '6.6.6.6', 'x-real-ip': '6.6.6.7' }), {}) === 'local-dev' && R.acceptanceIp(hdr({ 'x-vercel-forwarded-for': '<script>' }), { VERCEL: '1' }) === 'unknown');
ok('CSV: quoted, quotes doubled, a formula gets a leading \'', R.csvCell('=1+1') === `"'=1+1"` && R.csvCell('+x') === `"'+x"` && R.csvCell('-x') === `"'-x"` && R.csvCell('@x') === `"'@x"` && R.csvCell('say "hi"') === '"say ""hi"""' && R.csvCell(null) === '""');
ok('hash: the SHA-256 of the UTF-8 text (Chinese included)', R.sha256Hex('协议 v1\n') === sha(Buffer.from('协议 v1\n', 'utf8')));

const en = flat(JSON.parse(read('src/i18n/messages/en-CA.json'))), zh = flat(JSON.parse(read('src/i18n/messages/zh-CN.json'))), fr = flat(JSON.parse(read('src/i18n/messages/fr-CA.json')));
const zhRev = JSON.parse(read('src/i18n/messages/zh-CN.review.json')).keys, frRev = JSON.parse(read('src/i18n/messages/fr-CA.review.json')).keys;
const NEW = ['companyName', 'representative', 'agreeTick', 'authorityTick', 'acceptButton', 'fillAll', 'englishGoverns', 'fingerprint', 'downloads', 'downloadVersion'].map((k) => `nda.${k}`).concat('supplier.errors.nda_form');
const ph = (s) => [...s.matchAll(/\{(\w+)(?:,\s*plural)?/g)].map((m) => m[1]).sort().join(',');
ok('i18n: the screen\'s exact English wording', en['nda.companyName'] === 'Registered company name' && en['nda.representative'] === 'Authorized representative (full legal name)' && en['nda.agreeTick'] === 'I have read and agree to the Supplier Agreement' && en['nda.authorityTick'] === 'I confirm that I am authorized to bind the company I represent' && en['nda.acceptButton'] === 'I Accept');
ok(`i18n: the ${NEW.length} new keys exist in Chinese with the same placeholders, marked "needs review" (AI draft)`, NEW.every((k) => en[k] && zh[k] && ph(en[k]) === ph(zh[k]) && zhRev[k]?.status === 'needs_review' && /AI draft/.test(zhRev[k]?.by)));
ok('i18n: the privacy line in English and French (French "needs review"), shown on /privacy', /name, email, IP address, date and agreement version/.test(en['privacy.ndaRecords'] ?? '') && /adresse IP/.test(fr['privacy.ndaRecords'] ?? '') && frRev['privacy.ndaRecords']?.status === 'needs_review' && read('src/app/privacy/page.tsx').includes("t('privacy.ndaRecords')"));

// =====================================================================================================================
// Live, on the test project
// =====================================================================================================================
const h = hub('n');
const { a, call } = h;
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DB_HOST = new URL(h.U).host;
const ALLOWED = new Set([new URL(BASE).host, DB_HOST]);
const Z = '00000000-0000-4000-8000-000000000000';
const pdfjs = await import('../../node_modules/pdfjs-dist/legacy/build/pdf.mjs');
const pdfText = async (buf) => {
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf), verbosity: 0, standardFontDataUrl: path.resolve('node_modules/pdfjs-dist/standard_fonts') + '/' }).promise;
  let out = '';
  for (let i = 1; i <= doc.numPages; i++) out += (await (await doc.getPage(i)).getTextContent()).items.map((x) => x.str).join(' ') + '\n';
  return { text: out, pages: doc.numPages };
};
const getPdf = async (url, cookie) => { const r = await fetch(BASE + url, { headers: cookie ? { Cookie: cookie } : {}, redirect: 'manual' }); return { status: r.status, type: r.headers.get('content-type') ?? '', disposition: r.headers.get('content-disposition') ?? '', buf: Buffer.from(await r.arrayBuffer()) }; };
const utcStamp = (iso) => `${new Date(iso).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '')} UTC`;
/** The PDF's text without the header and footer repeated on every page (so the agreement text reads as one piece). */
const pdfBody = (text, label, stamp) => squash(text).split(squash(`RIVIX Supplier Portal · Signed copy of the supplier agreement, version ${label} (English, governing version)`)).join('').split(squash(`RIVIX · supplier agreement ${label} · accepted ${stamp}`)).join('').replace(/Page\d+of\d+/g, '');
const FULL = { agreed: true, authority_confirmed: true };
const acceptBody = (id, o = {}) => ({ nda_version_id: id, company_name: 'ZZ Placeholder Co', representative_name: 'ZZ Placeholder Person', ...FULL, page_language: 'en-CA', ...o });
const rowsOf = async (userId) => (await a.from('nda_acceptances').select('*').eq('user_id', userId).order('accepted_at')).data ?? [];

class CDP {
  constructor(url) { this.ws = new WebSocket(url); this.n = 0; this.wait = new Map(); this.on = []; this.ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.id) { const w = this.wait.get(m.id); this.wait.delete(m.id); if (w) (m.error ? w.no(new Error(m.error.message)) : w.yes(m.result)); } else this.on.forEach((f) => f(m)); }; }
  open() { return new Promise((yes, no) => { this.ws.onopen = yes; this.ws.onerror = no; }); }
  send(method, params = {}) { const id = ++this.n; this.ws.send(JSON.stringify({ id, method, params })); return new Promise((yes, no) => this.wait.set(id, { yes, no })); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.value; }
}
let chrome = null, profile = null;
try {
  const admA = await h.mk('adminA', { role: 'admin' }), admC = await h.mk('adminC', { role: 'admin' });
  const A = await h.signIn(admA.email);
  await h.signIn(admC.email); const Cpw = await h.signIn(admC.email, { two: false });
  const ru = await h.mk('rep', { role: 'rep' }); await h.repRow(ru);
  const cust = await h.customer(null);
  const Rp = await h.signIn(ru.email, { two: false }), Cu = await h.signIn(cust.user.email, { two: false });
  const sup = await h.supplier(A.cookie, 'NDA Works');
  const l1 = await h.supplierLogin('s1', sup, admA), l2 = await h.supplierLogin('s2', sup, admA), l3 = await h.supplierLogin('s3', sup, admA);
  const S1 = await h.supplierSignIn(l1.email), S2 = await h.supplierSignIn(l2.email), S3 = await h.supplierSignIn(l3.email);

  // ---- Version 1.0 on the test project --------------------------------------------------------------------------------
  const { data: v1 } = await a.from('nda_versions').select('id, version, version_label, language, governs, is_placeholder, published_at, title, body, body_sha256').eq('version', 1).maybeSingle();
  ok('version 1.0 is loaded: English, governing, final (not a placeholder), published', v1?.version_label === '1.0' && v1.language === 'en-CA' && v1.governs === true && v1.is_placeholder === false && !!v1.published_at);
  ok('version 1.0: the stored SHA-256 is the database\'s hash of the text, and equals the approved file\'s', v1?.body_sha256 === sha(Buffer.from(v1?.body ?? '', 'utf8')) && v1?.body_sha256 === APPROVED_SHA);
  const { data: top } = await a.from('nda_versions').select('version').not('published_at', 'is', null).order('version', { ascending: false }).limit(1);
  ok('version 1.0 is the current version (no other published version left on the test project)', top?.[0]?.version === 1, `${top?.[0]?.version}`);
  const n1 = await h.scall('s1', 'GET', '/api/supplier/nda', S1.cookie);
  ok('the supplier gets 1.0: label, the one English governing text and its SHA-256; not accepted yet', n1.status === 200 && n1.j.version === 1 && n1.j.label === '1.0' && n1.j.texts?.length === 1 && n1.j.texts[0].governs && n1.j.texts[0].sha256 === APPROVED_SHA && n1.j.texts[0].body === v1.body && n1.j.accepted === false && n1.j.acceptances?.length === 0);

  // ---- No RFQ access before accepting --------------------------------------------------------------------------------
  const before = [await call('GET', '/api/supplier/rfqs', S1.cookie), await call('GET', `/api/supplier/rfqs/${Z}`, S1.cookie)];
  ok('before accepting: no RFQ list and no RFQ (403 nda_required)', before.every((r) => r.status === 403 && r.j.code === 'nda_required'), before.map((r) => `${r.status} ${r.j.code}`).join(' '));

  // ---- Refusals: nothing recorded -------------------------------------------------------------------------------------
  const tid = n1.j.texts[0].id;
  const refusals = {
    'no company name': await call('POST', '/api/supplier/nda/accept', S1.cookie, acceptBody(tid, { company_name: '' })),
    'a 1-character company name': await call('POST', '/api/supplier/nda/accept', S1.cookie, acceptBody(tid, { company_name: ' X ' })),
    'no representative': await call('POST', '/api/supplier/nda/accept', S1.cookie, acceptBody(tid, { representative_name: undefined })),
    'a 201-character representative': await call('POST', '/api/supplier/nda/accept', S1.cookie, acceptBody(tid, { representative_name: 'x'.repeat(201) })),
    'the agreement box not ticked': await call('POST', '/api/supplier/nda/accept', S1.cookie, acceptBody(tid, { agreed: false })),
    'the authority box not ticked': await call('POST', '/api/supplier/nda/accept', S1.cookie, acceptBody(tid, { authority_confirmed: undefined })),
    'a tick sent as "true" text': await call('POST', '/api/supplier/nda/accept', S1.cookie, acceptBody(tid, { authority_confirmed: 'true' })),
  };
  ok(`refused (400) with ${Object.keys(refusals).join(', ')}`, Object.values(refusals).every((r) => r.status === 400 && r.j.code === 'nda_form'), Object.entries(refusals).map(([k, r]) => `${k}: ${r.status}`).join('; '));
  const wrongVer = await call('POST', '/api/supplier/nda/accept', S1.cookie, acceptBody(Z));
  ok('refused: an unknown or old version id (409 nda_not_current)', wrongVer.status === 409 && wrongVer.j.code === 'nda_not_current');
  const byOthers = await Promise.all([null, Cu.cookie, Rp.cookie, A.cookie].map((ck) => call('POST', '/api/supplier/nda/accept', ck, acceptBody(tid))));
  ok('refused for a visitor, a customer, a rep and an admin (not supplier logins)', byOthers.every((r) => r.status === 401 || r.status === 403), byOthers.map((r) => r.status).join(' '));
  ok('after every refusal: no acceptance recorded, RFQs still closed', (await rowsOf(l1.id)).length === 0 && (await call('GET', '/api/supplier/rfqs', S1.cookie)).j.code === 'nda_required');

  // ---- The acceptance: every field ------------------------------------------------------------------------------------
  const t0 = Date.now();
  const typedMatch = `  zz sh   nda works ${h.t} co., ltd `; // the record is "ZZ SH NDA Works <t>": same name, another format
  const acc1 = await call('POST', '/api/supplier/nda/accept', S1.cookie, acceptBody(tid, { company_name: typedMatch, representative_name: '  Jane   Q. Supplier ', page_language: 'zh-CN' }),
    { ip: '203.0.113.10', headers: { 'x-forwarded-for': '198.51.100.66', 'x-real-ip': '198.51.100.67', 'x-vercel-forwarded-for': '198.51.100.68' } });
  const [r1] = await rowsOf(l1.id);
  ok('accepted (201)', acc1.status === 201 && !!acc1.j.id && !acc1.j.auditWarning, `${acc1.status} ${acc1.text.slice(0, 120)}`);
  ok('record: the typed company name (cleaned) and the representative\'s name', r1?.company_name_typed === `zz sh nda works ${h.t} co., ltd` && r1?.representative_name === 'Jane Q. Supplier');
  ok('record: the login email (from the session) and the supplier record\'s company name', r1?.login_email === l1.email.toLowerCase() && r1?.supplier_company_name === sup.name && r1?.supplier_id === sup.id && r1?.user_id === l1.id);
  ok('record: the company names match (formatting only), so no flag', r1?.company_name_matches === true);
  ok('record: the IP is the one the host header gives, never the spoofed x-forwarded-for (or a client-sent Vercel header off Vercel)', r1?.ip_address === '203.0.113.10', r1?.ip_address);
  ok('record: the page language (zh-CN) and the language of the text shown (en-CA), version 1', r1?.page_language === 'zh-CN' && r1?.language_shown === 'en-CA' && r1?.version === 1 && r1?.nda_version_id === v1.id);
  ok('record: both boxes, and the SHA-256 of the exact text (= the version\'s = the approved file\'s)', r1?.agreed === true && r1?.authority_confirmed === true && r1?.nda_sha256 === v1.body_sha256 && r1?.nda_sha256 === APPROVED_SHA);
  ok('record: the time is the database\'s, during the request', r1 && Math.abs(Date.parse(r1.accepted_at) - t0) < 120_000);
  const aud = (await h.auditRows('nda.accept', r1?.id))[0];
  ok('audit: nda.accept with the names, the match flag, the page language and the hash (no IP in the audit log)', aud?.actor_user_id === l1.id && aud?.after?.representative_name === 'Jane Q. Supplier' && aud?.after?.company_name_matches === true && aud?.after?.nda_sha256 === APPROVED_SHA && aud?.after?.page_language === 'zh-CN' && !JSON.stringify(aud?.after ?? {}).includes('203.0.113.10'));
  ok('after accepting: RFQs open (200)', (await call('GET', '/api/supplier/rfqs', S1.cookie)).status === 200);
  const again = await call('POST', '/api/supplier/nda/accept', S1.cookie, acceptBody(tid, { company_name: 'Something else' }));
  ok('accepting twice keeps the first record (one row, unchanged)', again.status === 200 && again.j.alreadyAccepted === true && (await rowsOf(l1.id)).length === 1 && (await rowsOf(l1.id))[0].company_name_typed === r1.company_name_typed);

  // ---- A mismatched company name: flagged, not blocked ------------------------------------------------------------------
  const acc2 = await call('POST', '/api/supplier/nda/accept', S2.cookie, acceptBody(tid, { company_name: '=HYPERLINK("http://example.invalid","Other Trading Co")', representative_name: '张伟' }), { ip: '203.0.113.11', headers: { 'x-forwarded-for': '198.51.100.99' } });
  const [r2] = await rowsOf(l2.id);
  ok('a different company name is accepted (never blocked) and flagged on the record', acc2.status === 201 && r2?.company_name_matches === false && r2?.ip_address === '203.0.113.11' && (await call('GET', '/api/supplier/rfqs', S2.cookie)).status === 200);
  const list = await call('GET', '/api/admin/nda-acceptances', A.cookie);
  const L1 = list.j.acceptances?.find((x) => x.id === r1.id), L2 = list.j.acceptances?.find((x) => x.id === r2.id);
  ok('admin list: both acceptances, every field, the version label; the mismatch flagged and counted', list.status === 200 && L1?.company_name_matches === true && L2?.company_name_matches === false && L2.representative_name === '张伟' && L2.supplier_code === sup.code && L1.version_label === '1.0' && L1.ip_address === '203.0.113.10' && L1.login_email === l1.email.toLowerCase() && list.j.flagged >= 1);
  const csvR = await fetch(BASE + '/api/admin/nda-acceptances?format=csv', { headers: { Cookie: A.cookie } });
  const csv = await csvR.text();
  const line2 = csv.split('\r\n').find((x) => x.includes(r2.id)) ?? '', line1 = csv.split('\r\n').find((x) => x.includes(r1.id)) ?? '';
  ok('CSV: a file download, with a header row and every field', csvR.status === 200 && /text\/csv/.test(csvR.headers.get('content-type') ?? '') && /attachment; filename="RIVIX-supplier-NDA-acceptances-\d{4}-\d{2}-\d{2}\.csv"/.test(csvR.headers.get('content-disposition') ?? '') && csv.includes('"Company name typed","Company name matches","Authorized representative","Login email","IP address"') && line1.includes(utcStamp(r1.accepted_at)) && line1.includes(APPROVED_SHA) && line1.includes('"203.0.113.10"') && line1.includes('"1.0"'));
  ok('CSV: the mismatch is marked, a formula is made harmless (leading \'), Chinese kept', line2.includes('"NO (check)"') && line1.includes('"yes"') && line2.includes(`"'=HYPERLINK(""http://example.invalid"",""Other Trading Co"")"`) && line2.includes('"张伟"'));
  const exp = (await h.auditRows('nda.export')).filter((x) => x.actor_user_id === admA.id);
  ok('CSV: the export is audited (nda.export: who, how many rows, how many flagged)', exp.length === 1 && exp[0].after?.rows >= 2 && exp[0].after?.flagged >= 1 && exp[0].note === 'CSV export');
  const listBy = await Promise.all([null, Cu.cookie, Rp.cookie, S1.cookie, Cpw.cookie].flatMap((ck) => [call('GET', '/api/admin/nda-acceptances', ck), call('GET', '/api/admin/nda-acceptances?format=csv', ck), call('GET', `/api/admin/nda-acceptances/${r1.id}/pdf`, ck)]));
  ok('admin list, CSV and admin PDF refused for a visitor, customer, rep, supplier and password-only admin', listBy.every((r) => r.status === 401 || r.status === 403), listBy.map((r) => r.status).join(' '));
  ok('a refused CSV is not audited (still only the one export, by admin A)', (await h.auditRows('nda.export')).length === 1);

  // ---- The PDF -------------------------------------------------------------------------------------------------------
  const p1 = await getPdf(`/api/supplier/nda/pdf?id=${r1.id}`, S1.cookie);
  const t1 = p1.status === 200 ? await pdfText(p1.buf) : { text: '', pages: 0 };
  ok('PDF: the supplier downloads their signed copy (a PDF, as an attachment, named with the version and date)', p1.status === 200 && p1.type === 'application/pdf' && p1.buf.subarray(0, 5).toString() === '%PDF-' && p1.disposition.includes(`RIVIX-supplier-NDA-v1.0-accepted-${r1.accepted_at.slice(0, 10)}.pdf`), `${p1.status} ${p1.type}`);
  ok('PDF: it contains the exact accepted text, all of it', t1.text.length > 0 && pdfBody(t1.text, '1.0', utcStamp(r1.accepted_at)).includes(squash(v1.body)), `${t1.pages} pages`);
  ok('PDF: the acceptance details: both names, the login email, the supplier record, UTC date and time, version 1.0, the SHA-256', ['Jane Q. Supplier', r1.company_name_typed, l1.email.toLowerCase(), sup.name, utcStamp(r1.accepted_at), '1.0', APPROVED_SHA, r1.id].every((x) => squash(t1.text).includes(squash(x))));
  const p2own = await getPdf(`/api/supplier/nda/pdf?id=${r2.id}`, S1.cookie), pBad = await getPdf('/api/supplier/nda/pdf?id=nope', S1.cookie), pAnon = await getPdf(`/api/supplier/nda/pdf?id=${r1.id}`, null), pCust = await getPdf(`/api/supplier/nda/pdf?id=${r1.id}`, Cu.cookie);
  ok('PDF: never another login\'s copy (404), a bad id is 404, and not for a visitor or a customer', p2own.status === 404 && pBad.status === 404 && [pAnon, pCust].every((r) => r.status === 401 || r.status === 403), [p2own, pBad, pAnon, pCust].map((r) => r.status).join(' '));
  const p2 = await getPdf(`/api/admin/nda-acceptances/${r2.id}/pdf`, A.cookie);
  const t2 = p2.status === 200 ? await pdfText(p2.buf) : { text: '' };
  ok('PDF (admin): the same signed copy for any acceptance; a Chinese name is drawn (pinned font) and the formula text is plain text', p2.status === 200 && t2.text.includes('张伟') && pdfBody(t2.text, '1.0', utcStamp(r2.accepted_at)).includes(squash(v1.body)) && squash(t2.text).includes(squash('=HYPERLINK("http://example.invalid","Other Trading Co")')));
  ok('PDF: the supplier\'s page lists their signed copies', (await call('GET', '/api/supplier/nda', S1.cookie)).j.acceptances?.some((x) => x.id === r1.id && x.label === '1.0'));

  // ---- Records are never changed or deleted; the database refuses a wrong hash -----------------------------------------
  // Refused either way (approved 2026-12-01): the server key has no update or delete right on acceptances (42501, since
  // 103), and the append_only trigger stands behind that. After each attempt the record is read again: still there, unchanged.
  const refusedWrite = (r) => r.error?.code === '42501' || /append_only/.test(r.error?.message ?? '');
  const snap = JSON.stringify(await rowsOf(l1.id));
  const upd = await a.from('nda_acceptances').update({ representative_name: 'Changed' }).eq('id', r1.id);
  const afterUpd = await rowsOf(l1.id);
  const del = await a.from('nda_acceptances').delete().eq('id', r1.id);
  const afterDel = await rowsOf(l1.id);
  ok('records: even the server key cannot change or delete an acceptance (permission denied or append_only); after each attempt the record is still there, unchanged', refusedWrite(upd) && refusedWrite(del) && afterUpd.some((x) => x.id === r1.id) && JSON.stringify(afterUpd) === snap && afterDel.some((x) => x.id === r1.id) && JSON.stringify(afterDel) === snap, `${upd.error?.code ?? 'no error'} / ${del.error?.code ?? 'no error'}`);
  const forged = await a.from('nda_acceptances').insert({ ...Object.fromEntries(Object.entries(r1).filter(([k]) => !['id', 'accepted_at'].includes(k))), user_id: l3.id, nda_sha256: 'a'.repeat(64) });
  ok('records: the database refuses an acceptance whose hash is not the version\'s (foreign key)', forged.error?.code === '23503' && (await rowsOf(l3.id)).length === 0, forged.error?.code);
  const v1edit = await a.from('nda_versions').update({ body: 'changed' }).eq('id', v1.id);
  ok('version 1.0 itself can never be changed (nda_published)', /nda_published/.test(v1edit.error?.message ?? ''));

  // ---- Headless Chrome ---------------------------------------------------------------------------------------------------
  if (!fs.existsSync(CHROME)) { ok('Google Chrome is installed (set CHROME_PATH otherwise)', false, CHROME); throw new Error('no Chrome'); }
  profile = fs.mkdtempSync(path.join(process.env.CHROME_PROFILE_ROOT || os.tmpdir(), 'zz-chrome-profile-'));
  chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic',
    '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--disable-domain-reliability', '--no-pings', '--lang=en-CA',
    '--proxy-server=http://127.0.0.1:9', `--proxy-bypass-list=localhost;127.0.0.1;${DB_HOST}`, 'about:blank'], { stdio: 'ignore' });
  let port = null;
  for (let i = 0; i < 150 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* not yet */ } }
  ok('headless Chrome started with a throwaway profile', !!port);
  const cdp = new CDP((await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((p) => p.type === 'page').webSocketDebuggerUrl);
  await cdp.open();
  let errors = [], outside = [];
  cdp.on.push((m) => {
    if (m.method === 'Network.requestWillBeSent' && /^https?:/.test(m.params.request.url) && !ALLOWED.has(new URL(m.params.request.url).host)) outside.push(m.params.request.url);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description?.split('\n')[0] ?? m.params.exceptionDetails?.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(`console: ${(m.params.args ?? []).map((x) => x.value ?? x.description ?? '').join(' ').slice(0, 160)}`);
  });
  await cdp.send('Network.enable'); await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  const waitFor = async (expr, ms = 12000) => { for (let i = 0; i < ms / 250; i++) { if (await cdp.eval(expr)) return true; await sleep(250); } return false; };
  const visit = async (url, jar, locale = null) => {
    await cdp.send('Page.navigate', { url: 'about:blank' }); await sleep(250);
    await cdp.send('Network.clearBrowserCookies');
    for (const [k, v] of jar ?? []) await cdp.send('Network.setCookie', { name: k, value: v, domain: 'localhost', path: '/' });
    if (locale) await cdp.send('Network.setCookie', { name: 'rivix_locale', value: locale, domain: 'localhost', path: '/' });
    errors = []; outside = [];
    await cdp.send('Page.navigate', { url: BASE + url });
    await sleep(1500);
    await waitFor(`!/Loading…|加载中…/.test(document.body.innerText)`);
    await sleep(500);
    // The supplier area marks its language on its own wrapper (<div lang>); <html lang> follows the customer side. Read the
    // wrapper first, as supplier-hub-pages does (approved 2026-12-01).
    return cdp.eval(`({ path: location.pathname, text: document.body.innerText, lang: document.querySelector('div[lang]')?.getAttribute('lang') ?? document.documentElement.lang })`);
  };
  const clean = (name) => ok(`${name}: no page or console error, no outside request`, !errors.length && !outside.length, [...errors, ...outside].slice(0, 3).join(' | '));
  const setVal = (sel, v) => cdp.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(e, ${JSON.stringify(v)}); e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  const tick = (sel) => cdp.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.click(); return true; })()`);
  const disabled = () => cdp.eval(`document.querySelector('[data-testid="nda-accept"]')?.disabled`);

  let d = await visit('/supplier/nda', S3.jar);
  ok('screen (English): the full text, then both name fields and both boxes with the approved wording', d.path === '/supplier/nda' && squash(d.text).includes(squash(v1.body)) && /Registered company name/i.test(d.text) && /Authorized representative \(full legal name\)/i.test(d.text) && d.text.includes('I have read and agree to the Supplier Agreement') && d.text.includes('I confirm that I am authorized to bind the company I represent') && d.text.includes('I Accept'), d.text.slice(0, 160));
  ok('screen (English): no "English governs" note on an English page; the version shows as 1.0', !(await cdp.eval(`!!document.querySelector('[data-testid="nda-english-governs"]')`)) && d.text.includes('Version 1.0'));
  clean('NDA screen (English)');
  const steps = [];
  steps.push(await disabled());
  await setVal('[data-testid="nda-company"]', sup.name); await sleep(150); steps.push(await disabled());
  await setVal('[data-testid="nda-representative"]', 'Li Na'); await sleep(150); steps.push(await disabled());
  await tick('[data-testid="nda-agree"]'); await sleep(150); steps.push(await disabled());
  await tick('[data-testid="nda-authority"]'); await sleep(150); steps.push(await disabled());
  await setVal('[data-testid="nda-representative"]', ' '); await sleep(150); steps.push(await disabled());
  ok('"I Accept" stays disabled until both names are filled and both boxes ticked (and again when a name is cleared)', JSON.stringify(steps) === JSON.stringify([true, true, true, true, false, true]), JSON.stringify(steps));

  d = await visit('/supplier/nda', S3.jar, 'zh-CN');
  ok('screen (Chinese): the Chinese labels and the short note that the English version governs, then the English text', d.lang === 'zh-CN' && d.text.includes('本协议以英文版本为准') && d.text.includes('公司注册名称') && d.text.includes('授权代表') && d.text.includes('我接受') && squash(d.text).includes(squash(v1.body)) && (await cdp.eval(`!!document.querySelector('[data-testid="nda-english-governs"]')`)), d.text.slice(0, 200));
  clean('NDA screen (Chinese)');
  await setVal('[data-testid="nda-company"]', sup.name); await setVal('[data-testid="nda-representative"]', '李娜');
  await tick('[data-testid="nda-agree"]'); await tick('[data-testid="nda-authority"]'); await sleep(200);
  await tick('[data-testid="nda-accept"]');
  await waitFor(`location.pathname === '/supplier' && !/Loading…|加载中…/.test(document.body.innerText)`);
  const [r3] = await rowsOf(l3.id);
  ok('accepted through the Chinese page: page language zh-CN, text shown en-CA, names as typed, matching company name', r3?.page_language === 'zh-CN' && r3?.language_shown === 'en-CA' && r3?.representative_name === '李娜' && r3?.company_name_matches === true && r3?.nda_sha256 === APPROVED_SHA);
  d = await visit('/supplier/nda', S3.jar, 'zh-CN');
  ok('after accepting: the page says so and offers the signed copy (PDF)', (await cdp.eval(`!!document.querySelector('[data-testid="nda-accepted"]') && document.querySelectorAll('[data-testid="nda-pdf-link"]').length === 1 && document.querySelector('[data-testid="nda-pdf-link"]').getAttribute('href') === '/api/supplier/nda/pdf?id=${r3?.id}'`)));

  d = await visit('/admin/sourcing/supplier-access', A.jar);
  const adminView = await cdp.eval(`(() => { const rows = [...document.querySelectorAll('[data-testid="nda-acceptance-row"]')]; const row = (id) => rows.find((r) => r.innerHTML.includes(id)); return { n: rows.length, flag2: !!row(${JSON.stringify(r2.id)})?.querySelector('[data-testid="nda-name-differs"]'), flag1: !!row(${JSON.stringify(r1.id)})?.querySelector('[data-testid="nda-name-differs"]'), csv: document.querySelector('[data-testid="nda-export-csv"]')?.getAttribute('href') }; })()`);
  ok('admin page: the acceptances list, "Company name differs" on the mismatched one only, and Export CSV', adminView.n >= 3 && adminView.flag2 === true && adminView.flag1 === false && adminView.csv === '/api/admin/nda-acceptances?format=csv', JSON.stringify(adminView));
  clean('admin Supplier access with acceptances');

  d = await visit('/privacy', null, 'en-CA');
  ok('privacy page (English): the acceptance-records line', d.text.includes('Supplier agreement acceptance records include the name, email, IP address, date and agreement version, and are kept as evidence of the agreement.'));
  d = await visit('/privacy', null, 'fr-CA');
  ok('privacy page (French): the same line in French', d.lang === 'fr-CA' && d.text.includes('comprennent le nom, l’adresse courriel, l’adresse IP, la date et la version'));

  // ---- A new published version forces re-acceptance; the old copy stays the old text ----------------------------------------
  const v2 = await h.publishNda(admA, ['en-CA']);
  const closed = await call('GET', '/api/supplier/rfqs', S1.cookie);
  ok('new version: RFQs closed again until it is accepted (nda_required)', closed.status === 403 && closed.j.code === 'nda_required');
  const n2 = await call('GET', '/api/supplier/nda', S1.cookie);
  ok('new version: the screen asks again; the older signed copy is still listed', n2.j.version === v2.version && n2.j.accepted === false && n2.j.acceptances?.some((x) => x.id === r1.id));
  const acc4 = await call('POST', '/api/supplier/nda/accept', S1.cookie, acceptBody(n2.j.texts[0].id, { company_name: sup.name, representative_name: 'Jane Q. Supplier' }), { ip: '203.0.113.10' });
  const rows1 = await rowsOf(l1.id);
  const v2row = (await a.from('nda_versions').select('body_sha256').eq('id', n2.j.texts[0].id).single()).data;
  ok('new version: accepted again; RFQs open; two records kept, the new one with the new text\'s hash', acc4.status === 201 && (await call('GET', '/api/supplier/rfqs', S1.cookie)).status === 200 && rows1.length === 2 && rows1[1].version === v2.version && rows1[1].nda_sha256 === v2row.body_sha256 && rows1[1].nda_sha256 !== APPROVED_SHA);
  const old = await getPdf(`/api/supplier/nda/pdf?id=${r1.id}`, S1.cookie);
  const oldT = await pdfText(old.buf);
  ok('new version: the old signed copy is still the 1.0 text with the 1.0 details', old.status === 200 && pdfBody(oldT.text, '1.0', utcStamp(r1.accepted_at)).includes(squash(v1.body)) && squash(oldT.text).includes(APPROVED_SHA));
} catch (e) {
  ok('the test ran to the end', false, e?.stack?.split('\n').slice(0, 3).join(' ') ?? String(e));
} finally {
  try { if (chrome) chrome.kill('SIGKILL'); } catch { /* already gone */ }
  await sleep(500);
  if (profile) try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* Chrome still closing */ }
  await h.cleanup();
  const { data: left } = await h.a.from('nda_versions').select('version').not('published_at', 'is', null).order('version', { ascending: false }).limit(1);
  ok('cleaned up: version 1.0 is the current version again (this run\'s ZZ version removed)', left?.[0]?.version === 1, `${left?.[0]?.version}`);
}
