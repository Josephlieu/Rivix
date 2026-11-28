import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';

// Publish an NDA version (2026-11-27): every language of { version } at once. It becomes the current version: every
// supplier login must accept it before seeing any RFQ again. A published version is never edited or deleted.
export async function POST(req: NextRequest) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const body = await readJson(req); if (!body) return bad('Bad request');
  const version = Number(body.version);
  if (!Number.isInteger(version) || version < 1) return bad('Give the version to publish.');
  const { data: rows } = await c.admin.from('nda_versions').select('id, published_at, is_placeholder, language, governs').eq('version', version);
  if (!rows?.length) return bad('This version has no text yet.', 404);
  if (rows.some((r) => r.published_at)) return bad('This version is already published.', 409);
  const { data: newer } = await c.admin.from('nda_versions').select('version').not('published_at', 'is', null).gte('version', version).limit(1);
  if (newer?.length) return bad('A newer or equal version is already published. Use a higher version number.', 409);
  const at = new Date().toISOString();
  const { error } = await c.admin.from('nda_versions').update({ published_at: at, published_by: c.who.userId, published_by_email: c.who.email }).eq('version', version).is('published_at', null);
  if (error) return bad(error.message, 500);
  const audited = await audit(c.admin, c.actor, { action: 'nda.publish', table: 'nda_versions', id: String(version), route: 'POST /api/admin/nda-versions/publish',
    after: { version, languages: rows.map((r) => r.language), governing: rows.find((r) => r.governs)?.language ?? null, placeholder: rows.some((r) => r.is_placeholder) } });
  return NextResponse.json({ ok: true, version, publishedAt: at, ...audited });
}
