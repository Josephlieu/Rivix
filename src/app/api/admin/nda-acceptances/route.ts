import { NextRequest, NextResponse } from 'next/server';
import { adminCtx } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { ACCEPTANCE_COLUMNS, utcStamp } from '@/lib/supplier-hub/nda-pdf';
import { csvLines } from '@/lib/supplier-hub/nda-record';

// Supplier NDA acceptances (2026-11-30, two-step admins). GET: every acceptance, newest first, with the supplier's code and
// the version label; "company_name_matches: false" is the flag shown on Supplier access (never blocks anything).
// GET ?format=csv: the same as a CSV file (cells a spreadsheet would run as a formula start with '), audited (nda.export).
type Row = { id: string; version: number; accepted_at: string; company_name_typed: string; representative_name: string; login_email: string; supplier_company_name: string; company_name_matches: boolean; ip_address: string; language_shown: string; page_language: string; nda_sha256: string; supplier_id: string; user_id: string; supplier: { code: string } | null };
export async function GET(req: NextRequest) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const [{ data }, { data: vs }] = await Promise.all([
    c.admin.from('nda_acceptances').select(`${ACCEPTANCE_COLUMNS}, supplier:suppliers(code)`).order('accepted_at', { ascending: false }).limit(5000),
    c.admin.from('nda_versions').select('version, version_label').not('version_label', 'is', null),
  ]);
  const labels = new Map(((vs ?? []) as Array<{ version: number; version_label: string }>).map((v) => [v.version, v.version_label]));
  const rows = ((data ?? []) as unknown as Row[]).map((r) => ({ ...r, supplier_code: r.supplier?.code ?? null, supplier: undefined, version_label: labels.get(r.version) ?? String(r.version) }));
  if (req.nextUrl.searchParams.get('format') !== 'csv') return NextResponse.json({ acceptances: rows, flagged: rows.filter((r) => !r.company_name_matches).length });

  const csv = csvLines([
    ['Accepted (UTC)', 'Supplier code', 'Supplier record name', 'Company name typed', 'Company name matches', 'Authorized representative', 'Login email', 'IP address', 'Version', 'Language shown', 'Page language', 'SHA-256 of the text', 'Acceptance id'],
    ...rows.map((r) => [utcStamp(r.accepted_at), r.supplier_code, r.supplier_company_name, r.company_name_typed, r.company_name_matches ? 'yes' : 'NO (check)', r.representative_name, r.login_email, r.ip_address, r.version_label, r.language_shown, r.page_language, r.nda_sha256, r.id]),
  ]);
  const audited = await audit(c.admin, c.actor, { action: 'nda.export', table: 'nda_acceptances', id: 'all', route: 'GET /api/admin/nda-acceptances', note: 'CSV export',
    after: { rows: rows.length, flagged: rows.filter((r) => !r.company_name_matches).length } });
  const warning = { ...audited }; // a CSV cannot carry JSON: a failed audit write is passed on as a header
  const day = new Date().toISOString().slice(0, 10);
  return new NextResponse(csv, { headers: {
    'Content-Type': 'text/csv; charset=utf-8', 'Content-Disposition': `attachment; filename="RIVIX-supplier-NDA-acceptances-${day}.csv"`,
    'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...(warning.auditWarning ? { 'X-Audit-Warning': 'not-recorded' } : {}),
  } });
}
