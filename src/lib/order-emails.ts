// The email sent to a customer when an admin moves their order to a new stage or adds shipping details.
// A pure builder (it imports only the template and the messages), so it can be checked without sending anything.
// French (2026-11-29): written in the customer's saved language (`locale`; English when not given). The stage is stored
// in English and shown by its label; carrier, tracking number and the admin's note are kept as typed.
import { renderEmailHtml } from './email-template';
import { emailLang } from './email-i18n';
import { statusLabel } from '../i18n/labels';

const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || '').replace(/\/$/, '');

export function orderUpdateEmail(c: {
  company?: string | null;
  to?: string | null;
  batch: string;
  stage?: string | null;    // the new stage, when the stage changed
  note?: string | null;     // the admin's note on the stage change
  carrier?: string | null;  // shipping details, when they are set
  tracking?: string | null;
  locale?: string | null;   // the customer's saved language
}) {
  const { t, lang, footer } = emailLang(c.locale);
  const base = siteUrl();
  const link = base ? `${base}/portal/orders/${encodeURIComponent(c.batch)}` : '';
  const hello = c.company ? t('email.hello', { name: c.company }) : t('email.helloPlain');
  const hasShipping = Boolean(c.carrier || c.tracking);
  const stage = c.stage ? statusLabel(t, c.stage) : null;
  const subject = stage ? t('email.order.subjectStage', { batch: c.batch, stage }) : t('email.order.subjectShipping', { batch: c.batch });
  const lead = stage ? t('email.order.leadStage', { batch: c.batch, stage }) : t('email.order.leadShipping', { batch: c.batch });
  const carrierLabel = t('email.order.carrier'), trackingLabel = t('email.order.tracking');
  const shipLines = [c.carrier ? `${carrierLabel}: ${c.carrier}` : '', c.tracking ? `${trackingLabel}: ${c.tracking}` : ''].filter(Boolean);

  const text = [
    hello,
    lead,
    c.note ? `${t('email.order.noteFrom')}\n${c.note}` : '',
    hasShipping ? `${t('email.order.shippingDetails')}:\n${shipLines.join('\n')}` : '',
    link ? t('email.order.seeInPortal', { link }) : t('email.order.canSee'),
    'RIVIX',
  ].filter(Boolean).join('\n\n');

  const html = renderEmailHtml({
    preheader: lead,
    title: stage ? t('email.order.titleStage', { batch: c.batch, stage }) : t('email.order.titleShipping', { batch: c.batch }),
    paragraphs: [hello, lead, ...(c.note ? [`${t('email.order.noteFrom')}\n${c.note}`] : [])],
    card: hasShipping
      ? { heading: t('email.order.shippingDetails'), name: t('email.order.cardName', { batch: c.batch }), lines: [{ label: carrierLabel, value: c.carrier || '' }, { label: trackingLabel, value: c.tracking || '' }] }
      : undefined,
    button: link ? { label: t('email.order.view'), url: link } : undefined,
    closing: t('email.questions'),
    lang, footer,
  });

  return { to: c.to ?? null, subject, text, html };
}
