import { NextResponse } from 'next/server';
import { adminCtx } from '@/lib/catalog-route';
import { audit } from '@/lib/audit';
import { BUCKET, deny } from '@/lib/quote-intake/server';
import { isId } from '@/lib/quote-intake/validate';

// Download a quote document (2026-12-01, admin only, audited). Files: a 5-minute signed link that downloads (attachment);
// pasted email text: the text itself, as a .txt attachment. Never shown inline.
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return deny(404, 'not_found', 'Document not found.');
  const { data: d } = await c.admin.from('quote_documents').select('id, source_type, file_path, file_name, pasted_text, file_sha256').eq('id', id).maybeSingle();
  if (!d) return deny(404, 'not_found', 'Document not found.');
  const doc = d as { source_type: string; file_path: string | null; file_name: string | null; pasted_text: string | null; file_sha256: string };
  const audited = await audit(c.admin, c.actor, { action: 'pricing_document.download', table: 'quote_documents', id, route: 'GET /api/admin/pricing/documents/[id]', after: { file_sha256: doc.file_sha256, source_type: doc.source_type } });
  const warning = { ...audited };
  if (doc.source_type === 'email_text') {
    return new NextResponse(doc.pasted_text ?? '', { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Content-Disposition': `attachment; filename="pasted-email-${id.slice(0, 8)}.txt"`, 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff', ...(warning.auditWarning ? { 'X-Audit-Warning': 'not-recorded' } : {}) } });
  }
  const { data } = await c.admin.storage.from(BUCKET).createSignedUrl(doc.file_path!, 300, { download: doc.file_name ?? 'document' });
  if (!data?.signedUrl) return deny(500, 'failed', 'Could not open the file.');
  return NextResponse.json({ url: data.signedUrl, name: doc.file_name, ...audited });
}
