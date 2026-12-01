import { NextRequest, NextResponse } from 'next/server';
import { currentNdaVersion, deny, supplierCtx } from '@/lib/supplier-hub/server';
import { audit } from '@/lib/audit';
import { SIDE_LOCALES, type Locale } from '@/i18n/config';
import { acceptanceIp, cleanTypedName, companyNamesMatch, sha256Hex } from '@/lib/supplier-hub/nda-record';

// Accept the current NDA (2026-11-27; the full record 2026-11-30, approved). Body: { nda_version_id (the text SHOWN),
// company_name, representative_name, agreed: true, authority_confirmed: true, page_language }. The server checks all of
// it again. Recorded in nda_acceptances (append-only; the database refuses a hash, version or language that is not the
// accepted version's) with: the typed company and representative names, the login email (from the session), the
// supplier record's company name, whether the two company names match (a difference is flagged for admins, never
// blocked), the IP address (from the header Vercel sets itself, never x-forwarded-for), the page language and the
// SHA-256 of the exact text. Also in the audit log (without the IP). A new published version asks again.
const bad = (error: string) => deny(400, 'nda_form', error);
export async function POST(req: NextRequest) {
  const c = await supplierCtx({ nda: false }); if (c instanceof NextResponse) return c;
  const body = await req.json().catch(() => null) as Record<string, unknown> | null;
  const id = typeof body?.nda_version_id === 'string' ? body.nda_version_id : '';
  const version = await currentNdaVersion(c.admin);
  const { data: row } = /^[0-9a-f-]{36}$/i.test(id) ? await c.admin.from('nda_versions').select('id, version, language, body, body_sha256, published_at').eq('id', id).maybeSingle() : { data: null };
  if (!row || !row.published_at || row.version !== version) return deny(409, 'nda_not_current', 'This is not the current agreement. Reload the page.');
  const { data: already } = await c.admin.from('nda_acceptances').select('id').eq('user_id', c.userId).eq('version', version).limit(1);
  if (already?.length) return NextResponse.json({ ok: true, alreadyAccepted: true, id: already[0].id });

  const company = cleanTypedName(body?.company_name);
  const representative = cleanTypedName(body?.representative_name);
  if (!company) return bad('Type the registered company name (2 to 200 characters).');
  if (!representative) return bad('Type the authorized representative\'s full legal name (2 to 200 characters).');
  if (body?.agreed !== true || body?.authority_confirmed !== true) return bad('Tick both boxes to accept.');
  if (!c.email) return deny(500, 'failed', 'Could not record your acceptance. Please try again.');
  const pageLanguage: Locale = SIDE_LOCALES.supplier.includes(body?.page_language as Locale) ? body!.page_language as Locale : 'en-CA';
  const hash = sha256Hex(row.body as string);
  if (hash !== row.body_sha256) return deny(500, 'failed', 'Could not record your acceptance. Please try again.'); // never expected: the database sets it
  const matches = companyNamesMatch(company, c.supplierName);

  const record = {
    nda_version_id: row.id, version: row.version, language_shown: row.language, user_id: c.userId, supplier_id: c.supplierId,
    company_name_typed: company, representative_name: representative, login_email: c.email, supplier_company_name: c.supplierName,
    company_name_matches: matches, ip_address: acceptanceIp((n) => req.headers.get(n), process.env), page_language: pageLanguage,
    agreed: true, authority_confirmed: true, nda_sha256: hash,
  };
  const { data, error } = await c.admin.from('nda_acceptances').insert(record).select('id, accepted_at').single();
  if (error) {
    if (error.code === '23505') return NextResponse.json({ ok: true, alreadyAccepted: true });
    console.error('nda acceptance not recorded:', error.code);
    return deny(500, 'failed', 'Could not record your acceptance. Please try again.');
  }
  const audited = await audit(c.admin, c.actor, { action: 'nda.accept', table: 'nda_acceptances', id: data.id, route: 'POST /api/supplier/nda/accept',
    after: { user_id: c.userId, supplier_id: c.supplierId, nda_version: row.version, language_shown: row.language, page_language: pageLanguage, accepted_at: data.accepted_at,
      company_name_typed: company, representative_name: representative, supplier_company_name: c.supplierName, company_name_matches: matches, nda_sha256: hash } });
  return NextResponse.json({ ok: true, id: data.id, acceptedAt: data.accepted_at, ...audited }, { status: 201 });
}
