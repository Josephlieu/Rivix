import { NextRequest, NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabase-admin';
import { RATE_LIMITS } from '@/lib/supplier-hub/constants';
import { callerKey, deny, failures, hashToken, recordAttempt } from '@/lib/supplier-hub/server';
import { audit } from '@/lib/audit';

// A supplier invite (2026-11-27). The link carries the token after "#", so it never reaches the server's logs; the page
// sends it here in the request BODY (never in the path or query). Only its SHA-256 is stored. Single use; expires; RIVIX
// can revoke it. Rate limit: 10 failed tries per caller (IP) in 15 minutes.
//   { action: 'check', token }               → { email, supplier } when the invite can still be used
//   { action: 'accept', token, password }    → creates the supplier login (pending until RIVIX approves it)
type Invite = { id: string; supplier_id: string; email: string; expires_at: string; used_at: string | null; revoked_at: string | null; supplier: { name: string; active: boolean } | null };
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { action?: unknown; token?: unknown; password?: unknown } | null;
  const token = typeof body?.token === 'string' ? body.token.trim() : '';
  const admin = createAdminClient();
  const ipKey = callerKey(req, 'invite');
  if ((await failures(admin, 'invite', ipKey, RATE_LIMITS.invite.minutes)) >= RATE_LIMITS.invite.failures) return deny(429, 'too_many_attempts', 'Too many attempts. Wait 15 minutes, then try again.');
  const invalid = async () => { await recordAttempt(admin, 'invite', [ipKey], false); return deny(404, 'invite_invalid', 'This invite link is not valid. It may have expired, been used already, or been withdrawn. Ask RIVIX for a new one.'); };
  if (!/^[A-Za-z0-9_-]{32,100}$/.test(token)) return invalid();
  const { data } = await admin.from('supplier_invites').select('id, supplier_id, email, expires_at, used_at, revoked_at, supplier:suppliers(name, active)').eq('token_hash', hashToken(token)).maybeSingle();
  const inv = data as unknown as Invite | null;
  if (!inv || inv.used_at || inv.revoked_at || Date.parse(inv.expires_at) <= Date.now() || !inv.supplier?.active) return invalid();
  if (body?.action === 'check') { await recordAttempt(admin, 'invite', [ipKey], true); return NextResponse.json({ email: inv.email, supplier: inv.supplier.name }); }
  if (body?.action !== 'accept') return deny(400, 'bad_request', 'Bad request');
  const password = typeof body.password === 'string' ? body.password : '';
  if (password.length < 10 || password.length > 200) return deny(400, 'password_too_short', 'Use a password of at least 10 characters.');
  const { data: created, error } = await admin.auth.admin.createUser({ email: inv.email, password, email_confirm: true, app_metadata: { role: 'supplier' } });
  if (error || !created.user) return deny(409, 'email_in_use', 'An account already exists for this email. Ask RIVIX for help.');
  // Claim the invite in one step (it can be used once, even by two tabs at the same moment).
  const { data: claimed } = await admin.from('supplier_invites').update({ used_at: new Date().toISOString(), used_by: created.user.id })
    .eq('id', inv.id).is('used_at', null).is('revoked_at', null).gt('expires_at', new Date().toISOString()).select('id');
  if (!claimed?.length) { await admin.auth.admin.deleteUser(created.user.id); return invalid(); }
  const { error: linkErr } = await admin.from('supplier_users').insert({ user_id: created.user.id, supplier_id: inv.supplier_id, status: 'pending', invite_id: inv.id });
  if (linkErr) { await admin.auth.admin.deleteUser(created.user.id); return deny(500, 'failed', 'Could not create the account. Please try again.'); }
  await recordAttempt(admin, 'invite', [ipKey], true);
  const audited = await audit(admin, { userId: created.user.id, role: 'supplier', email: inv.email }, { action: 'supplier_invite.accept', table: 'supplier_invites', id: inv.id, route: 'POST /api/supplier/invite', after: { supplier_id: inv.supplier_id, user_id: created.user.id, status: 'pending' } });
  return NextResponse.json({ ok: true, next: '/supplier-login', ...audited }, { status: 201 });
}
