import { NextResponse } from 'next/server';
import { currentNdaVersion, supplierCtx } from '@/lib/supplier-hub/server';

// The current NDA (2026-11-27): every language of the highest published version, which language governs, and whether this
// login accepted it. Approved supplier logins only; this is the one supplier screen open before the NDA is accepted.
// 2026-11-30: also the version's label ("1.0"), each text's SHA-256, and this login's own acceptances (for the signed-copy
// PDF of each; never another login's).
export async function GET() {
  const c = await supplierCtx({ nda: false }); if (c instanceof NextResponse) return c;
  const version = await currentNdaVersion(c.admin);
  const { data: mine } = await c.admin.from('nda_acceptances').select('id, version, accepted_at').eq('user_id', c.userId).order('accepted_at', { ascending: false });
  const myAcceptances = (mine ?? []) as Array<{ id: string; version: number; accepted_at: string }>;
  const labels = new Map<number, string>();
  if (myAcceptances.length) {
    const { data: vs } = await c.admin.from('nda_versions').select('version, version_label').in('version', [...new Set(myAcceptances.map((a) => a.version))]).not('published_at', 'is', null);
    for (const v of (vs ?? []) as Array<{ version: number; version_label: string | null }>) if (v.version_label) labels.set(v.version, v.version_label);
  }
  const acceptances = myAcceptances.map((a) => ({ id: a.id, version: a.version, label: labels.get(a.version) ?? String(a.version), acceptedAt: a.accepted_at }));
  if (version === null) return NextResponse.json({ version: null, texts: [], accepted: false, acceptances });
  const { data: rows } = await c.admin.from('nda_versions').select('id, language, governs, title, body, is_placeholder, version_label, body_sha256').eq('version', version).not('published_at', 'is', null).order('language');
  const texts = ((rows ?? []) as Array<{ id: string; language: string; governs: boolean; title: string; body: string; is_placeholder: boolean; version_label: string | null; body_sha256: string }>);
  const current = myAcceptances.find((a) => a.version === version);
  return NextResponse.json({
    version, label: texts.find((r) => r.version_label)?.version_label ?? String(version),
    texts: texts.map((r) => ({ id: r.id, language: r.language, governs: r.governs, title: r.title, body: r.body, isPlaceholder: r.is_placeholder, sha256: r.body_sha256 })),
    accepted: Boolean(current), acceptedAt: current?.accepted_at ?? null, acceptanceId: current?.id ?? null,
    acceptances,
  });
}
