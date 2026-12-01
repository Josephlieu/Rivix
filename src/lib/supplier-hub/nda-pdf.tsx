// The signed copy of a supplier NDA acceptance as a PDF (2026-11-30, approved). Server only.
// Made each time from the two rows that never change: the published nda_versions row (locked by the database) and the
// nda_acceptances row (append-only). So it is always the exact version that was accepted, with that acceptance's details.
// Before making it, the text's SHA-256 is checked against both the version's and the acceptance's hash.
// Fonts: the agreement text and labels use the PDF's built-in Helvetica (the NDA text fits it). A typed value that
// Helvetica cannot draw (Chinese, for example) uses the pinned Noto Sans SC (src/assets/fonts, SIL OFL 1.1), whose
// SHA-256 is checked before it is used.
import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import React from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { Document, Font, Page, StyleSheet, Text, View, renderToBuffer } from '@react-pdf/renderer';
import { sha256Hex, versionLabel } from './nda-record';

const FONT_DIR = path.join(process.cwd(), 'src', 'assets', 'fonts');
const CJK = 'NotoSansSC';
let fontReady = false;
function ensureFont() {
  if (fontReady) return;
  const pin = JSON.parse(fs.readFileSync(path.join(FONT_DIR, 'pinned.json'), 'utf8')) as { files: Array<{ file: string; sha256: string }> };
  const f = pin.files.find((x) => x.file === 'NotoSansSC-Regular.otf');
  const file = path.join(FONT_DIR, 'NotoSansSC-Regular.otf');
  const sha = crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
  if (!f || sha !== f.sha256) throw new Error('The pinned PDF font does not match its SHA-256.');
  Font.register({ family: CJK, src: file });
  Font.registerHyphenationCallback((word) => [word]);
  fontReady = true;
}

// The characters the built-in Helvetica can draw (Windows-1252).
const CP1252_EXTRA = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
const fitsHelvetica = (s: string) => [...s].every((ch) => { const c = ch.codePointAt(0)!; return c === 10 || c === 13 || (c >= 32 && c < 127) || (c >= 160 && c <= 255) || CP1252_EXTRA.includes(ch); });

export type AcceptanceRow = {
  id: string; nda_version_id: string; version: number; language_shown: string; page_language: string; user_id: string; supplier_id: string;
  accepted_at: string; company_name_typed: string; representative_name: string; login_email: string; supplier_company_name: string;
  company_name_matches: boolean; ip_address: string; nda_sha256: string;
};
export const ACCEPTANCE_COLUMNS = 'id, nda_version_id, version, language_shown, page_language, user_id, supplier_id, accepted_at, company_name_typed, representative_name, login_email, supplier_company_name, company_name_matches, ip_address, nda_sha256';
type VersionRow = { id: string; version: number; version_label: string | null; language: string; governs: boolean; title: string; body: string; body_sha256: string; published_at: string };

const LANG: Record<string, string> = { 'en-CA': 'English', 'fr-CA': 'French', 'zh-CN': 'Simplified Chinese', 'en-US': 'English (US)' };
export const utcStamp = (iso: string) => `${new Date(iso).toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, '')} UTC`;

const s = StyleSheet.create({
  page: { padding: 48, paddingBottom: 60, fontFamily: 'Helvetica', fontSize: 9.5, color: '#111827', lineHeight: 1.45 },
  head: { fontSize: 8, color: '#6B7280', marginBottom: 14 },
  body: { fontSize: 9.5 },
  boxTitle: { fontFamily: 'Helvetica-Bold', fontSize: 12, marginBottom: 8 },
  box: { marginTop: 18, borderWidth: 1, borderColor: '#D1D5DB', borderRadius: 4, padding: 12 },
  row: { flexDirection: 'row', marginBottom: 4 },
  label: { width: 170, color: '#4B5563' },
  value: { flex: 1 },
  mono: { fontFamily: 'Courier', fontSize: 8.5 },
  note: { marginTop: 8, fontSize: 8, color: '#4B5563' },
  foot: { position: 'absolute', bottom: 28, left: 48, right: 48, fontSize: 7.5, color: '#9CA3AF', flexDirection: 'row', justifyContent: 'space-between' },
});

