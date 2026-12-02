import { NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { PRICE_COLUMNS, currentRules, dealSettings } from '@/lib/deal-room/server';
import { alertOtherAdmins, isCurrency, isMoney, namedWarnings, nextVersion } from '@/lib/deal-room/admin';

// Deal Room price lists (2026-12-01, admin only). Per family and currency: the "from" price and the MINIMUM price per
// unit (the minimum stays on the server; customers and reps never see it).
// GET: every family with its versions (newest first) and the floor warnings of the current rules.
// POST { family_id, currency, from_price, min_price, note }: a new version, approved by this admin, or pending for a
//   second admin when that switch is on; every other admin gets an in-app alert. Audited. Answers this family's warnings.
export async function GET() {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const [{ data: fams }, { data: rows }, rules] = await Promise.all([
    c.admin.from('product_families').select('id, code, name, visible_to_customers, active').order('sort').order('name'),
    c.admin.from('deal_price_lists').select(PRICE_COLUMNS).order('version', { ascending: false }).limit(10000),
    currentRules(c.admin),
  ]);
  const dec = (s: string) => s.includes('.') ? `${s.split('.')[0]}.${(s.split('.')[1] + '00').slice(0, 2)}` : `${s}.00`;
  const list = ((rows ?? []) as Array<Record<string, unknown>>).map((r) => ({ ...r, from_price: dec(String(r.from_price)), min_price: dec(String(r.min_price)) }));
  return NextResponse.json({ families: fams ?? [], versions: list, warnings: rules ? await namedWarnings(c.admin, rules.rules) : [], rules_version: rules?.version ?? null });
}
export async function POST(req: Request) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const b = await readJson(req); if (!b) return NextResponse.json({ error: 'Send JSON.' }, { status: 400 });
  const errors: string[] = [];
  if (typeof b.family_id !== 'string' || !/^[0-9a-f-]{36}$/i.test(b.family_id)) errors.push('Choose a family.');
  const currency = b.currency === undefined ? 'CAD' : b.currency;
  if (!isCurrency(currency)) errors.push('Currency: a 3-letter code (CAD).');
  if (!isMoney(b.from_price)) errors.push('"From" price: an amount above 0, 2 decimals at most, given as text.');
  if (!isMoney(b.min_price)) errors.push('Minimum price: an amount above 0, 2 decimals at most, given as text.');
  if (isMoney(b.from_price) && isMoney(b.min_price) && Number(b.min_price) > Number(b.from_price)) errors.push('The minimum price cannot be above the "from" price.');
  const note = typeof b.note === 'string' && b.note.trim() ? b.note.trim().slice(0, 1000) : null;
  if (errors.length) return NextResponse.json({ error: errors.join(' '), errors }, { status: 400 });
  const { data: fam } = await c.admin.from('product_families').select('id, code, name').eq('id', b.family_id as string).maybeSingle();
  if (!fam) return NextResponse.json({ error: 'Family not found.' }, { status: 404 });
  const s = await dealSettings(c.admin);
  const version = await nextVersion(c.admin, 'deal_price_lists', { family_id: b.family_id as string, currency: currency as string });
  const now = new Date().toISOString();
  const row = { family_id: b.family_id, currency, version, from_price: b.from_price, min_price: b.min_price, note, created_by: c.who.userId, created_by_email: c.who.email,
    ...(s.second_approval ? { status: 'pending' } : { status: 'approved', approved_by: c.who.userId, approved_by_email: c.who.email, approved_at: now }) };
  const { data, error } = await c.admin.from('deal_price_lists').insert(row).select(PRICE_COLUMNS).single();
  if (error) return NextResponse.json({ error: error.code === '23505' ? 'Someone saved a version at the same moment. Reload and try again.' : 'The price list was not saved.' }, { status: error.code === '23505' ? 409 : 400 });
  const f = fam as { code: string; name: string };
  await alertOtherAdmins(c.admin, c.who.userId, `Deal Room price ${s.second_approval ? 'to approve' : 'saved'}: ${f.code} v${version}`, `${c.who.email} saved ${currency} from ${b.from_price}${s.second_approval ? ' (waiting for a second admin)' : ''}.`);
  const audited = await audit(c.admin, c.actor, { action: 'deal_price.create', table: 'deal_price_lists', id: (data as { id: string }).id, route: 'POST /api/admin/deal-room/price-lists',
    after: { family: f.code, currency, version, from_price: b.from_price, min_price: b.min_price, status: row.status }, note: note ?? undefined });
  const rules = await currentRules(c.admin);
  const warnings = rules && row.status === 'approved' ? (await namedWarnings(c.admin, rules.rules)).filter((w) => w.family_id === b.family_id) : [];
  return NextResponse.json({ price_list: data, warnings, ...audited }, { status: 201 });
}
