import { NextRequest, NextResponse } from 'next/server';
import { adminCtx, bad, isId, readJson } from '@/lib/catalog-route';
import { isAdminUser, isSupplierUser } from '@/lib/admin-auth';
import { adminUserIds, notifyUsers } from '@/lib/notify';
import { sendEmail } from '@/lib/email';
import { audit } from '@/lib/audit';
import { RATE_LIMITS } from '@/lib/supplier-hub/constants';
import { supplierMfaResetEmail } from '@/lib/supplier-hub/emails';
import { supplierLocale } from '@/lib/recipient-locale';

// Reset a supplier login's two-step sign-in (2026-11-30, approved), the same way as the staff reset
// (api/admin/admins/[userId]/reset-mfa): an admin signed in with two-step removes every authenticator of that login and
// signs it out everywhere; at the next sign-in the supplier must set up two-step again (the /supplier-mfa page).
// The admin confirms the person's identity outside the portal first (the page reminds them) and gives a reason.
//   - never on the admin's own login; only supplier logins (a supplier_users row and the supplier role, never staff);
//   - a reason is required (10 to 500 characters); it goes into the audit row's note and the admins' alert;
//   - rate limits from the audit log (no extra table): 5 resets per admin per hour, 3 per login per 24 hours;
//   - one audit row: who, which login (id, email and supplier code at the time), when (the database's time), the reason;
//   - every admin gets an in-app alert; the supplier gets a NOTICE email in their saved language (no link, no code).
// A failed email or sign-out never undoes the reset; the admin sees a warning instead.
const MIN_REASON = 10, MAX_REASON = 500;
const ROUTE = 'POST /api/admin/supplier-users/[userId]/reset-mfa';

export async function POST(req: NextRequest, { params }: { params: Promise<{ userId: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { userId } = await params; if (!isId(userId)) return bad('Login not found.', 404);
  if (userId === c.who.userId) return bad('You cannot reset your own two-step sign-in.', 400);
  const body = await readJson(req); if (!body) return bad('Bad request');
  const reason = typeof body.reason === 'string' ? body.reason.replace(/\s+/g, ' ').trim() : '';
  if (reason.length < MIN_REASON) return bad(`Give a reason (at least ${MIN_REASON} characters): how you confirmed who asked, and why.`);
  if (reason.length > MAX_REASON) return bad(`The reason is too long (at most ${MAX_REASON} characters).`);
  if (/[\u0000-\u001f\u007f]/.test(reason)) return bad('The reason contains characters that cannot be stored.');

  const { data: su } = await c.admin.from('supplier_users').select('status, supplier_id, supplier:suppliers(code)').eq('user_id', userId).maybeSingle();
  if (!su) return bad('Login not found.', 404);
  const { data: target } = await c.admin.auth.admin.getUserById(userId);
  const user = target?.user;
  if (!user || !isSupplierUser(user) || isAdminUser(user)) return bad('Login not found.', 404); // supplier logins only

  // Rate limits, counted from this action's audit rows.
  const since = (minutes: number) => new Date(Date.now() - minutes * 60_000).toISOString();
  const count = async (col: 'actor_user_id' | 'record_id', value: string, minutes: number) => {
    const { count: n } = await c.admin.from('audit_log').select('id', { count: 'exact', head: true }).eq('action', 'supplier_user.mfa_reset').eq(col, value).gte('at', since(minutes));
    return n ?? 0;
  };
  if ((await count('actor_user_id', c.who.userId, RATE_LIMITS.mfaResetAdmin.minutes)) >= RATE_LIMITS.mfaResetAdmin.count) return bad(`Too many two-step resets: at most ${RATE_LIMITS.mfaResetAdmin.count} per admin per hour. Try again later.`, 429);
  if ((await count('record_id', userId, RATE_LIMITS.mfaResetLogin.minutes)) >= RATE_LIMITS.mfaResetLogin.count) return bad(`This login's two-step sign-in was already reset ${RATE_LIMITS.mfaResetLogin.count} times in the last 24 hours. Try again later.`, 429);

  // 1) Remove every authenticator (verified or half set up).
  const { data: list, error: listErr } = await c.admin.auth.admin.mfa.listFactors({ userId });
  if (listErr) { console.error('supplier two-step reset: list failed:', listErr.message); return bad('Could not read the login\'s two-step sign-in. Nothing was changed.', 500); }
  const factors = list?.factors ?? [];
  if (!factors.length) return bad('This login has no two-step sign-in to reset.', 409);
  let removed = 0;
  for (const f of factors) {
    const { error } = await c.admin.auth.admin.mfa.deleteFactor({ id: f.id, userId });
    if (error) { console.error('supplier two-step reset: delete failed:', error.message); break; }
    removed++;
  }
  if (removed < factors.length) {
    if (removed) await audit(c.admin, c.actor, { action: 'supplier_user.mfa_reset', table: 'supplier_users', id: userId, route: ROUTE, before: { authenticators: factors.length }, after: { authenticators: factors.length - removed, signed_out: false, incomplete: true }, note: reason });
    return bad('Could not remove the authenticator. Try again.', 500);
  }

  // 2) Sign them out of every session (revoke_user_sessions, service role only; as for staff).
  const { error: revokeErr } = await c.admin.rpc('revoke_user_sessions', { target: userId });
  const signedOut = !revokeErr;
  if (revokeErr) console.error('supplier two-step reset: revoke_user_sessions failed:', revokeErr.message);

  // 3) When, for the notice on their two-step page (server-only metadata; the supplier role stays as it is).
  const at = new Date();
  const { error: metaErr } = await c.admin.auth.admin.updateUserById(userId, { app_metadata: { ...user.app_metadata, mfa_reset_at: at.toISOString() } });
  if (metaErr) console.error('supplier two-step reset: could not save the reset time:', metaErr.message);

  const supplierCode = (su as unknown as { supplier: { code: string } | null }).supplier?.code ?? null;
  const audited = await audit(c.admin, c.actor, {
    action: 'supplier_user.mfa_reset', table: 'supplier_users', id: userId, route: ROUTE,
    before: { authenticators: removed, login_email: user.email ?? null, supplier_code: supplierCode, status: su.status },
    after: { authenticators: 0, signed_out: signedOut },
    note: reason,
  });

  // 4) Tell people: every admin in the app (English), the supplier by a notice email in their saved language.
  await notifyUsers(c.admin, await adminUserIds(c.admin), {
    kind: 'supplier_mfa_reset',
    title: `Two-step sign-in reset for supplier login ${user.email ?? userId}`,
    body: `${c.who.email} reset it${supplierCode ? ` (${supplierCode})` : ''}${signedOut ? ' and they were signed out' : ''}. Reason: ${reason}`,
    link: '/admin/sourcing/supplier-access',
  });
  const notice = supplierMfaResetEmail({ to: user.email ?? null, locale: await supplierLocale(c.admin, userId), at });
  const mail = await sendEmail(notice);
  if (!mail.ok) console.error('supplier two-step reset email failed:', mail.error);

  const warnings = [
    ...(mail.ok ? [] : [`the notice email to ${user.email} was not sent: ${mail.error}`]),
    ...(signedOut ? [] : ['their current sessions could not be ended, so an open session keeps working until it expires (at most 1 hour)']),
  ];
  return NextResponse.json({
    ok: true, removed, signedOut,
    email: mail.ok ? (mail.dryRun ? 'dry_run' : 'sent') : 'failed',
    emailLanguage: notice.locale,
    emailWarning: warnings.length ? `The two-step sign-in was reset, but ${warnings.join('; and ')}.` : undefined,
    ...audited,
  });
}
