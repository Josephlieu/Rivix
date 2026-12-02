import { NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { dealSettings } from '@/lib/deal-room/server';

// Deal Room settings (2026-12-01, admin only). GET; PATCH { live?, second_approval? } (audited).
//   live: customers see the Deal Room (families without an approved price show "Price on quote"; industries with no
//         visible family are hidden).
//   second_approval: new price list and rules versions wait for ANOTHER admin's approval (off by default).
export async function GET() {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  return NextResponse.json({ settings: await dealSettings(c.admin) });
}
export async function PATCH(req: Request) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const b = await readJson(req); if (!b) return NextResponse.json({ error: 'Send JSON.' }, { status: 400 });
  const before = await dealSettings(c.admin);
  const v: Record<string, boolean> = {};
  for (const k of ['live', 'second_approval'] as const) if (b[k] !== undefined) { if (typeof b[k] !== 'boolean') return NextResponse.json({ error: `${k}: true or false.` }, { status: 400 }); v[k] = b[k] as boolean; }
  if (!Object.keys(v).length || Object.entries(v).every(([k, x]) => before[k as 'live' | 'second_approval'] === x)) return NextResponse.json({ settings: before, unchanged: true });
  const { error } = await c.admin.from('deal_room_settings').update({ ...v, updated_at: new Date().toISOString(), updated_by_email: c.who.email }).eq('id', 1);
  if (error) return NextResponse.json({ error: 'The settings were not saved.' }, { status: 500 });
  const audited = await audit(c.admin, c.actor, { action: 'deal_settings.edit', table: 'deal_room_settings', id: '1', route: 'PATCH /api/admin/deal-room/settings',
    before: Object.fromEntries(Object.keys(v).map((k) => [k, before[k as 'live' | 'second_approval']])), after: v });
  return NextResponse.json({ settings: await dealSettings(c.admin), ...audited });
}
