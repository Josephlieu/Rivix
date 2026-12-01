import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, isId } from '@/lib/catalog-route';
import { ACCEPTANCE_COLUMNS, NdaPdfError, pdfResponseHeaders, renderNdaAcceptancePdf, type AcceptanceRow } from '@/lib/supplier-hub/nda-pdf';

// The signed copy of any supplier NDA acceptance, as a PDF (2026-11-30, two-step admins): the same PDF the supplier gets.
export const runtime = 'nodejs';
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('Not found.', 404);
  const { data } = await c.admin.from('nda_acceptances').select(ACCEPTANCE_COLUMNS).eq('id', id).maybeSingle();
  if (!data) return bad('Not found.', 404);
  try {
    const { pdf, filename } = await renderNdaAcceptancePdf(c.admin, data as unknown as AcceptanceRow);
    return new NextResponse(new Uint8Array(pdf), { headers: pdfResponseHeaders(filename) });
  } catch (e) {
    console.error('nda pdf failed:', e instanceof NdaPdfError ? e.message : 'render error');
    return bad('Could not make the PDF.', 500);
  }
}
