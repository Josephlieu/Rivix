import { NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { ASSUMPTION_COLUMNS, asAssumptions, deny } from '@/lib/quote-intake/server';
import { checkAssumptions } from '@/lib/quote-intake/validate';

// Pricing assumptions (SOP 4.5; 2026-12-01, admin only). GET: every version, newest first (the first is current). POST: a
// new version with every value and a note saying why (append-only: versions are never changed or deleted; each review
// records the version it used). Changing them changes every open calculation, so earlier hold clearances and decisions
// stop counting until reviewed again.
export async function GET() {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { data, error } = await c.admin.from('pricing_assumptions').select(ASSUMPTION_COLUMNS).order('version', { ascending: false }).limit(200);
  if (error) return deny(500, 'failed', 'Could not load the assumptions.');
  return NextResponse.json({ versions: ((data ?? []) as Record<string, unknown>[]).map(asAssumptions) });
}
export async function POST(req: Request) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  const { values, errors } = checkAssumptions(b);
  if (errors.length) return deny(400, 'invalid', errors.join(' '), { errors });
  const { data: top } = await c.admin.from('pricing_assumptions').select('version').order('version', { ascending: false }).limit(1).maybeSingle();
  const version = ((top as { version: number } | null)?.version ?? 0) + 1;
  const { data, error } = await c.admin.from('pricing_assumptions').insert({ ...values, version, created_by: c.who.userId, created_by_email: c.who.email }).select(ASSUMPTION_COLUMNS).single();
  if (error) return error.code === '23505' ? deny(409, 'conflict', 'Someone saved a new version at the same moment. Reload and try again.') : deny(400, 'invalid', 'The assumptions were not saved.');
  const audited = await audit(c.admin, c.actor, { action: 'pricing_assumptions.create', table: 'pricing_assumptions', id: (data as { id: string }).id, route: 'POST /api/admin/pricing/assumptions', note: values.note as string, after: { version, ...values } });
  return NextResponse.json({ assumptions: asAssumptions(data as Record<string, unknown>), ...audited }, { status: 201 });
}
