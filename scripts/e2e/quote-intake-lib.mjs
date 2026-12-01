// Shared helpers for the quote intake tests (2026-12-01). Not a test file itself (run-all.mjs runs *.test.mjs only).
// TEST PROJECT ONLY (env.mjs refuses anything else). Everything a test creates is "ZZ…": requests titled "ZZ …", master
// items coded "ZZ-…", assumptions versions noted "ZZ …", suppliers "ZZ SH …" (removed by the Supplier Hub cleanup). The
// decision history the database protects (review events, assumptions versions) is removed by the test-only function
// delete_test_quote_intake_data (116-quote-intake-test-cleanup.sql, never on Development), which deletes only ZZ rows.
// The AI is never called: documents are "read" by the local test server's stand-in, which answers from files this
// library writes to <tmp>/rivix-pricing-ai-stub/<document SHA-256>.json (nothing in the repo, removed at the end).
import fs from 'fs';
import os from 'os';
import path from 'path';
import crypto from 'crypto';

export const STUB_DIR = path.join(os.tmpdir(), 'rivix-pricing-ai-stub');
export const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
export const AI = { 'x-rivix-test-ai': 'stub' };

export function pricing(h) {
  const { a, anon, call } = h;
  const ids = { requests: [], items: [], assumptions: [], documents: [], market: [] };
  const stubs = new Set();
  /** The stand-in's answer for a document (by its SHA-256); `by` = { "<supplier or competitor name>": answer }. */
  const stub = (bytesOrText, answer) => { fs.mkdirSync(STUB_DIR, { recursive: true }); const s = sha(bytesOrText); fs.writeFileSync(path.join(STUB_DIR, `${s}.json`), JSON.stringify(answer)); stubs.add(s); return s; };
  /** Upload a file the way the page does: a one-time link, the bytes straight to storage, then the document route. */
  const upload = async (cookie, bytes, name, contentType, fields) => {
    const u = await call('POST', '/api/admin/pricing/documents/upload-url', cookie, { size: bytes.length });
    if (u.status !== 200) return u;
    const up = await anon.storage.from('pricing-documents').uploadToSignedUrl(u.j.path, u.j.token, bytes, { contentType });
    if (up.error) return { status: 0, j: { error: up.error.message, stage: 'storage' }, text: up.error.message };
    const r = await call('POST', '/api/admin/pricing/documents', cookie, { ...fields, path: u.j.path, original_name: name });
    if (r.j.document?.id) ids.documents.push(r.j.document.id);
    return r;
  };
  const paste = async (cookie, text, fields) => {
    const r = await call('POST', '/api/admin/pricing/documents', cookie, { ...fields, pasted_text: text });
    if (r.j.document?.id) ids.documents.push(r.j.document.id);
    return r;
  };
  const extract = (cookie, docId, stubbed = true) => call('POST', `/api/admin/pricing/documents/${docId}/extract`, cookie, {}, { headers: stubbed ? AI : {} });
  const item = async (cookie, body) => { const r = await call('POST', '/api/admin/pricing/master-items', cookie, body); if (r.j.item?.id) ids.items.push(r.j.item.id); return r; };
  const request = async (cookie, body) => { const r = await call('POST', '/api/admin/pricing/requests', cookie, body); if (r.j.request?.id) ids.requests.push(r.j.request.id); return r; };
  const analysis = (cookie, id) => call('GET', `/api/admin/pricing/requests/${id}`, cookie);
  const review = (cookie, reqId, lineId, body) => call('POST', `/api/admin/pricing/requests/${reqId}/lines/${lineId}/review`, cookie, body);

  const cleanup = async (ok) => {
    const problems = [];
    // Files: the documents' own, then anything left in this run's admins' pending folders.
    const { data: docs } = ids.documents.length ? await a.from('quote_documents').select('file_path').in('id', ids.documents) : { data: [] };
    const paths = (docs ?? []).map((d) => d.file_path).filter(Boolean);
    if (paths.length) { const rm = await a.storage.from('pricing-documents').remove(paths); if (rm.error) problems.push(`files: ${rm.error.message}`); }
    for (const u of h.users) { const { data: p } = await a.storage.from('pricing-documents').list(`pending/${u.id}`, { limit: 100 }); if (p?.length) await a.storage.from('pricing-documents').remove(p.map((x) => `pending/${u.id}/${x.name}`)); }
    const { data: zzReq } = await a.from('pricing_requests').select('id').like('title', 'ZZ %');
    const { data: zzItems } = await a.from('master_items').select('id').like('code', 'ZZ-%');
    const { data: zzAsm } = await a.from('pricing_assumptions').select('id').like('note', 'ZZ %');
    const fn = await a.rpc('delete_test_quote_intake_data', {
      p_request_ids: [...new Set([...ids.requests, ...(zzReq ?? []).map((r) => r.id)])], p_master_item_ids: [...new Set([...ids.items, ...(zzItems ?? []).map((r) => r.id)])],
      p_assumption_ids: [...new Set([...ids.assumptions, ...(zzAsm ?? []).map((r) => r.id)])], p_document_ids: ids.documents, p_market_price_ids: ids.market });
    if (fn.error) problems.push(`cleanup function: ${fn.error.message}`);
    for (const s of stubs) fs.rmSync(path.join(STUB_DIR, `${s}.json`), { force: true });
    const left = await Promise.all([a.from('pricing_requests').select('id').like('title', 'ZZ %'), a.from('master_items').select('id').like('code', 'ZZ-%'), a.from('pricing_assumptions').select('id').gt('version', 0).like('note', 'ZZ %')]);
    const n = left.reduce((s, x) => s + (x.data?.length ?? 0), 0);
    const { data: top } = await a.from('pricing_assumptions').select('version, fx_usd_cad').order('version', { ascending: false }).limit(1);
    ok('pricing cleaned up: no ZZ request, master item or assumptions version left; the current assumptions are the initial ones again', n === 0 && !problems.length && top?.[0]?.version === 1, `${n} left; current v${top?.[0]?.version} ${problems.join('; ')}`);
  };
  return { ids, stub, upload, paste, extract, item, request, analysis, review, cleanup };
}
