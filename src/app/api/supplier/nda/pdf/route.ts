import { NextRequest, NextResponse } from 'next/server';
import { deny, supplierCtx } from '@/lib/supplier-hub/server';
import { ACCEPTANCE_COLUMNS, NdaPdfError, pdfResponseHeaders, renderNdaAcceptancePdf, type AcceptanceRow } from '@/lib/supplier-hub/nda-pdf';

// The signed copy of one of THIS login's NDA acceptances, as a PDF (2026-11-30, approved): ?id=<acceptance id>.
// Another login's acceptance is "not found". Open before the current NDA is accepted (an older acceptance's copy).
export const runtime = 'nodejs';
export async function GET(req: NextRequest) {
  const c = await supplierCtx({ nda: false }); if (c instanceof NextResponse) return c;
  const id = req.nextUrl.searchParams.get('id') ?? '';
  if (!/^[0-9a-f-]{36}$/i.test(id)) return deny(404, 'not_found', 'Not found.');
  const { data } = await c.admin.from('nda_acceptances').select(ACCEPTANCE_COLUMNS).eq('id', id).eq('user_id', c.userId).maybeSingle();
  if (!data) return deny(404, 'not_found', 'Not found.');
  try {
    const { pdf, filename } = await renderNdaAcceptancePdf(c.admin, data as unknown as AcceptanceRow);
    return new NextResponse(new Uint8Array(pdf), { headers: pdfResponseHeaders(filename) });
  } catch (e) {
    console.error('nda pdf failed:', e instanceof NdaPdfError ? e.message : 'render error');
    return deny(500, 'failed', 'Could not make the PDF. Please try again.');
  }
}
