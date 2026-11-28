import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { isId } from '@/lib/supplier-hub/admin';
import { NDA_COLUMNS, checkNda } from '@/lib/supplier-hub/nda';
import { audit } from '@/lib/audit';

// One NDA language of a version (2026-11-27). PATCH and DELETE only while unpublished (the database refuses otherwise).
type P = { params: Promise<{ id: string }> };
export async function PATCH(req: NextRequest, { params }: P) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('Not found.', 404);
  const body = await readJson(req); if (!body) return bad('Bad request');
  const r = checkNda(body, true); if ('error' in r) return bad(r.error);
  const { data, error } = await c.admin.from('nda_versions').update(r.values).eq('id', id).is('published_at', null).select(NDA_COLUMNS).maybeSingle();
  if (error) return bad(/nda_published/.test(error.message) ? 'A published version cannot be changed; publish a new version.' : error.code === '23505' ? 'Another language already governs this version.' : error.message, 409);
  if (!data) return bad('Not found, or already published (a published version cannot be changed).', 409);
  const audited = await audit(c.admin, c.actor, { action: 'nda.edit', table: 'nda_versions', id, route: 'PATCH /api/admin/nda-versions/[id]', after: { version: data.version, language: data.language, fields: Object.keys(r.values) } });
  return NextResponse.json({ nda: data, ...audited });
}
export async function DELETE(_req: NextRequest, { params }: P) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('Not found.', 404);
  const { data, error } = await c.admin.from('nda_versions').delete().eq('id', id).is('published_at', null).select('id, version, language');
  if (error) return bad(/nda_published/.test(error.message) ? 'A published version cannot be deleted.' : error.message, 409);
  if (!data?.length) return bad('Not found, or published (only unpublished versions can be deleted).', 409);
  const audited = await audit(c.admin, c.actor, { action: 'nda.delete', table: 'nda_versions', id, route: 'DELETE /api/admin/nda-versions/[id]', before: { version: data[0].version, language: data[0].language }, after: null });
  return NextResponse.json({ ok: true, ...audited });
}
