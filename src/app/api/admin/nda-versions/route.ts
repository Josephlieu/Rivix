import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { NDA_COLUMNS, checkNda } from '@/lib/supplier-hub/nda';

// NDA versions (2026-11-27, two-step admins). GET: every version and language. POST { version, language, governs, title,
// body, is_placeholder }: a draft. Which language governs is the lawyer's and Joseph's decision (at most one per version).
export async function GET() {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const [{ data }, { data: acc }] = await Promise.all([c.admin.from('nda_versions').select(NDA_COLUMNS).order('version', { ascending: false }).order('language'), c.admin.from('nda_acceptances').select('version')]);
  const counts = new Map<number, number>(); for (const a of acc ?? []) counts.set(a.version as number, (counts.get(a.version as number) ?? 0) + 1);
  return NextResponse.json({ versions: (data ?? []).map((v) => ({ ...v, acceptances: counts.get(v.version as number) ?? 0 })) });
}
export async function POST(req: NextRequest) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const body = await readJson(req); if (!body) return bad('Bad request');
  const r = checkNda(body, false); if ('error' in r) return bad(r.error);
  const { data: pub } = await c.admin.from('nda_versions').select('id').eq('version', r.values.version as number).not('published_at', 'is', null).limit(1);
  if (pub?.length) return bad('This version is already published. Use the next version number.', 409);
  const { data, error } = await c.admin.from('nda_versions').insert({ ...r.values, created_by: c.who.userId }).select(NDA_COLUMNS).single();
  if (error) return bad(error.code === '23505' ? 'That version already has this language, or another language already governs it.' : error.message, 409);
  const audited = await audit(c.admin, c.actor, { action: 'nda.create', table: 'nda_versions', id: data.id, route: 'POST /api/admin/nda-versions', after: { version: data.version, language: data.language, governs: data.governs, is_placeholder: data.is_placeholder } });
  return NextResponse.json({ nda: data, ...audited }, { status: 201 });
}
