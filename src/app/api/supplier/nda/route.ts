import { NextResponse } from 'next/server';
import { currentNdaVersion, supplierCtx } from '@/lib/supplier-hub/server';

// The current NDA (2026-11-27): every language of the highest published version, which language governs, and whether this
// login accepted it. Approved supplier logins only; this is the one supplier screen open before the NDA is accepted.
export async function GET() {
  const c = await supplierCtx({ nda: false }); if (c instanceof NextResponse) return c;
  const version = await currentNdaVersion(c.admin);
  if (version === null) return NextResponse.json({ version: null, texts: [], accepted: false });
  const [{ data: rows }, { data: acc }] = await Promise.all([
    c.admin.from('nda_versions').select('id, language, governs, title, body, is_placeholder').eq('version', version).not('published_at', 'is', null).order('language'),
    c.admin.from('nda_acceptances').select('id, language_shown, accepted_at').eq('user_id', c.userId).eq('version', version).limit(1),
  ]);
  return NextResponse.json({
    version,
    texts: ((rows ?? []) as Array<{ id: string; language: string; governs: boolean; title: string; body: string; is_placeholder: boolean }>)
      .map((r) => ({ id: r.id, language: r.language, governs: r.governs, title: r.title, body: r.body, isPlaceholder: r.is_placeholder })),
    accepted: Boolean(acc?.length), acceptedAt: acc?.[0]?.accepted_at ?? null, languageShown: acc?.[0]?.language_shown ?? null,
  });
}
