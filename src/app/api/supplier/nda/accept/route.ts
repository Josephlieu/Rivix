import { NextRequest, NextResponse } from 'next/server';
import { currentNdaVersion, deny, supplierCtx } from '@/lib/supplier-hub/server';
import { audit } from '@/lib/audit';

// Accept the current NDA (2026-11-27): { nda_version_id } of the language that was SHOWN. Recorded with the user, supplier,
// version, language shown and time (nda_acceptances, append-only) and in the audit log. A new published version asks again.
export async function POST(req: NextRequest) {
  const c = await supplierCtx({ nda: false }); if (c instanceof NextResponse) return c;
  const body = await req.json().catch(() => null) as { nda_version_id?: unknown } | null;
  const id = typeof body?.nda_version_id === 'string' ? body.nda_version_id : '';
  const version = await currentNdaVersion(c.admin);
  const { data: row } = /^[0-9a-f-]{36}$/i.test(id) ? await c.admin.from('nda_versions').select('id, version, language, published_at').eq('id', id).maybeSingle() : { data: null };
  if (!row || !row.published_at || row.version !== version) return deny(409, 'nda_not_current', 'This is not the current agreement. Reload the page.');
  const { data: already } = await c.admin.from('nda_acceptances').select('id').eq('user_id', c.userId).eq('version', version).limit(1);
  if (already?.length) return NextResponse.json({ ok: true, alreadyAccepted: true });
  const { data, error } = await c.admin.from('nda_acceptances').insert({ nda_version_id: row.id, version: row.version, language_shown: row.language, user_id: c.userId, supplier_id: c.supplierId }).select('id, accepted_at').single();
  if (error) return deny(500, 'failed', 'Could not record your acceptance. Please try again.');
  const audited = await audit(c.admin, c.actor, { action: 'nda.accept', table: 'nda_acceptances', id: data.id, route: 'POST /api/supplier/nda/accept',
    after: { user_id: c.userId, supplier_id: c.supplierId, nda_version: row.version, language_shown: row.language, accepted_at: data.accepted_at } });
  return NextResponse.json({ ok: true, ...audited }, { status: 201 });
}
