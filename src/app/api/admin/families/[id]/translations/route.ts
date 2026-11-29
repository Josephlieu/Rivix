import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, isId, readJson } from '@/lib/catalog-route';
import { TRANSLATION_COLUMNS, checkTranslation, type OptionLabels } from '@/lib/family-translations';
import type { OptionGroup } from '@/lib/catalog-families';
import { audit } from '@/lib/audit';

// The French for one family (2026-11-29, two-step admins only). DISPLAY ONLY: carts, requests, samples, orders and RFQs
// keep the English values. GET: the fr-CA row (or empty). PUT { name, description, option_labels }: saves it; when every
// field is empty the row is removed (the family falls back to English). Each change is audited (family.translate).
type P = { params: Promise<{ id: string }> };
const LANGUAGE = 'fr-CA';

export async function GET(_req: NextRequest, { params }: P) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('Family not found.', 404);
  const { data: fam } = await c.admin.from('product_families').select('id').eq('id', id).maybeSingle();
  if (!fam) return bad('Family not found.', 404);
  const { data } = await c.admin.from('family_translations').select(TRANSLATION_COLUMNS).eq('family_id', id).eq('language', LANGUAGE).maybeSingle();
  return NextResponse.json({ language: LANGUAGE, translation: data ?? null });
}

export async function PUT(req: NextRequest, { params }: P) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('Family not found.', 404);
  const body = await readJson(req); if (!body) return bad('Bad request');
  const { data: fam } = await c.admin.from('product_families').select('id, typical_options').eq('id', id).maybeSingle();
  if (!fam) return bad('Family not found.', 404);
  const checked = checkTranslation(body, { typical_options: (Array.isArray(fam.typical_options) ? fam.typical_options : []) as OptionGroup[] });
  if ('error' in checked) return bad(checked.error);
  const { data: before } = await c.admin.from('family_translations').select('name, description, option_labels').eq('family_id', id).eq('language', LANGUAGE).maybeSingle();
  const v = checked.value;
  const empty = !v.name && !v.description && !Object.keys(v.option_labels).length;
  const same = (a: { name: string | null; description: string | null; option_labels: OptionLabels } | null) =>
    JSON.stringify(a ? { n: a.name ?? null, d: a.description ?? null, o: a.option_labels ?? {} } : null) === JSON.stringify(empty ? null : { n: v.name, d: v.description, o: v.option_labels });
  if (same(before as never)) return NextResponse.json({ translation: before ?? null, changed: false });
  if (empty) {
    const { error } = await c.admin.from('family_translations').delete().eq('family_id', id).eq('language', LANGUAGE);
    if (error) return bad('Could not remove the French.', 500);
  } else {
    const { error } = await c.admin.from('family_translations').upsert({ family_id: id, language: LANGUAGE, ...v, updated_by: c.who.userId, updated_by_email: c.who.email }, { onConflict: 'family_id,language' });
    if (error) return bad('Could not save the French.', 500);
  }
  const audited = await audit(c.admin, c.actor, {
    action: 'family.translate', table: 'family_translations', id, route: 'PUT /api/admin/families/[id]/translations',
    before: before ? { language: LANGUAGE, ...before } : null, after: empty ? null : { language: LANGUAGE, ...v },
  });
  const { data } = await c.admin.from('family_translations').select(TRANSLATION_COLUMNS).eq('family_id', id).eq('language', LANGUAGE).maybeSingle();
  return NextResponse.json({ translation: data ?? null, changed: true, ...audited });
}