function Field({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <View style={s.row} wrap={false}>
      <Text style={s.label}>{label}</Text>
      <Text style={[s.value, mono ? s.mono : {}, fitsHelvetica(value) ? {} : { fontFamily: CJK }]}>{value}</Text>
    </View>
  );
}

function NdaPdf({ v, a }: { v: VersionRow; a: AcceptanceRow }) {
  const label = versionLabel(v);
  return (
    <Document title={`RIVIX supplier NDA ${label}, accepted ${utcStamp(a.accepted_at)}`} author="RIVIX" creator="RIVIX Supplier Portal" producer="RIVIX Supplier Portal">
      <Page size="A4" style={s.page}>
        <Text style={s.head} fixed>RIVIX Supplier Portal · Signed copy of the supplier agreement, version {label} ({LANG[v.language] ?? v.language}{v.governs ? ', governing version' : ''})</Text>
        <Text style={s.body}>{v.body}</Text>
        <View style={s.box} wrap={false}>
          <Text style={s.boxTitle}>Acceptance record</Text>
          <Field label="Registered company name (typed)" value={a.company_name_typed} />
          <Field label="Authorized representative" value={a.representative_name} />
          <Field label="Login email" value={a.login_email} />
          <Field label="Supplier record (RIVIX)" value={a.supplier_company_name} />
          <Field label="Accepted (UTC)" value={utcStamp(a.accepted_at)} />
          <Field label="Agreement version" value={`${label} (${LANG[v.language] ?? v.language}${v.governs ? ', governing' : ''})`} />
          <Field label="Page language" value={LANG[a.page_language] ?? a.page_language} />
          <Field label="Confirmed" value="Read and agreed to the Supplier Agreement; authorized to bind the company" />
          <Field label="SHA-256 of the agreement text" value={a.nda_sha256} mono />
          <Field label="Acceptance reference" value={a.id} mono />
          <Text style={s.note}>The SHA-256 is the fingerprint of the agreement text above, exactly as it was accepted (UTF-8). Any change to the text gives a different fingerprint.</Text>
        </View>
        <View style={s.foot} fixed>
          <Text>RIVIX · supplier agreement {label} · accepted {utcStamp(a.accepted_at)}</Text>
          <Text render={({ pageNumber, totalPages }) => `Page ${pageNumber} of ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}

export class NdaPdfError extends Error {}
/** The PDF of one acceptance. Throws NdaPdfError when the version is missing or the text's hash does not match. */
export async function renderNdaAcceptancePdf(admin: SupabaseClient, a: AcceptanceRow): Promise<{ pdf: Buffer; filename: string }> {
  const { data } = await admin.from('nda_versions').select('id, version, version_label, language, governs, title, body, body_sha256, published_at').eq('id', a.nda_version_id).maybeSingle();
  const v = data as VersionRow | null;
  if (!v || !v.published_at) throw new NdaPdfError('The accepted version was not found.');
  if (sha256Hex(v.body) !== v.body_sha256 || v.body_sha256 !== a.nda_sha256) throw new NdaPdfError('The agreement text does not match the accepted fingerprint.');
  ensureFont();
  const pdf = await renderToBuffer(<NdaPdf v={v} a={a} />);
  return { pdf, filename: `RIVIX-supplier-NDA-v${versionLabel(v)}-accepted-${a.accepted_at.slice(0, 10)}.pdf` };
}
export const pdfResponseHeaders = (filename: string) => ({
  'Content-Type': 'application/pdf',
  'Content-Disposition': `attachment; filename="${filename.replace(/[^A-Za-z0-9._-]/g, '_')}"`,
  'Cache-Control': 'private, no-store',
  'X-Content-Type-Options': 'nosniff',
});
