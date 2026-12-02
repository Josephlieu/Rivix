import { NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';

// One Deal Room industry (2026-12-01, admin only, audited).
// PATCH { name_en?, name_fr?, sort?, active? }.  PUT { family_ids: [...] }: the families under it, in this order.
const load = async (c: Exclude<Awaited<ReturnType<typeof adminCtx>>, NextResponse>, key: string) =>
  (await c.admin.from('deal_industries').select('key, name_en, name_fr, sort, active').eq('key', key).maybeSingle()).data as Record<string, unknown> | null;
export async function PATCH(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { key } = await params; const before = await load(c, key);
  if (!before) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const b = await readJson(req); if (!b) return NextResponse.json({ error: 'Send JSON.' }, { status: 400 });
  const v: Record<string, unknown> = {};
  for (const k of ['name_en', 'name_fr'] as const) if (b[k] !== undefined) { const t = typeof b[k] === 'string' ? (b[k] as string).trim() : ''; if (!t || t.length > 60) return NextResponse.json({ error: `${k}: 1 to 60 characters.` }, { status: 400 }); v[k] = t; }
  if (b.sort !== undefined) { if (!Number.isSafeInteger(b.sort)) return NextResponse.json({ error: 'sort: a whole number.' }, { status: 400 }); v.sort = b.sort; }
  if (b.active !== undefined) { if (typeof b.active !== 'boolean') return NextResponse.json({ error: 'active: true or false.' }, { status: 400 }); v.active = b.active; }
  if (!Object.keys(v).length) return NextResponse.json({ industry: before, unchanged: true });
  const { error } = await c.admin.from('deal_industries').update(v).eq('key', key);
  if (error) return NextResponse.json({ error: 'Not saved.' }, { status: 400 });
  const audited = await audit(c.admin, c.actor, { action: 'deal_industry.edit', table: 'deal_industries', id: key, route: 'PATCH /api/admin/deal-room/industries/[key]', before: Object.fromEntries(Object.keys(v).map((k) => [k, before[k]])), after: v });
  return NextResponse.json({ industry: await load(c, key), ...audited });
}
export async function PUT(req: Request, { params }: { params: Promise<{ key: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { key } = await params; if (!(await load(c, key))) return NextResponse.json({ error: 'Not found.' }, { status: 404 });
  const b = await readJson(req); if (!b) return NextResponse.json({ error: 'Send JSON.' }, { status: 400 });
  const ids = Array.isArray(b.family_ids) ? b.family_ids : null;
  if (!ids || ids.length > 200 || ids.some((x) => typeof x !== 'string' || !/^[0-9a-f-]{36}$/i.test(x)) || new Set(ids).size !== ids.length) return NextResponse.json({ error: 'family_ids: up to 200 family ids, each once.' }, { status: 400 });
  if (ids.length) { const { data } = await c.admin.from('product_families').select('id').in('id', ids as string[]); if ((data ?? []).length !== ids.length) return NextResponse.json({ error: 'A family was not found.' }, { status: 400 }); }
  const { data: before } = await c.admin.from('family_industries').select('family_id').eq('industry_key', key).order('sort');
  await c.admin.from('family_industries').delete().eq('industry_key', key);
  if (ids.length) { const { error } = await c.admin.from('family_industries').insert((ids as string[]).map((id, i) => ({ family_id: id, industry_key: key, sort: i }))); if (error) return NextResponse.json({ error: 'Not saved.' }, { status: 500 }); }
  const audited = await audit(c.admin, c.actor, { action: 'deal_industry.order', table: 'family_industries', id: key, route: 'PUT /api/admin/deal-room/industries/[key]', before: { family_ids: (before ?? []).map((r) => (r as { family_id: string }).family_id) }, after: { family_ids: ids } });
  return NextResponse.json({ ok: true, ...audited });
}
