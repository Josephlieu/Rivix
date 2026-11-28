import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { RFQ_BUCKET, RFQ_FILE_MAX_BYTES } from '@/lib/supplier-hub/constants';
import { newPendingPath } from '@/lib/certificate-files';
import { isId } from '@/lib/supplier-hub/admin';

// RFQ file, step 1 (2026-11-27): a one-time upload link into pending/<this admin's id>/ of the private bucket.
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('RFQ not found.', 404);
  const body = await readJson(req); if (!body) return bad('Bad request');
  const size = Number(body.size);
  if (!Number.isFinite(size) || size <= 0) return bad('Choose a file.');
  if (size > RFQ_FILE_MAX_BYTES) return bad(`Files must be ${Math.round(RFQ_FILE_MAX_BYTES / 1048576)} MB or smaller.`);
  const { data, error } = await c.admin.storage.from(RFQ_BUCKET).createSignedUploadUrl(newPendingPath(c.who.userId, crypto.randomUUID()));
  if (error || !data) return bad('Could not start the upload.', 500);
  return NextResponse.json({ path: data.path, token: data.token });
}
