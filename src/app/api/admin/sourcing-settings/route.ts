import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';

// Sourcing settings (2026-11-27): the amount above which an award needs a SECOND admin's approval. Empty = off (Phase 1).
export async function GET() {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { data } = await c.admin.from('sourcing_settings').select('award_second_approval_above_cad, updated_by_email, updated_at').eq('id', 1).maybeSingle();
  return NextResponse.json({ settings: data });
}
export async function PATCH(req: NextRequest) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const body = await readJson(req); if (!body) return bad('Bad request');
  const raw = body.award_second_approval_above_cad;
  const v = raw === null || raw === '' || raw === undefined ? null : Number(raw);
  if (v !== null && (!Number.isFinite(v) || v <= 0 || v > 1e12)) return bad('Enter an amount in CAD, or leave it empty to switch the second approval off.');
  const { data: before } = await c.admin.from('sourcing_settings').select('award_second_approval_above_cad').eq('id', 1).maybeSingle();
  const { error } = await c.admin.from('sourcing_settings').update({ award_second_approval_above_cad: v, updated_by: c.who.userId, updated_by_email: c.who.email }).eq('id', 1);
  if (error) return bad(error.message);
  const audited = await audit(c.admin, c.actor, { action: 'sourcing_settings.edit', table: 'sourcing_settings', id: 1, route: 'PATCH /api/admin/sourcing-settings', before: { award_second_approval_above_cad: before?.award_second_approval_above_cad ?? null }, after: { award_second_approval_above_cad: v } });
  return NextResponse.json({ ok: true, ...audited });
}
