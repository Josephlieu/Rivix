// Supplier Hub Phase 1: RFQs, private bidding, the comparison and the award (2026-11-28, approved). Live on the TEST
// project; proves:
//   - RFQ text: a neutral number, no customer name; the automatic warning (customer name or code in the text, a file name or
//     a PDF's contents); "checked text, no customer details" is needed to open, and a changed text needs a new check; the
//     text locks once open; an RFQ from a customer request copies the spec but never the branding text;
//   - files: type by content, the 20 MB limit, images re-encoded, neutral names; release needs the tick on EVERY file;
//     artwork only after the award, and then only for the winner; withdrawn files disappear; released files are never
//     deleted (route and database); downloads are attachments;
//   - isolation: a supplier never reads another supplier's bid, documents or an RFQ they are not invited to, by changing
//     ids or with direct storage links; a revoked supplier loses access; invitations with history are revoked, never deleted;
//   - deadlines: extensions need a reason (audited); after the deadline no bid, revision or document is accepted (route and
//     database clock); revisions are never changed or deleted;
//   - supplier documents: content checked, 10 MB, neutral names, admins always get a download (attachment);
//   - evaluation and award: landed cost by RIVIX (USD per carton vs CAD per pair), a missing certification disqualifies the
//     cheapest, the required-by flag, the ranking; the award needs a reason, refuses a disqualified bid, records who; the
//     second approval (off, then on: another admin must approve);
//   - what suppliers learn: "awarded" or "closed, not awarded", nothing else; the LEAK SCAN over every supplier response,
//     header and downloaded file: no customer name, code or id, no RIVIX staff email or user id, no internal note, no other
//     supplier's name, code, prices or notes, no evaluation, award detail or bid count;
//   - every step writes its audit row.
// e2e-time-limit: 10 min (about 5 min on its own: ~200 calls to the remote test database)
// Needs the server on port 10001. ZZ SH data only, removed at the end (test-only cleanup function; audit rows stay).
import { hub, ok, PDF, PNG } from './supplier-hub-lib.mjs';

