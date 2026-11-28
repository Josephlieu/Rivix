import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { BID_DOCUMENT_MAX_BYTES, SUPPLIER_DOCS_BUCKET } from '@/lib/supplier-hub/constants';
import { newPendingPath } from '@/lib/certificate-files';
import { deny, invitedRfq, supplierCtx } from '@/lib/supplier-hub/server';

// Supporting document, step 1 (2026-11-27): a one-time upload link into pending/<this login's id>/ of the private bucket.
// Step 2 checks the file by its contents and records it. Only while bidding is open.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await supplierCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params;
  const rfq = await invitedRfq(c.admin, id, c.supplierId);
  if (!rfq) return deny(404, 'not_found', 'RFQ not found.');
  if (rfq.status !== 'open' || Date.parse(rfq.closes_at) <= Date.now()) return deny(409, 'bid_window_closed', 'Bidding is closed for this RFQ.');
  const body = await req.json().catch(() => null) as { size?: unknown } | null;
  const size = Number(body?.size);
  if (!Number.isFinite(size) || size <= 0) return deny(400, 'file_empty', 'Choose a file.');
  if (size > BID_DOCUMENT_MAX_BYTES) return deny(400, 'file_too_large', 'Files must be 10 MB or smaller.');
  const path = newPendingPath(c.userId, crypto.randomUUID());
  const { data, error } = await c.admin.storage.from(SUPPLIER_DOCS_BUCKET).createSignedUploadUrl(path);
  if (error || !data) return deny(500, 'failed', 'Could not start the upload.');
  return NextResponse.json({ path: data.path, token: data.token });
}
