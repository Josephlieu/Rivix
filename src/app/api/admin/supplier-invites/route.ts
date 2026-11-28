import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import { adminCtx, bad, readJson } from '@/lib/catalog-route';
import { INVITE_DAYS, RATE_LIMITS } from '@/lib/supplier-hub/constants';
import { countSince, hashToken, recordAttempt } from '@/lib/supplier-hub/server';
import { isId } from '@/lib/supplier-hub/admin';
import { supplierInviteEmail } from '@/lib/supplier-hub/emails';
import { sendEmail } from '@/lib/email';
import { audit } from '@/lib/audit';

// Supplier invites (2026-11-27, two-step admins). GET: every invite with its state (never a token). POST { supplier_id,
// email }: a single-use link that expires in 7 days, shown ONCE in the answer (and emailed): .../supplier-join#<token>.
// The token sits after "#", so it never reaches the server or its logs; only its SHA-256 is stored. At most 20 per hour.
const state = (i: { used_at: string | null; revoked_at: string | null; expires_at: string }) => (i.used_at ? 'used' : i.revoked_at ? 'revoked' : Date.parse(i.expires_at) <= Date.now() ? 'expired' : 'pending');
export async function GET() {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { data } = await c.admin.from('supplier_invites').select('id, supplier_id, email, expires_at, created_by_email, used_at, revoked_at, created_at, supplier:suppliers(code, name)').order('created_at', { ascending: false }).limit(200);
  return NextResponse.json({ invites: ((data ?? []) as unknown as Array<{ used_at: string | null; revoked_at: string | null; expires_at: string }>).map((i) => ({ ...i, state: state(i) })) });
}
export async function POST(req: NextRequest) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const body = await readJson(req); if (!body) return bad('Bad request');
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!isId(body.supplier_id)) return bad('Choose the supplier.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) return bad('Enter a valid email address.');
  const adminKey = crypto.createHash('sha256').update(`invite-create:${c.who.userId}`).digest('hex');
  if ((await countSince(c.admin, 'invite_create', adminKey, RATE_LIMITS.inviteCreate.minutes)) >= RATE_LIMITS.inviteCreate.count) return bad('Too many invites in the last hour. Try again later.', 429);
  const { data: sup } = await c.admin.from('suppliers').select('id, code, name, active').eq('id', body.supplier_id).maybeSingle();
  if (!sup) return bad('Supplier not found.', 404);
  if (!sup.active) return bad('This supplier is switched off. Switch it on first.', 409);
  const token = crypto.randomBytes(32).toString('base64url');
  const expires = new Date(Date.now() + INVITE_DAYS * 86_400_000).toISOString();
  const { data, error } = await c.admin.from('supplier_invites').insert({ supplier_id: sup.id, email, token_hash: hashToken(token), expires_at: expires, created_by: c.who.userId, created_by_email: c.who.email }).select('id').single();
  if (error) return bad(error.message, 500);
  await recordAttempt(c.admin, 'invite_create', [adminKey], true);
  const origin = (process.env.NEXT_PUBLIC_SITE_URL || req.nextUrl.origin).replace(/\/$/, '');
  const link = `${origin}/supplier-join#${token}`;
  const mail = await sendEmail(supplierInviteEmail({ to: email, supplier: sup.name, link, days: INVITE_DAYS }));
  const audited = await audit(c.admin, c.actor, { action: 'supplier_invite.create', table: 'supplier_invites', id: data.id, route: 'POST /api/admin/supplier-invites', after: { supplier_code: sup.code, email, expires_at: expires } });
  return NextResponse.json({ invite: { id: data.id, expires_at: expires }, link, email: mail.ok ? (mail.dryRun ? 'dry_run' : 'sent') : 'failed', ...audited }, { status: 201 });
}