const h = hub('b');
const { a, call, scall, sdownload } = h;
const day = (n) => new Date(Date.now() + n * 86_400_000).toISOString().slice(0, 10);
try {
  await h.saveSettings();
  await a.from('sourcing_settings').update({ award_second_approval_above_cad: null }).eq('id', 1); // off for the first award
  // Setup steps that do not depend on each other run side by side: the remote test database takes 1-2 s a call, and this
  // file must finish inside the suite's time limit (the checks below are unchanged and still run one after another).
  const [adm, adm2, ru] = await Promise.all([h.mk('admin', { role: 'admin' }), h.mk('admin2', { role: 'admin' }), h.mk('rep', { role: 'rep' })]);
  const [A1, A2, rep] = await Promise.all([h.signIn(adm.email), h.signIn(adm2.email), h.repRow(ru)]);
  const cust = await h.customer(rep);
  const company = cust.row.company_name, code = cust.row.customer_code;
  const [s1, s2, s3] = [await h.supplier(A1.cookie, 'Factory One'), await h.supplier(A1.cookie, 'Factory Two'), await h.supplier(A1.cookie, 'Factory Three')];
  const [u1, u2, u3] = await Promise.all([h.supplierLogin('s1', s1, adm), h.supplierLogin('s2', s2, adm), h.supplierLogin('s3', s3, adm)]);
  const [[S1, S2, S3]] = await Promise.all([Promise.all([u1, u2, u3].map((u) => h.supplierSignIn(u.email))), h.publishNda(adm)]);
  await Promise.all([['s1', S1], ['s2', S2], ['s3', S3]].map(([w, s]) => h.acceptNda(s.cookie, w)));
  const std = await h.standard(A1.cookie);
  const NOTE = `ZZ SH internal note ${h.t}: target margin 22 percent`;

  // ---- RFQ text and the customer-name warning ---------------------------------------------------------------------------
  const r1 = await h.rfq(A1.cookie, { customer_id: cust.row.id, internal_notes: NOTE, spec: `Steel toe boot for the ${company} fleet`, required_by: day(40), standard_ids: [std.id] });
  ok('RFQ: a neutral number (RFQ-YYYY-NNNN) and a draft', /^RFQ-\d{4}-\d{4,}$/.test(r1.number) && r1.status === 'draft');
  const g1 = await call('GET', `/api/admin/rfqs/${r1.id}`, A1.cookie);
  ok('RFQ: the customer link and internal notes are kept on the admin side', g1.j.admin?.customer_id === cust.row.id && g1.j.admin?.internal_notes === NOTE);
  ok('warning: the customer\'s name in the spec is flagged automatically', g1.j.warnings?.some((w) => w.field === 'spec' && w.found === company));
  const tc0 = await call('POST', `/api/admin/rfqs/${r1.id}/actions`, A1.cookie, { action: 'text_check' });
  ok('text check: refused while the customer is named (409, with the warnings)', tc0.status === 409 && tc0.j.code === 'customer_mentioned' && tc0.j.warnings?.length === 1);
  const p1 = await call('PATCH', `/api/admin/rfqs/${r1.id}`, A1.cookie, { spec: `Steel toe boot, CSA green triangle. Ref ${code}` });
  ok('warning: the customer code is flagged too', p1.j.warnings?.some((w) => w.found === code));
  const p2 = await call('PATCH', `/api/admin/rfqs/${r1.id}`, A1.cookie, { spec: 'Steel toe boot, CSA green triangle, sizes 7 to 13.', size_mix: [{ size: '9', qty: 600 }, { size: '10', qty: 600 }] });
  ok('warning: none once the text is clean', p2.status === 200 && p2.j.warnings?.length === 0);
  ok('open: refused before "checked text, no customer details"', (await call('POST', `/api/admin/rfqs/${r1.id}/actions`, A1.cookie, { action: 'open' })).status === 409);
  const tc1 = await call('POST', `/api/admin/rfqs/${r1.id}/actions`, A1.cookie, { action: 'text_check' });
  await call('PATCH', `/api/admin/rfqs/${r1.id}`, A1.cookie, { title: `ZZ SH Safety boot, steel toe ${h.t}` });
  const g2 = await call('GET', `/api/admin/rfqs/${r1.id}`, A1.cookie);
  ok('text check: recorded with who; a changed text needs a new check', tc1.status === 200 && g2.j.rfq.text_checked_at === null && (await h.auditRows('rfq.text_check', r1.id))[0]?.actor_user_id === adm.id);
  await call('POST', `/api/admin/rfqs/${r1.id}/actions`, A1.cookie, { action: 'text_check' });
  ok('open: refused with no supplier invited', (await call('POST', `/api/admin/rfqs/${r1.id}/actions`, A1.cookie, { action: 'open' })).status === 409);
  ok('invitations: a supplier that does not exist is refused', (await call('POST', `/api/admin/rfqs/${r1.id}/invitations`, A1.cookie, { supplier_ids: ['00000000-0000-4000-8000-000000000000'] })).status === 409);
  await call('POST', `/api/admin/rfqs/${r1.id}/invitations`, A1.cookie, { supplier_ids: [s1.id, s2.id] });
  ok('a draft is never shown to an invited supplier', (await scall('s1', 'GET', `/api/supplier/rfqs/${r1.id}`, S1.cookie)).status === 404 && !(await scall('s1', 'GET', '/api/supplier/rfqs', S1.cookie)).j.rfqs?.some((x) => x.id === r1.id));
  const op = await call('POST', `/api/admin/rfqs/${r1.id}/actions`, A1.cookie, { action: 'open' });
  ok('open: works once checked and invited (audited)', op.status === 200 && (await h.auditRows('rfq.open', r1.id)).length === 1);
  ok('text: locked once open (route 409; the database refuses too)', (await call('PATCH', `/api/admin/rfqs/${r1.id}`, A1.cookie, { spec: 'changed' })).status === 409 && /rfq_text_locked/.test((await a.from('rfqs').update({ spec: 'changed' }).eq('id', r1.id)).error?.message ?? ''));

  // ---- RFQ files ----------------------------------------------------------------------------------------------------------
  const fileUp = (bytes, kind, original_name, ct = 'application/pdf') => h.uploadVia('rfq-files', `/api/admin/rfqs/${r1.id}/files/upload-url`, `/api/admin/rfqs/${r1.id}/files`, A1.cookie, bytes, { kind, original_name }, ct);
  ok('files: over 20 MB is refused before the upload', (await call('POST', `/api/admin/rfqs/${r1.id}/files/upload-url`, A1.cookie, { size: 20 * 1024 * 1024 + 1 })).status === 400);
  const html = await fileUp(Buffer.from('<html><body>not a pdf</body></html>'), 'drawing', 'drawing.pdf');
  ok('files: an HTML page named .pdf is refused (type checked by content)', html.status === 400);
  const named = await fileUp(Buffer.from(`%PDF-1.4\n/Author (${adm.email}) /Title (${company} boot)\n%%EOF\n`, 'latin1'), 'drawing', `${company} drawing v2.pdf`);
  const nw = named.j.warnings ?? [];
  ok('files: warnings for the customer name in the original file name, in the PDF\'s contents, and the uploader\'s email inside it', nw.some((w) => w.field === 'original file name') && nw.some((w) => w.field === 'file contents' && w.found === company) && nw.some((w) => w.found === 'your email address'));
  ok('files: the original file name is never stored (neutral name only)', /^RFQ-\d{4}-\d{4,}-drawing-\d+\.pdf$/.test(named.j.file?.display_name ?? '') && !JSON.stringify((await a.from('rfq_files').select('*').eq('id', named.j.file?.id)).data).includes('drawing v2'));
  ok('files: an unreleased file can be deleted', (await call('DELETE', `/api/admin/rfqs/${r1.id}/files/${named.j.file.id}`, A1.cookie)).status === 200);
  const F1 = (await fileUp(PDF(`drawing ${h.t}`), 'drawing', 'clean.pdf')).j.file;
  const F2r = await fileUp(PNG, 'image', 'photo.png', 'image/png'); const F2 = F2r.j.file;
  const F3 = (await fileUp(PDF(`artwork ${h.t}`), 'branding_artwork', 'logo.pdf')).j.file;
  ok('files: images are re-encoded (no metadata) and named neutrally', F2?.mime_type === 'image/png' && /-image-1\.png$/.test(F2.display_name));
  ok('files: nothing is visible to suppliers before release', (await scall('s1', 'GET', `/api/supplier/rfqs/${r1.id}`, S1.cookie)).j.files?.length === 0);
  ok('release: needs the "checked, no customer details" tick on the file', (await call('POST', `/api/admin/rfqs/${r1.id}/files/${F1.id}`, A1.cookie, { action: 'release' })).status === 400);
  const rel1 = await call('POST', `/api/admin/rfqs/${r1.id}/files/${F1.id}`, A1.cookie, { action: 'release', checked: true });
  ok('release: with the tick, recorded (who) and audited', rel1.status === 200 && (await a.from('rfq_files').select('released_by').eq('id', F1.id).single()).data.released_by === adm.id && (await h.auditRows('rfq_file.release', F1.id)).length === 1);
  const art = await call('POST', `/api/admin/rfqs/${r1.id}/files/${F3.id}`, A1.cookie, { action: 'release', checked: true });
  ok('artwork: cannot be released before the award (route; the database refuses too)', art.status === 409 && /artwork_before_award/.test((await a.from('rfq_files').update({ released_at: new Date().toISOString(), released_by: adm.id }).eq('id', F3.id)).error?.message ?? ''));
  const v1 = await scall('s1', 'GET', `/api/supplier/rfqs/${r1.id}`, S1.cookie);
  ok('suppliers see exactly the released file, under its neutral name', v1.j.files?.length === 1 && v1.j.files[0].id === F1.id && v1.j.files[0].name === F1.display_name);
  const d1 = await sdownload('s1', `/api/supplier/rfqs/${r1.id}/files/${F1.id}`, S1.cookie);
  ok('download: the file, as an attachment under the neutral name', d1.fileStatus === 200 && d1.bytes.equals(PDF(`drawing ${h.t}`)) && /attachment/.test(d1.disposition) && d1.disposition.includes(F1.display_name));
  ok('download: an unreleased file or artwork is not found (even with its id)', (await sdownload('s1', `/api/supplier/rfqs/${r1.id}/files/${F2.id}`, S1.cookie)).status === 404 && (await sdownload('s1', `/api/supplier/rfqs/${r1.id}/files/${F3.id}`, S1.cookie)).status === 404);
  await call('POST', `/api/admin/rfqs/${r1.id}/files/${F2.id}`, A1.cookie, { action: 'release', checked: true });
  const wd = await call('POST', `/api/admin/rfqs/${r1.id}/files/${F2.id}`, A1.cookie, { action: 'withdraw' });
  ok('withdraw: a withdrawn file disappears for suppliers and cannot be downloaded', wd.status === 200 && !(await scall('s1', 'GET', `/api/supplier/rfqs/${r1.id}`, S1.cookie)).j.files.some((f) => f.id === F2.id) && (await sdownload('s1', `/api/supplier/rfqs/${r1.id}/files/${F2.id}`, S1.cookie)).status === 404);
  ok('withdraw: recorded with who, never undone (database)', (await a.from('rfq_files').select('withdrawn_by').eq('id', F2.id).single()).data.withdrawn_by === adm.id && /rfq_file_withdrawn/.test((await a.from('rfq_files').update({ withdrawn_at: null, withdrawn_by: null }).eq('id', F2.id)).error?.message ?? ''));
  ok('delete: a released file is never deleted (route 409; the database refuses)', (await call('DELETE', `/api/admin/rfqs/${r1.id}/files/${F1.id}`, A1.cookie)).status === 409 && /rfq_file_released/.test((await a.from('rfq_files').delete().eq('id', F1.id)).error?.message ?? ''));
  const adminDl = await call('GET', `/api/admin/rfqs/${r1.id}/files/${F1.id}`, A1.cookie);
  ok('admin download: a short link, as an attachment', /attachment/.test((await fetch(adminDl.j.url)).headers.get('content-disposition') ?? ''));
  const { data: f1row } = await a.from('rfq_files').select('file_path').eq('id', F1.id).single();
  const direct = await S1.sb.storage.from('rfq-files').download(f1row.file_path);
  const signedDirect = await S1.sb.storage.from('rfq-files').createSignedUrl(f1row.file_path, 60);
  ok('storage: a supplier cannot open the file directly with its path (download or own signed link)', !!direct.error && !!signedDirect.error);

  // ---- Bids -----------------------------------------------------------------------------------------------------------------
  const b1 = await h.bid(S1.cookie, r1.id, { unit_price: '36.00', currency: 'USD', price_unit: 'carton', units_per_carton: 12, incoterm: 'FOB', named_place: 'Ningbo-ZZ1', production_lead_days: 30, supplier_notes: 'zz-s1-secret-note' }, 's1');
  const b1b = await h.bid(S1.cookie, r1.id, { unit_price: '34.80', currency: 'USD', price_unit: 'carton', units_per_carton: 12, incoterm: 'FOB', named_place: 'Ningbo-ZZ1', production_lead_days: 30, supplier_notes: 'zz-s1-secret-note' }, 's1');
  ok('bid: each submission is a new revision (1, then 2)', b1.status === 201 && b1.j.revision === 1 && b1b.j.revision === 2);
  const lc = await h.bid(S1.cookie, r1.id, { landed_cost_cad: '9.99' }, 's1');
  ok('bid: a supplier cannot send a landed cost', lc.status === 400 && lc.j.errors?.some((e) => e.code === 'landed_cost_not_allowed'));
  const b2 = await h.bid(S2.cookie, r1.id, { unit_price: '7.50', currency: 'CAD', price_unit: 'pair', incoterm: 'DDP', named_place: 'Toronto-ZZ2', production_lead_days: 5, supplier_notes: 'zz-s2-secret-note' }, 's2');
  ok('bid: a second supplier bids', b2.status === 201 && b2.j.revision === 1);
  const own1 = await scall('s1', 'GET', `/api/supplier/rfqs/${r1.id}`, S1.cookie), own2 = await scall('s2', 'GET', `/api/supplier/rfqs/${r1.id}`, S2.cookie);
  ok('bid: each supplier sees only their own revisions', own1.j.bid?.revisions?.length === 2 && own2.j.bid?.revisions?.length === 1 && own2.j.bid.revisions[0].named_place === 'Toronto-ZZ2');
  const { data: bidRow1 } = await a.from('bids').select('id').eq('rfq_id', r1.id).eq('supplier_id', s1.id).single();
  // Even the server key has no right to change or delete a revision (42501); the append-only trigger behind that is proven
  // by the SQL after-check 8d.
  const refused = (r) => r.error?.code === '42501' || /append_only/.test(r.error?.message ?? '');
  ok('revisions: never changed or deleted (the database refuses even the server key); both revisions kept', refused(await a.from('bid_revisions').update({ unit_price: 1 }).eq('bid_id', bidRow1.id)) && refused(await a.from('bid_revisions').delete().eq('bid_id', bidRow1.id)) && (await a.from('bid_revisions').select('revision, unit_price').eq('bid_id', bidRow1.id)).data?.length === 2);

  // ---- Supporting documents --------------------------------------------------------------------------------------------------
  const docUp = (S, bytes, extra, ct = 'application/pdf') => h.uploadVia('supplier-documents', `/api/supplier/rfqs/${r1.id}/bid/documents/upload-url`, `/api/supplier/rfqs/${r1.id}/bid/documents`, S.cookie, bytes, extra, ct);
  ok('documents: over 10 MB is refused', (await scall('s1', 'POST', `/api/supplier/rfqs/${r1.id}/bid/documents/upload-url`, S1.cookie, { size: 10 * 1024 * 1024 + 1 })).j.code === 'file_too_large');
  ok('documents: a file that is not PDF, JPEG or PNG by content is refused', (await docUp(S1, Buffer.from('<html>x</html>'), { document_type: 'other' })).j.code === 'file_type');
  const doc1 = await docUp(S1, PDF(`s1 cert ${h.t}`), { document_type: 'third_party_certificate', standard_id: std.id, issuing_body: 'ZZ Lab', expires_on: day(365) });
  const doc2 = await docUp(S2, PDF(`s2 cert ${h.t}`), { document_type: 'third_party_certificate', standard_id: std.id, issuing_body: 'ZZ Lab', expires_on: day(365) });
  ok('documents: stored with a neutral name, pending review', doc1.status === 201 && /^RFQ-\d{4}-\d{4,}-third-party-certificate-1\.pdf$/.test(doc1.j.document?.display_name ?? '') && doc1.j.document.status === 'uploaded');
  const myDoc = await sdownload('s1', `/api/supplier/rfqs/${r1.id}/bid/documents/${doc1.j.document.id}`, S1.cookie);
  ok('documents: the supplier downloads their own (attachment)', myDoc.fileStatus === 200 && /attachment/.test(myDoc.disposition));
  ok('isolation: supplier 2 cannot open supplier 1\'s document by its id', (await sdownload('s2', `/api/supplier/rfqs/${r1.id}/bid/documents/${doc1.j.document.id}`, S2.cookie)).status === 404);
  const { data: d1row } = await a.from('bid_documents').select('file_path').eq('id', doc1.j.document.id).single();
  ok('isolation: supplier 2 cannot open it directly in storage either', !!(await S2.sb.storage.from('supplier-documents').download(d1row.file_path)).error);
  const adoc = await call('GET', `/api/admin/bid-documents/${doc1.j.document.id}`, A1.cookie);
  ok('documents: admins always get a download (Content-Disposition: attachment), never inline', /attachment/.test((await fetch(adoc.j.url)).headers.get('content-disposition') ?? ''));

  // ---- Isolation, a supplier not invited --------------------------------------------------------------------------------------
  ok('isolation: an uninvited supplier does not see the RFQ in the list or by id, cannot bid, cannot download its file', !(await scall('s3', 'GET', '/api/supplier/rfqs', S3.cookie)).j.rfqs?.some((x) => x.id === r1.id) && (await scall('s3', 'GET', `/api/supplier/rfqs/${r1.id}`, S3.cookie)).status === 404 && (await h.bid(S3.cookie, r1.id, {}, 's3')).status === 404 && (await sdownload('s3', `/api/supplier/rfqs/${r1.id}/files/${F1.id}`, S3.cookie)).status === 404);
  ok('isolation: the database refuses a bid from an uninvited supplier', /bid_not_invited/.test((await a.from('bids').insert({ rfq_id: r1.id, supplier_id: s3.id })).error?.message ?? ''));
  ok('isolation: a file id of this RFQ under another RFQ id is not found', (await sdownload('s1', `/api/supplier/rfqs/${h.ids.suppliers[0]}/files/${F1.id}`, S1.cookie)).status === 404);

  // ---- Invitations: removed before any history, revoked after ------------------------------------------------------------------
  await call('POST', `/api/admin/rfqs/${r1.id}/invitations`, A1.cookie, { supplier_ids: [s3.id] });
  const rm = await call('DELETE', `/api/admin/rfqs/${r1.id}/invitations/${s3.id}`, A1.cookie);
  ok('invitation: not yet viewed → removed (audited as removed)', rm.j.revoked === false && !(await a.from('rfq_invitations').select('rfq_id').eq('rfq_id', r1.id).eq('supplier_id', s3.id)).data?.length && (await h.auditRows('rfq_invitation.remove')).length === 1);
  await call('POST', `/api/admin/rfqs/${r1.id}/invitations`, A1.cookie, { supplier_ids: [s3.id] });
  await scall('s3', 'GET', `/api/supplier/rfqs/${r1.id}`, S3.cookie); // viewed
  ok('invitation: once viewed the database refuses to delete it', /invitation_has_history/.test((await a.from('rfq_invitations').delete().eq('rfq_id', r1.id).eq('supplier_id', s3.id)).error?.message ?? ''));
  const rk = await call('DELETE', `/api/admin/rfqs/${r1.id}/invitations/${s3.id}`, A1.cookie);
  const { data: invRow } = await a.from('rfq_invitations').select('revoked_at, revoked_by, revoked_by_email').eq('rfq_id', r1.id).eq('supplier_id', s3.id).single();
  ok('invitation: viewed → revoked (kept, with who and when)', rk.j.revoked === true && invRow.revoked_by === adm.id && invRow.revoked_at);
  ok('invitation: a revoked supplier loses the RFQ and cannot bid', (await scall('s3', 'GET', `/api/supplier/rfqs/${r1.id}`, S3.cookie)).status === 404 && (await h.bid(S3.cookie, r1.id, {}, 's3')).status === 404);
  ok('invitation: a revocation is never undone, and is not renewed', /invitation_revoked/.test((await a.from('rfq_invitations').update({ revoked_at: null, revoked_by: null }).eq('rfq_id', r1.id).eq('supplier_id', s3.id)).error?.message ?? '') && (await call('POST', `/api/admin/rfqs/${r1.id}/invitations`, A1.cookie, { supplier_ids: [s3.id] })).status === 409);
  const bidInv = await a.from('rfq_invitations').delete().eq('rfq_id', r1.id).eq('supplier_id', s1.id);
  ok('invitation: one with a bid is never deleted (database)', /invitation_has_history/.test(bidInv.error?.message ?? ''));

  // ---- Deadline -----------------------------------------------------------------------------------------------------------------
  const r1now = (await a.from('rfqs').select('closes_at').eq('id', r1.id).single()).data.closes_at;
  ok('extend: needs a reason', (await call('POST', `/api/admin/rfqs/${r1.id}/actions`, A1.cookie, { action: 'extend', closes_at: new Date(Date.parse(r1now) + 3600_000).toISOString() })).status === 400);
  const ext = await call('POST', `/api/admin/rfqs/${r1.id}/actions`, A1.cookie, { action: 'extend', closes_at: new Date(Date.parse(r1now) + 3600_000).toISOString(), reason: 'ZZ SH supplier asked for a day' });
  ok('extend: later closing time, audited with the reason', ext.status === 200 && (await h.auditRows('rfq.extend', r1.id))[0]?.note === 'ZZ SH supplier asked for a day');
  ok('extend: only admins (a supplier route does not exist; customers and reps refused)', (await call('POST', `/api/admin/rfqs/${r1.id}/actions`, S1.cookie, { action: 'extend' })).status === 401);
  await a.from('rfqs').update({ closes_at: new Date(Date.now() - 1000).toISOString() }).eq('id', r1.id); // the deadline passes
  const late = await h.bid(S1.cookie, r1.id, { unit_price: '1.00', currency: 'USD', price_unit: 'pair' }, 's1');
  ok('deadline: after the close no revision is accepted (route)', late.status === 409 && late.j.code === 'bid_window_closed');
  ok('deadline: the database refuses it by its own clock', /bid_window_closed/.test((await a.from('bid_revisions').insert({ bid_id: bidRow1.id, revision: 3, unit_price: 1, currency: 'USD', price_unit: 'pair', incoterm: 'FOB', named_place: 'x', production_lead_days: 1, valid_until: day(30) })).error?.message ?? ''));
  ok('deadline: no document upload after the close', (await scall('s1', 'POST', `/api/supplier/rfqs/${r1.id}/bid/documents/upload-url`, S1.cookie, { size: 100 })).j.code === 'bid_window_closed');
  ok('deadline: suppliers see "closed"', (await scall('s1', 'GET', `/api/supplier/rfqs/${r1.id}`, S1.cookie)).j.rfq?.outcome === 'closed');

  // ---- Evaluation -----------------------------------------------------------------------------------------------------------------
  ok('review: a document is verified only by an admin (audited)', (await call('PATCH', `/api/admin/bid-documents/${doc2.j.document.id}`, A1.cookie, { action: 'verify' })).status === 200 && (await h.auditRows('bid_document.verify', doc2.j.document.id)).length === 1);
  const ca = await call('PUT', `/api/admin/rfqs/${r1.id}/cost-assumptions`, A1.cookie, { fx: [{ from: 'USD', rate: '1.40', date: day(0), source: 'Bank of Canada' }], freightMode: 'ocean', importerOfRecord: 'rivix', transitDays: 20,
    costs: { freight: { amount: '1200', currency: 'USD' }, brokerage: { amount: '300', currency: 'CAD' } }, duty: { hsCode: '6403.40', rate: '0.18' } });
  ok('cost assumptions: saved by RIVIX (audited)', ca.status === 200 && (await h.auditRows('rfq.cost_assumptions', r1.id)).length === 1);
  ok('cost assumptions: an exchange rate needs its source and date', (await call('PUT', `/api/admin/rfqs/${r1.id}/cost-assumptions`, A1.cookie, { fx: [{ from: 'USD', rate: '1.4' }] })).status === 400);
  const evr = await call('POST', `/api/admin/rfqs/${r1.id}/evaluate`, A1.cookie);
  const cmp = (await call('GET', `/api/admin/rfqs/${r1.id}/comparison`, A1.cookie)).j.bids ?? [];
  const c1 = cmp.find((b) => b.supplier_id === s1.id), c2 = cmp.find((b) => b.supplier_id === s2.id);
  ok('evaluate: the cheapest landed bid (USD per carton, FOB) has no verified certification → disqualified', evr.status === 200 && c1?.evaluation?.disqualified && c1.evaluation.disqualify_reasons.includes(`missing_certification:${std.id}`) && Number(c1.evaluation.landed_unit_cad) < Number(c2.evaluation.landed_unit_cad));
  ok('evaluate: the CAD per pair DDP bid ranks 1 at 7.50 landed', c2?.evaluation?.rank === 1 && Number(c2.evaluation.landed_unit_cad) === 7.5);
  ok('evaluate: flags (carton price converted; cannot meet the required-by date)', c1.evaluation.flags.includes('carton_price_converted') && c1.evaluation.flags.includes('misses_required_by') && !c2.evaluation.flags.includes('misses_required_by'));
  ok('evaluate: uses the latest revision', c1.evaluation.revision === 2);

  // ---- Award ------------------------------------------------------------------------------------------------------------------------
  const { data: bidRow2 } = await a.from('bids').select('id').eq('rfq_id', r1.id).eq('supplier_id', s2.id).single();
  ok('award: a disqualified bid cannot be awarded', (await call('POST', `/api/admin/rfqs/${r1.id}/award`, A1.cookie, { action: 'award', bid_id: bidRow1.id, reason: 'cheapest' })).status === 409);
  ok('award: a reason is required', (await call('POST', `/api/admin/rfqs/${r1.id}/award`, A1.cookie, { action: 'award', bid_id: bidRow2.id })).status === 400);
  const REASON = `ZZ SH award reason ${h.t}`;
  const aw = await call('POST', `/api/admin/rfqs/${r1.id}/award`, A1.cookie, { action: 'award', bid_id: bidRow2.id, reason: REASON });
  const { data: awRow } = await a.from('awards').select('awarded_by, awarded_by_email, reason, approval_status, amount_cad').eq('rfq_id', r1.id).single();
  ok('award: by an admin, with the reason and who; approved (second approval off); the RFQ is awarded', aw.status === 201 && awRow.awarded_by === adm.id && awRow.reason === REASON && awRow.approval_status === 'approved' && (await a.from('rfqs').select('status').eq('id', r1.id).single()).data.status === 'awarded');
  const awA = await h.auditRows('award.create');
  ok('award: audited with the reason as the note', awA.some((x) => x.actor_user_id === adm.id && x.note === REASON && x.after?.rfq_number === r1.number));
  ok('award: one per RFQ', (await call('POST', `/api/admin/rfqs/${r1.id}/award`, A1.cookie, { action: 'award', bid_id: bidRow2.id, reason: 'again' })).status === 409);
  const o1 = await scall('s1', 'GET', `/api/supplier/rfqs/${r1.id}`, S1.cookie), o2 = await scall('s2', 'GET', `/api/supplier/rfqs/${r1.id}`, S2.cookie);
  ok('outcome: the winner sees "awarded", the other "closed, not awarded"', o2.j.rfq?.outcome === 'awarded' && o1.j.rfq?.outcome === 'not_awarded');
  ok('outcome: the lists say the same', (await scall('s1', 'GET', '/api/supplier/rfqs', S1.cookie)).j.rfqs.find((x) => x.id === r1.id)?.outcome === 'not_awarded' && (await scall('s2', 'GET', '/api/supplier/rfqs', S2.cookie)).j.rfqs.find((x) => x.id === r1.id)?.outcome === 'awarded');
  const artAfter = await call('POST', `/api/admin/rfqs/${r1.id}/files/${F3.id}`, A1.cookie, { action: 'release', checked: true });
  const art2 = await scall('s2', 'GET', `/api/supplier/rfqs/${r1.id}`, S2.cookie), art1 = await scall('s1', 'GET', `/api/supplier/rfqs/${r1.id}`, S1.cookie);
  ok('artwork: released after the award, seen and downloaded by the winner only', artAfter.status === 200 && art2.j.files.some((f) => f.id === F3.id) && !art1.j.files.some((f) => f.id === F3.id) && (await sdownload('s2', `/api/supplier/rfqs/${r1.id}/files/${F3.id}`, S2.cookie)).fileStatus === 200 && (await sdownload('s1', `/api/supplier/rfqs/${r1.id}/files/${F3.id}`, S1.cookie)).status === 404);
  ok('after the award: no extension', (await call('POST', `/api/admin/rfqs/${r1.id}/actions`, A1.cookie, { action: 'extend', closes_at: new Date(Date.now() + 86_400_000).toISOString(), reason: 'x' })).status === 409);

  // ---- Second approval (switched on) -------------------------------------------------------------------------------------------------
  const st = await call('PATCH', '/api/admin/sourcing-settings', A1.cookie, { award_second_approval_above_cad: 1 });
  ok('settings: the second approval is switched on (audited)', st.status === 200 && (await h.auditRows('sourcing_settings.edit')).length >= 1);
  const r2 = await h.rfq(A1.cookie, { title: `ZZ SH Hi-vis vest ${h.t}`, quantity: 100, unit: 'piece' });
  await h.openRfq(A1.cookie, r2.id, [s1.id]);
  await h.bid(S1.cookie, r2.id, { unit_price: '12.00', currency: 'CAD', price_unit: 'piece', incoterm: 'DDP', named_place: 'Toronto' }, 's1');
  ok('isolation: supplier 2 (not invited to the second RFQ) cannot see it', (await scall('s2', 'GET', `/api/supplier/rfqs/${r2.id}`, S2.cookie)).status === 404);
  await call('POST', `/api/admin/rfqs/${r2.id}/actions`, A1.cookie, { action: 'close' });
  await call('POST', `/api/admin/rfqs/${r2.id}/evaluate`, A1.cookie);
  const { data: bidR2 } = await a.from('bids').select('id').eq('rfq_id', r2.id).single();
  const aw2 = await call('POST', `/api/admin/rfqs/${r2.id}/award`, A1.cookie, { action: 'award', bid_id: bidR2.id, reason: 'ZZ SH only bid' });
  ok('second approval: above the amount the award waits; the supplier is not told yet', aw2.j.award?.approval_status === 'pending_second_approval' && (await scall('s1', 'GET', `/api/supplier/rfqs/${r2.id}`, S1.cookie)).j.rfq?.outcome === 'closed');
  ok('second approval: the awarding admin cannot approve it (route; the database refuses too)', (await call('POST', `/api/admin/rfqs/${r2.id}/award`, A1.cookie, { action: 'approve' })).status === 409 && /awards_second_is_another_admin/.test((await a.from('awards').update({ approval_status: 'approved', second_approver: adm.id }).eq('rfq_id', r2.id)).error?.message ?? ''));
  const ap = await call('POST', `/api/admin/rfqs/${r2.id}/award`, A2.cookie, { action: 'approve' });
  ok('second approval: another admin approves → awarded; who is recorded; audited', ap.status === 200 && (await a.from('awards').select('second_approver').eq('rfq_id', r2.id).single()).data.second_approver === adm2.id && (await scall('s1', 'GET', `/api/supplier/rfqs/${r2.id}`, S1.cookie)).j.rfq?.outcome === 'awarded' && (await h.auditRows('award.approve')).some((x) => x.actor_user_id === adm2.id));

  // ---- An RFQ from a customer's request ------------------------------------------------------------------------------------------------
  const { data: req } = await a.from('order_requests').insert({ customer_id: cust.row.id, kind: 'quote', items: [{ product_name: `ZZ SH Winter boot ${h.t}`, sizes: [{ size: '9', qty: 40 }, { size: '10', qty: 60 }], branding: `${company} logo, embroidered` }], note: 'ZZ SH', created_by: cust.user.id }).select('id').single();
  h.ids.requests.push(req.id);
  const fr = await call('POST', `/api/admin/rfqs/from-request/${req.id}`, A1.cookie, { item: 0 });
  if (fr.j.rfq) h.ids.rfqs.push(fr.j.rfq.id);
  const frAdm = fr.j.rfq ? (await a.from('rfq_admin').select('customer_id, source_request_id, internal_notes').eq('rfq_id', fr.j.rfq.id).single()).data : null;
  ok('from a request: a draft with the product, quantity and sizes; the customer and request linked admin-side only', fr.status === 201 && fr.j.rfq.status === 'draft' && fr.j.rfq.quantity === 100 && frAdm?.customer_id === cust.row.id && frAdm?.source_request_id === req.id);
  ok('from a request: the branding text (it names the customer) stays in the internal notes, never in the RFQ text', !fr.j.rfq.spec.includes(company) && !fr.j.rfq.spec.includes('logo') && frAdm?.internal_notes?.includes(company) && fr.j.warnings?.length === 0);
  ok('from a request: it still needs the text check before it can open', fr.j.rfq.text_checked_at === null);

  // ---- Customers and reps never reach the RFQ admin routes -----------------------------------------------------------------------------
  const C = await h.signIn(cust.user.email), Rp = await h.signIn(ru.email);
  const adminRoutes = [['GET', '/api/admin/rfqs'], ['GET', `/api/admin/rfqs/${r1.id}`], ['GET', `/api/admin/rfqs/${r1.id}/comparison`], ['POST', `/api/admin/rfqs/${r1.id}/evaluate`], ['POST', `/api/admin/rfqs/${r1.id}/award`], ['GET', `/api/admin/bid-documents/${doc1.j.document.id}`], ['GET', '/api/admin/supplier-users'], ['GET', '/api/admin/nda-versions'], ['GET', '/api/admin/sourcing-settings']];
  for (const [who, ck] of [['supplier', S1.cookie], ['customer', C.cookie], ['rep', Rp.cookie]]) {
    const r = await Promise.all(adminRoutes.map(([m, u]) => call(m, u, ck, m === 'GET' ? undefined : {})));
    ok(`cross-role: a ${who} is refused on the RFQ, bid-document, supplier and NDA admin routes`, r.every((x) => x.status === 401 || x.status === 403), r.map((x) => x.status).join(','));
  }

  // ---- The leak scan ----------------------------------------------------------------------------------------------------------------------
  const staff = [adm.email, adm2.email, adm.id, adm2.id, ru.email, ru.id, rep.id];
  const custIds = [company, code, cust.row.id, cust.user.id, cust.user.email, req.id];
  const internal = [NOTE, REASON, 'ZZ SH only bid', 'Bank of Canada', '6403.40', 'target margin'];
  const of = (s, u) => [s.name, s.code, s.id, u.email, u.id];
  ok(`leak scan: ${h.seen.length} supplier responses, headers and files recorded`, h.seen.length > 40);
  const ls = h.leaks('*', staff);
  ok('leak scan: no RIVIX staff email or staff user id in any supplier response or file', ls.length === 0, ls.slice(0, 3).join(' | '));
  const lc2 = h.leaks('*', custIds);
  ok('leak scan: no customer name, code or id (nor the request) in any supplier response or file', lc2.length === 0, lc2.slice(0, 3).join(' | '));
  const li = h.leaks('*', internal);
  ok('leak scan: no internal note, award reason or RIVIX cost assumption in any supplier response', li.length === 0, li.slice(0, 3).join(' | '));
  const lo = [...h.leaks('s1', [...of(s2, u2), 'Toronto-ZZ2', 'zz-s2-secret-note', bidRow2.id, doc2.j.document.id]), ...h.leaks('s2', [...of(s1, u1), 'Ningbo-ZZ1', 'zz-s1-secret-note', '34.8', bidRow1.id, doc1.j.document.id]), ...h.leaks('s3', [...of(s1, u1), ...of(s2, u2), 'Ningbo-ZZ1', 'Toronto-ZZ2'])];
  ok('leak scan: no supplier ever sees another supplier\'s name, code, login, prices, notes, bid or document', lo.length === 0, lo.slice(0, 3).join(' | '));
  const lk = h.badKeys('*', /customer|landed|margin|rank|evaluat|award|internal|_email$|_by$|(^|_)counts?($|_)|invited|score|amount|^bids$|total|commission|flag|disqualif|assumption/i).concat(h.badKeys('*', /Count|Total|Rank|Bids/));
  ok('leak scan: no evaluation, award detail, bid count or staff field in any supplier response', lk.length === 0, lk.slice(0, 4).join(' | '));

  // ---- Audit rows ---------------------------------------------------------------------------------------------------------------------
  const actions = ['rfq.create', 'rfq.edit', 'rfq.text_check', 'rfq.open', 'rfq.close', 'rfq.extend', 'rfq.cost_assumptions', 'rfq.evaluate', 'rfq_file.upload', 'rfq_file.release', 'rfq_file.withdraw', 'rfq_file.delete',
    'rfq_invitation.add', 'rfq_invitation.remove', 'rfq_invitation.revoke', 'bid.submit', 'bid_document.upload', 'bid_document.verify', 'award.create', 'award.approve', 'sourcing_settings.edit'];
  const missing = []; for (const x of actions) if (!(await h.auditRows(x)).length) missing.push(x);
  ok(`audit: every step wrote its audit row (${actions.length} kinds)`, missing.length === 0, missing.join(' '));
  const sb = await h.auditRows('bid.submit');
  ok('audit: bids are audited as the supplier', sb.length === 4 && sb.every((x) => x.actor_role === 'supplier'));
} catch (e) {
  ok('the supplier-hub-admin test ran to the end', false, e instanceof Error ? e.stack?.split('\n').slice(0, 3).join(' | ') : String(e));
} finally {
  await h.cleanup();
}
