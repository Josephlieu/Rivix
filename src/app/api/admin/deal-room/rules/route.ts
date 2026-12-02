import { NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { checkRules } from '@/lib/deal-room/estimate';
import { RULE_COLUMNS, currentRules, dealSettings } from '@/lib/deal-room/server';
import { alertOtherAdmins, namedWarnings, nextVersion } from '@/lib/deal-room/admin';

// Deal Room rules (2026-12-01, admin only): volume tiers, term discounts, the combined-discount cap, option charges,
// promises (free embroidery, free shipping to some provinces) and the likely range, as one checked version.
// GET: every version (newest first), the current one, and its floor warnings: the families these rules could push to
//   their minimum price (a clamped price would show the floor), or whose range bottom would show it.
// POST { rules, note }: a new version (approved by this admin, or pending for a second admin when that switch is on);
//   every other admin gets an in-app alert. Answers the new version's warnings. Audited.
export async function GET() {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const [{ data }, cur] = await Promise.all([c.admin.from('deal_rule_versions').select(RULE_COLUMNS).order('version', { ascending: false }).limit(200), currentRules(c.admin)]);
  return NextResponse.json({ versions: data ?? [], current: cur ? { id: cur.id, version: cur.version } : null, warnings: cur ? await namedWarnings(c.admin, cur.rules) : [] });
}
export async function POST(req: Request) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const b = await readJson(req); if (!b) return NextResponse.json({ error: 'Send JSON.' }, { status: 400 });
  const chk = checkRules(b.rules);
  const note = typeof b.note === 'string' ? b.note.trim().slice(0, 1000) : '';
  const errors = 'errors' in chk ? [...chk.errors] : [];
  if (note.length < 3) errors.push('Say why the rules change (3 characters or more).');
  if (errors.length || !('rules' in chk)) return NextResponse.json({ error: errors.join(' '), errors }, { status: 400 });
  const s = await dealSettings(c.admin);
  const version = await nextVersion(c.admin, 'deal_rule_versions');
  const now = new Date().toISOString();
  const row = { version, rules: chk.rules, note, created_by: c.who.userId, created_by_email: c.who.email,
    ...(s.second_approval ? { status: 'pending' } : { status: 'approved', approved_by: c.who.userId, approved_by_email: c.who.email, approved_at: now }) };
  const { data, error } = await c.admin.from('deal_rule_versions').insert(row).select(RULE_COLUMNS).single();
  if (error) return NextResponse.json({ error: error.code === '23505' ? 'Someone saved a version at the same moment. Reload and try again.' : 'The rules were not saved.' }, { status: error.code === '23505' ? 409 : 400 });
  await alertOtherAdmins(c.admin, c.who.userId, `Deal Room rules ${s.second_approval ? 'to approve' : 'saved'}: version ${version}`, `${c.who.email}: ${note}`);
  const warnings = await namedWarnings(c.admin, chk.rules);
  const audited = await audit(c.admin, c.actor, { action: 'deal_rules.create', table: 'deal_rule_versions', id: (data as { id: string }).id, route: 'POST /api/admin/deal-room/rules', note,
    after: { version, status: row.status, rules: chk.rules, floor_warnings: warnings.length } });
  return NextResponse.json({ rules: data, warnings, ...audited }, { status: 201 });
}
