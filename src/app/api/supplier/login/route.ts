import { NextRequest, NextResponse } from 'next/server';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { createAdminClient } from '@/lib/supabase-admin';
import { isSupplierUser } from '@/lib/admin-auth';
import { RATE_LIMITS } from '@/lib/supplier-hub/constants';
import { callerKey, deny, emailKey, failures, recordAttempt } from '@/lib/supplier-hub/server';

// Supplier sign-in (2026-11-27), with rate limits: 5 wrong passwords per email and 20 per caller (IP) in 15 minutes, counted
// as hashes only. Signs in on the server (the session cookies come back in this response); the two-step sign-in follows
// on /supplier-mfa. Only supplier logins: anyone else is signed out again and sent to their own sign-in.
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => null) as { email?: unknown; password?: unknown } | null;
  const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '', password = typeof body?.password === 'string' ? body.password : '';
  if (!email || !password || email.length > 254 || password.length > 200) return deny(400, 'bad_request', 'Enter your email and password.');
  const admin = createAdminClient();
  const eKey = emailKey(email), ipKey = callerKey(req, 'login');
  if ((await failures(admin, 'login', eKey, RATE_LIMITS.loginEmail.minutes)) >= RATE_LIMITS.loginEmail.failures || (await failures(admin, 'login', ipKey, RATE_LIMITS.loginIp.minutes)) >= RATE_LIMITS.loginIp.failures) {
    return deny(429, 'too_many_attempts', 'Too many attempts. Wait 15 minutes, then try again.');
  }
  const sb = await createSupabaseServerClient();
  const { data, error } = await sb.auth.signInWithPassword({ email, password });
  if (error || !data.user) { await recordAttempt(admin, 'login', [eKey, ipKey], false); return deny(401, 'wrong_password', 'Incorrect email or password.'); }
  if (!isSupplierUser(data.user)) { await sb.auth.signOut({ scope: 'local' }); /* only the session just made: their other sessions stay */ await recordAttempt(admin, 'login', [eKey, ipKey], false); return deny(403, 'not_supplier', 'This is the supplier sign-in. Please use the RIVIX portal sign-in.'); }
  await recordAttempt(admin, 'login', [eKey, ipKey], true);
  return NextResponse.json({ ok: true, next: '/supplier-mfa' });
}
