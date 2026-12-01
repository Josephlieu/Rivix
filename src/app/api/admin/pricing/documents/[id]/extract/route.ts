import { NextRequest, NextResponse } from 'next/server';
import Papa from 'papaparse';
import readXlsxFile from 'read-excel-file/node';
import { adminCtx } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { cellMap, cleanMarketAnswer, cleanSupplierAnswer, customerWordsIn, gridText, type CatalogEntry, type Grid, type SourceIndex } from '@/lib/quote-intake/extract';
import { AiNotConfirmed, AiStubMissing, BUCKET, QUOTE_DOC_COLUMNS, askAi, deny, pdfPageTexts, stubAllowed, stubAnswer, type AiAnswer } from '@/lib/quote-intake/server';
import { isId } from '@/lib/quote-intake/validate';
import { isQuotaError, isTimeoutError, isBusyError } from '@/lib/gemini-model';

// Read a quote document into lines (SOP step 3; 2026-12-01, approved; admin only, audited).
//   Excel and CSV are parsed in code; PDFs' text layer is read in code; the AI (Gemini) reads the document and answers JSON
//   only (extract.ts). The answer is checked: unknown fields and bad values are dropped and reported; every number is
//   looked up where the AI said it is (NOT_FOUND_IN_SOURCE when it is not there); photos and scans are marked "read by
//   the AI" for the admin to check by eye. Every line starts "extracted": pricing uses it only after an admin checks it.
//   Never sent to the AI: the client. The text we can read (cells, PDF text, pasted email) is searched for the request's
//   customer name, customer code and prospect name first; if found, nothing is sent (extraction "refused"). A photo or
//   scan is sent only after the admin ticked "no customer name in this file".
//   The AI is used only once the paid (billed) Gemini API is confirmed (PRICING_AI_CONFIRMED=1).
//   Again later: allowed while none of the document's lines is checked (its earlier unchecked lines are replaced).
export const maxDuration = 300;
export const runtime = 'nodejs';
const BUDGET_MS = 280_000;
type Doc = { id: string; request_id: string | null; kind: 'supplier_quote' | 'competitor_price'; supplier_id: string | null; competitor_name: string | null; source_type: string; file_path: string | null; mime_type: string | null; pasted_text: string | null; no_customer_name_confirmed: boolean; file_sha256: string };
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const deadline = Date.now() + BUDGET_MS;
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return deny(404, 'not_found', 'Document not found.');
  const { data: d } = await c.admin.from('quote_documents').select('id, request_id, kind, supplier_id, competitor_name, source_type, file_path, mime_type, pasted_text, no_customer_name_confirmed, file_sha256').eq('id', id).maybeSingle();
  if (!d) return deny(404, 'not_found', 'Document not found.');
  const doc = d as Doc;
  const table = doc.kind === 'supplier_quote' ? 'supplier_quote_lines' : 'market_prices';
  const { count: checkedCount } = await c.admin.from(table).select('id', { count: 'exact', head: true }).eq('document_id', id).eq('status', 'checked');
  if (checkedCount) return deny(409, 'has_checked_lines', 'Some lines of this document are already checked: correct them by hand instead of reading it again.');

  // The words that must never reach the AI.
  let words: string[] = [];
  if (doc.request_id) {
    const { data: rq } = await c.admin.from('pricing_requests').select('prospect_name, customer:customers(company_name, customer_code)').eq('id', doc.request_id).maybeSingle();
    const r = rq as { prospect_name: string | null; customer: { company_name: string | null; customer_code: string | null } | null } | null;
    words = [r?.prospect_name, r?.customer?.company_name, r?.customer?.customer_code].filter((w): w is string => !!w);
  }
  const done = async (status: 'done' | 'failed' | 'refused', note: string, extra: Record<string, unknown> = {}) => {
    await c.admin.from('quote_documents').update({ extraction_status: status, extraction_note: note.slice(0, 2000), extracted_at: new Date().toISOString(), ...extra }).eq('id', id);
  };

  // What the server can read, and what goes to the AI.
  let index: SourceIndex = { kind: 'none' }, readable: string | null = null, aiText: string | undefined, aiFile: { data: Uint8Array; mime: string } | undefined;
  if (doc.source_type === 'email_text') { readable = doc.pasted_text ?? ''; index = { kind: 'text', text: readable }; aiText = `PASTED EMAIL TEXT (cite it as "text"):\n${readable}`; }
  else {
    const { data: blob } = await c.admin.storage.from(BUCKET).download(doc.file_path!);
    if (!blob) return deny(500, 'failed', 'The file could not be read from storage.');
    const bytes = new Uint8Array(await blob.arrayBuffer());
    if (doc.source_type === 'xlsx' || doc.source_type === 'csv') {
      let grid: Grid;
      try {
        if (doc.source_type === 'xlsx') grid = (await readXlsxFile(Buffer.from(bytes), { parseNumber: (s: string) => s } as never) as unknown as Array<{ sheet: string; data: unknown[][] }>).map((s) => ({ sheet: s.sheet, rows: s.data.map((r) => r.map((v) => (v === null || v === undefined ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v)))) }));
        else grid = [{ sheet: 'CSV', rows: (Papa.parse<string[]>(new TextDecoder().decode(bytes), { skipEmptyLines: false }).data).map((r) => r.map((v) => (v === '' ? null : v))) }];
      } catch { await done('failed', 'The spreadsheet could not be read.'); return deny(400, 'unreadable', 'The spreadsheet could not be read.'); }
      const g = gridText(grid);
      index = { kind: 'cells', cells: cellMap(grid) }; readable = g.text;
      aiText = `SPREADSHEET CELLS (one per line, "Sheet!Cell: value"; cite cells exactly as written)${g.truncated ? ' [only the first cells are shown]' : ''}:\n${g.text}`;
    } else if (doc.source_type === 'pdf') {
      const pages = await pdfPageTexts(bytes);
      const textLen = (pages ?? []).join('').replace(/\s+/g, '').length;
      if (pages && textLen > 40) { index = { kind: 'pages', pages }; readable = pages.join('\n'); }
      aiFile = { data: bytes, mime: 'application/pdf' };
      aiText = 'PDF ATTACHED (cite pages as "page N").';
    } else { aiFile = { data: bytes, mime: doc.mime_type! }; aiText = 'PHOTO ATTACHED (cite it as "page 1").'; }
  }
  if (readable !== null) {
    const found = customerWordsIn(readable, words);
    if (found.length) {
      await done('refused', 'The client\'s name or code is in this document: nothing was sent to the AI. Remove it and upload again, or enter the lines by hand.');
      const audited = await audit(c.admin, c.actor, { action: 'pricing_document.extract', table: 'quote_documents', id, route: 'POST /api/admin/pricing/documents/[id]/extract', note: 'refused: client name in the document', after: { status: 'refused', sent_to_ai: false } });
      return NextResponse.json({ error: 'The client\'s name or code is in this document, so it was not sent to the AI. Remove it and upload again, or enter the lines by hand.', code: 'customer_name', ...audited }, { status: 409 });
    }
  } else if (!doc.no_customer_name_confirmed) {
    return deny(400, 'confirm_no_customer', 'This is a photo or scan the server cannot read: confirm there is no client name in it (tick the box) before it is sent to the AI.');
  }

  // The master items the AI may match to (never the client).
  const { data: itemRows } = await c.admin.from('master_items').select('id, code, description, key_specs, unit, item_family').eq('active', true).order('code').limit(2000);
  const catalog = (itemRows ?? []) as Array<CatalogEntry & { id: string }>;
  const codes = new Map(catalog.map((i) => [i.code, i.id]));
  let answer: AiAnswer;
  try {
    let label = doc.competitor_name ?? '';
    if (doc.supplier_id) { const { data: s } = await c.admin.from('suppliers').select('name').eq('id', doc.supplier_id).maybeSingle(); label = (s as { name: string } | null)?.name ?? ''; }
    answer = stubAllowed(req.headers.get('x-rivix-test-ai')) ? stubAnswer(doc.file_sha256, label) : await askAi({ kind: doc.kind, catalog, text: aiText, file: aiFile }, deadline);
  } catch (e) {
    if (e instanceof AiNotConfirmed) return deny(503, 'ai_not_confirmed', 'AI reading is off until the paid (billed) Gemini API is confirmed. Enter the lines by hand meanwhile.');
    if (e instanceof AiStubMissing) return deny(500, 'stub_missing', e.message);
    const msg = isQuotaError(e) ? 'The AI service has reached its usage limit. Try again later.' : isTimeoutError(e) ? 'The AI did not answer in time. Try again.' : isBusyError(e) ? 'The AI service is busy. Try again in a few minutes.' : 'The AI could not read this document.';
    await done('failed', msg);
    return deny(502, 'ai_failed', msg);
  }

  const cleaned = doc.kind === 'supplier_quote' ? cleanSupplierAnswer(answer.raw, index, codes) : cleanMarketAnswer(answer.raw, index, codes);
  await c.admin.from(table).delete().eq('document_id', id).neq('status', 'checked');
  const rows = cleaned.lines.map((l) => doc.kind === 'supplier_quote'
    ? { ...l, document_id: id, supplier_id: doc.supplier_id, status: 'extracted', updated_by_email: `AI (${answer.model})` }
    : (() => {
      // The database needs a basis; when the document does not say, "pack" is assumed and SAID (the admin checks it).
      const m = l as Record<string, unknown>;
      return { ...m, document_id: id, source_name: doc.competitor_name, price_basis: m.price_basis ?? 'pack', assumed_note: m.price_basis ? null : 'Price basis not stated in the document: "pack" assumed. Check it.', status: 'extracted', updated_by_email: `AI (${answer.model})` };
    })());
  if (rows.length) {
    const { error } = await c.admin.from(table).insert(rows);
    if (error) { console.error('pricing lines not stored:', error.code, error.message.slice(0, 200)); await done('failed', 'The lines could not be stored.'); return deny(500, 'failed', 'The lines could not be stored.'); }
  }
  const unverified = rows.filter((r) => Object.values((r as { sources: Record<string, { verified: boolean | null }> }).sources).some((s) => s.verified === false)).length;
  const note = [`${rows.length} line(s) read by ${answer.model}${index.kind === 'none' ? ' from a photo or scan (check every value by eye)' : ''}.`, unverified ? `${unverified} line(s) have a value not found where the AI said it was.` : '', ...cleaned.problems.slice(0, 20)].filter(Boolean).join(' ');
  await done('done', note, { extraction_model: answer.model, ai_answer: answer.raw });
  const audited = await audit(c.admin, c.actor, { action: 'pricing_document.extract', table: 'quote_documents', id, route: 'POST /api/admin/pricing/documents/[id]/extract',
    after: { status: 'done', model: answer.model, lines: rows.length, unverified_lines: unverified, problems: cleaned.problems.length, lookup: index.kind } });
  const { data: fresh } = await c.admin.from('quote_documents').select(QUOTE_DOC_COLUMNS).eq('id', id).single();
  return NextResponse.json({ ok: true, document: fresh, lines: rows.length, unverified, problems: cleaned.problems, ...audited });
}
