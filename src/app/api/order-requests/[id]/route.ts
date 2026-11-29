import { NextRequest, NextResponse } from 'next/server';
import { customerT } from '@/lib/recipient-locale';
import { createSupabaseServerClient } from '@/lib/supabase-server';
import { createAdminClient } from '@/lib/supabase-admin';
import { readAdminSession, TWO_STEP_REQUIRED } from '@/lib/admin-session';
import { getCurrentRep } from '@/lib/current-rep';
import { clean } from '@/lib/order-input';
import { notifyUsers } from '@/lib/notify';
import { audit } from '@/lib/audit';

// A rep (for one of their own customers) or an admin (any customer) declines an open order request, with a reason the
// customer sees. Body: { action: 'decline', reason }. Turning a request into an order happens in the order routes.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const supabase = await createSupabaseServerClient();
  const sess = await readAdminSession(supabase);
  const user = sess.user;
  if (!user) return NextResponse.json({ error: 'Not authenticated' }, { status: 401 });
  if (sess.isAdmin && !sess.trusted) return NextResponse.json({ error: TWO_STEP_REQUIRED, code: 'mfa_required' }, { status: 401 });

  const isAdmin = sess.trusted;
  const rep = isAdmin ? null : await getCurrentRep();
  if (!isAdmin && !rep) return NextResponse.json({ error: 'Only the sales rep or an admin can do this.' }, { status: 403 });

  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (body?.action !== 'decline') return NextResponse.json({ error: 'Unknown action.' }, { status: 400 });
  const reason = clean(body.reason, 500);
  if (!reason) return NextResponse.json({ error: 'Give the customer a reason.' }, { status: 400 });

  const admin = createAdminClient();
  const { data: r } = await admin.from('order_requests').select('id, customer_id, status, kind, customers(user_id, rep_id)').eq('id', id).maybeSingle();
  const cust = (r as unknown as { customers?: { user_id: string | null; rep_id: string | null } } | null)?.customers;
  // A rep only for their own customers; same answer whether it does not exist or is someone else's.
  if (!r || (!isAdmin && cust?.rep_id !== rep!.id)) return NextResponse.json({ error: 'Request not found.' }, { status: 404 });
  if (r.status !== 'open') return NextResponse.json({ error: 'This request has already been handled.' }, { status: 409 });

  const { data: done } = await admin
    .from('order_requests')
    .update({ status: 'declined', decline_reason: reason, decided_by: isAdmin ? user.email || 'admin' : rep!.name, decided_at: new Date().toISOString() })
    .eq('id', id)
    .eq('status', 'open')
    .select('id');
  if (!done?.length) return NextResponse.json({ error: 'This request has already been handled.' }, { status: 409 });

  const audited = await audit(admin, { userId: user.id, role: isAdmin ? 'admin' : 'rep', email: user.email ?? null }, {
    action: 'order_request.decline', table: 'order_requests', id, route: 'PATCH /api/order-requests/[id]',
    before: { status: 'open' }, after: { status: 'declined' }, note: reason,
  });

  const ct = await customerT(admin, cust?.user_id);
  await notifyUsers(admin, [cust?.user_id], {
    kind: 'order_request_declined',
    title: r.kind === 'reorder' ? ct.t('notify.request.reorderDeclined') : ct.t('notify.request.quoteDeclined'),
    body: reason,
    link: '/portal/requests',
  });
  return NextResponse.json({ ok: true, ...audited });
}
