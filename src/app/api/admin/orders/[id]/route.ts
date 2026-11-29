import { NextRequest, NextResponse } from 'next/server';
import { customerT } from '@/lib/recipient-locale';
import { statusLabel } from '@/i18n/labels';
import { customerLocaleById } from '@/lib/recipient-locale';
import { getAdminIdentity, requireAdmin } from '@/lib/require-admin';
import { createAdminClient } from '@/lib/supabase-admin';
import { logForOrder } from '@/lib/rep-activity';
import { emailsOnStage, isOrderStage } from '@/lib/order-stages';
import { sendEmail } from '@/lib/email';
import { orderUpdateEmail } from '@/lib/order-emails';
import { customerParties, notifyUsers } from '@/lib/notify';
import { invalidateDashboard } from '@/lib/dashboard-data';
import { audit, adminActor } from '@/lib/audit';

const clean = (v: unknown, max: number) => String(v ?? '').trim().slice(0, max);

// One order with everything admin needs: customer, rep, products and timeline.
export async function GET(_req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const denied = await requireAdmin();
  if (denied) return denied;

  const { id } = await params;
  const admin = createAdminClient();

  const { data: order } = await admin
    .from('orders')
    .select('*, customers(id, company_name, customer_code, contact_email, rep:reps(name, rep_code))')
    .eq('id', id)
    .maybeSingle();
  if (!order) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });

  const [{ data: items }, { data: events }, docs, reqs] = await Promise.all([
    admin.from('order_items').select('*').eq('order_id', id).order('position'),
    admin.from('order_events').select('*').eq('order_id', id).order('created_at', { ascending: false }),
    admin.from('documents').select('id, title, doc_type, file_name, file_size, mime_type, uploaded_by, expires_on, created_at').eq('order_id', id).order('created_at', { ascending: false }),
    admin.from('document_requests').select('id, doc_type, note, status, created_at, done_at, rep:reps(name)').eq('order_id', id).order('created_at', { ascending: false }),
  ]);

  const { customers, ...rest } = order as any;
  // `documents` is empty until the documents SQL has been run.
  return NextResponse.json({ order: rest, customer: customers, items: items || [], events: events || [], documents: docs.data || [], requests: reqs.data || [] });
}

// Admin runs the order: change stage, set carrier + tracking. Every stage
// change lands on the timeline (a database trigger writes it); we then stamp
// who made it, and attach the optional note.
export async function PATCH(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const who = await getAdminIdentity();
  if ('denied' in who) return who.denied;

  const { id } = await params;
  const body = await req.json().catch(() => null);
  if (!body) return NextResponse.json({ error: 'Bad request' }, { status: 400 });

  const admin = createAdminClient();
  const { data: current } = await admin.from('orders').select('id, batch_number, customer_id, status, carrier, tracking_number').eq('id', id).maybeSingle();
  if (!current) return NextResponse.json({ error: 'Order not found.' }, { status: 404 });

  const update: Record<string, unknown> = {};
  let newStatus: string | null = null;

  if ('status' in body) {
    if (!isOrderStage(body.status)) return NextResponse.json({ error: 'That is not a valid stage.' }, { status: 400 });
    if (body.status !== current.status) {
      update.status = body.status;
      newStatus = body.status;
    }
  }
  let shippingChanged = false;
  if ('carrier' in body) {
    const carrier = clean(body.carrier, 100) || null;
    if (carrier !== current.carrier) { update.carrier = carrier; shippingChanged = true; }
  }
  if ('tracking_number' in body) {
    const tn = clean(body.tracking_number, 150) || null;
    if (tn !== current.tracking_number) { update.tracking_number = tn; shippingChanged = true; }
  }

  if (!Object.keys(update).length) return NextResponse.json({ ok: true, changed: false });

  const { error } = await admin.from('orders').update(update).eq('id', id);
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  if (newStatus) invalidateDashboard(); // a stage change moves the stage counts and recent activity
  if (newStatus) await logForOrder(admin, id, { kind: 'order_status', by: who.email, text: (o) => `${o.batch} moved to ${newStatus}` });

  const note = clean(body.note, 2000) || null;
  const audited = newStatus
    ? await audit(admin, adminActor(who), { action: 'order.stage_change', table: 'orders', id, route: 'PATCH /api/admin/orders/[id]', before: { status: current.status }, after: { status: newStatus }, note })
    : {};

  if (newStatus) {
    // The trigger just logged this change; stamp who did it and add the note.
    const { data: ev } = await admin
      .from('order_events')
      .select('id')
      .eq('order_id', id)
      .eq('status', newStatus)
      .order('created_at', { ascending: false })
      .limit(1)
      .maybeSingle();
    if (ev) await admin.from('order_events').update({ created_by: who.email, note }).eq('id', ev.id);

    const parties = await customerParties(admin, current.customer_id);
    const ct = await customerT(admin, parties.customerUserId);
    await notifyUsers(admin, [parties.customerUserId], {
      kind: 'stage_changed',
      title: ct.t('notify.order.stage', { batch: current.batch_number, stage: statusLabel(ct.t, newStatus) }),
      body: note,
      link: `/portal/orders/${current.batch_number}`,
      order_id: id,
    });
    await notifyUsers(admin, [parties.repUserId], {
      kind: 'stage_changed',
      title: `${parties.companyName || 'Customer'}: ${current.batch_number} is now ${newStatus}`,
      body: note,
      link: `/rep/orders/${id}`,
      order_id: id,
    });
  }

  if (shippingChanged) {
    const carrier = (update.carrier ?? current.carrier) || '—';
    const tn = (update.tracking_number ?? current.tracking_number) || '—';
    await admin.from('order_events').insert({
      order_id: id,
      note: `Shipping updated — carrier: ${carrier}, tracking: ${tn}`,
      customer_visible: true,
      created_by: who.email,
    });
    await logForOrder(admin, id, { kind: 'order_note', by: who.email, text: (o) => `Shipping updated on ${o.batch}: carrier ${carrier}, tracking ${tn}` });
  }

  // One email to the customer per save, covering the stage change and/or the new shipping details.
  // sendEmail never throws; a failed email is reported to the admin, the change itself stays.
  const finalCarrier = ((update.carrier ?? current.carrier) as string | null) || null;
  const finalTracking = ((update.tracking_number ?? current.tracking_number) as string | null) || null;
  const emailStage = newStatus && emailsOnStage(newStatus) ? newStatus : null;
  const emailShipping = shippingChanged && Boolean(finalCarrier || finalTracking);
  let emailWarning: string | undefined;
  if (emailStage || emailShipping) {
    const { data: cust } = await admin.from('customers').select('company_name, contact_email').eq('id', current.customer_id).maybeSingle();
    const mail = orderUpdateEmail({
      company: cust?.company_name ?? null,
      to: cust?.contact_email ?? null,
      batch: current.batch_number,
      stage: emailStage,
      note: emailStage ? note : null,
      carrier: finalCarrier,
      tracking: finalTracking,
      locale: await customerLocaleById(admin, current.customer_id), // the customer's saved language
    });
    const r = await sendEmail(mail);
    if (!r.ok) {
      console.error(`order update email failed (${current.batch_number}):`, r.error);
      emailWarning = `The order was updated and the in-app alerts were sent, but the email to the customer was not sent: ${r.error}.`;
    }
  }

  return NextResponse.json({ ok: true, changed: true, emailWarning, ...audited });
}
