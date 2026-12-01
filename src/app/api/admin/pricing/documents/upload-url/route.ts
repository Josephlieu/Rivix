import crypto from 'crypto';
import { NextResponse } from 'next/server';
import { adminCtx, readJson } from '@/lib/catalog-route';
import { newPendingPath } from '@/lib/certificate-files';
import { PRICING_FILE_MAX_BYTES } from '@/lib/quote-intake/extract';
import { BUCKET, deny } from '@/lib/quote-intake/server';

// Quote document, step 1 (2026-12-01, admin only): a one-time upload link into pending/<this admin's id>/ of the private
// bucket (the browser sends the file straight there, so large scans are not limited by the host's request size).
export async function POST(req: Request) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const b = await readJson(req); if (!b) return deny(400, 'bad_request', 'Send JSON.');
  const size = Number(b.size);
  if (!Number.isFinite(size) || size <= 0) return deny(400, 'invalid', 'Choose a file.');
  if (size > PRICING_FILE_MAX_BYTES) return deny(400, 'file_too_large', 'Files must be 15 MB or smaller.');
  const { data, error } = await c.admin.storage.from(BUCKET).createSignedUploadUrl(newPendingPath(c.who.userId, crypto.randomUUID()));
  if (error || !data) return deny(500, 'failed', 'Could not start the upload.');
  return NextResponse.json({ path: data.path, token: data.token });
}
