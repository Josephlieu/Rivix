import { NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';

// Deal Room industries (2026-12-01, admin only). GET: industries (with their families in order) and every family.
// POST { key, name_en, name_fr, sort }: a new industry (audited).
export async function GET() {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const [{ data: inds }, { data: links }, { data: fams }] = await Promise.all([
    c.admin.from('deal_industries').select('key, name_en, name_fr, sort, active').order('sort').order('key'),
    c.admin.from('family_industries').select('family_id, industry_key, sort').order('sort'),
    c.admin.from('product_families').select('id, code, name, visible_to_customers, active').order('sort').order('name'),
  ]);
  return NextResponse.json({ industries: inds ?? [], links: links ?? [], families: fams ?? [] });
}
export async function POST(req: Request) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const b = await readJson(req); if (!b) return NextResponse.json({ error: 'Send JSON.' }, { status: 400 });
  const key = typeof b.key === 'string' ? b.key.trim().toLowerCase() : '';
  const en = typeof b.name_en === 'string' ? b.name_en.trim() : '', fr = typeof b.name_fr === 'string' ? b.name_fr.trim() : '';
  const errors: string[] = [];
  if (!/^[a-z0-9][a-z0-9-]{1,39}$/.test(key)) errors.push('Key: 2 to 40 lower-case letters, digits or dashes (e.g. greenhouse).');
  if (!en || en.length > 60) errors.push('English name: 1 to 60 characters.');
  if (!fr || fr.length > 60) errors.push('French name: 1 to 60 characters.');
  const sort = Number.isSafeInteger(b.sort) ? (b.sort as number) : 0;
  if (errors.length) return NextResponse.json({ error: errors.join(' '), errors }, { status: 400 });
  const { error } = await c.admin.from('deal_industries').insert({ key, name_en: en, name_fr: fr, sort });
  if (error) return NextResponse.json({ error: error.code === '23505' ? 'That key is already used.' : 'Not saved.' }, { status: error.code === '23505' ? 409 : 400 });
  const audited = await audit(c.admin, c.actor, { action: 'deal_industry.create', table: 'deal_industries', id: key, route: 'POST /api/admin/deal-room/industries', after: { key, name_en: en, name_fr: fr, sort } });
  return NextResponse.json({ industry: { key, name_en: en, name_fr: fr, sort, active: true }, ...audited }, { status: 201 });
}
