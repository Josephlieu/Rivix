// The two emails sent when a customer's rep changes: a branded HTML version plus a plain-text fallback.
// Pure builders (they import only the template), so they can be checked without sending anything.
import { renderEmailHtml } from './email-template';
import { emailLang } from './email-i18n';

type RepInfo = { name: string; title?: string | null; email?: string | null; phone?: string | null };

const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || '').replace(/\/$/, '');

// The two emails sent when a customer's rep changes: one to the customer, one to the NEW rep (if there is one).
// Pure text builders, so they can be checked without sending anything.
export function repChangeEmails(c: {
  company: string;
  customerEmail?: string | null;
  customerPhone?: string | null;
  newRep: RepInfo | null;
  oldRep?: RepInfo | null; // the rep who just lost the customer (gets a short "no longer assigned" email)
  customerLocale?: string | null; // the customer's saved language (their email only)
}) {
  const base = siteUrl();
  // The customer's email is in their saved language (2026-11-29); the two rep emails stay English (staff).
  const { t, lang, footer } = emailLang(c.customerLocale);
  const cl = (r: RepInfo) => [r.name + (r.title ? `, ${r.title}` : ''), r.email ? `${t('email.rep.email')}: ${r.email}` : '', r.phone ? `${t('email.rep.phone')}: ${r.phone}` : ''].filter(Boolean).join('\n');
  const where = base ? `: ${base}/portal` : '.';
  const hello = t('email.hello', { name: c.company });
  const customerText = c.newRep
    ? `${hello}\n\n${t('email.rep.changedNewContact')}\n\n${cl(c.newRep)}\n\n${t('email.rep.lookAfter')} ${t('email.rep.detailsInPortal')}${where}\n\nRIVIX`
    : `${hello}\n\n${t('email.rep.noneText')}${where}\n\nRIVIX`;
  const customer = {
    to: c.customerEmail ?? null,
    subject: c.newRep ? t('email.rep.subjectNew', { name: c.newRep.name }) : t('email.rep.subjectNone'),
    text: customerText,
    html: renderEmailHtml(
      c.newRep
        ? {
            preheader: t('email.rep.preheaderNew', { name: c.newRep.name }),
            title: t('email.rep.title'),
            paragraphs: [hello, t('email.rep.paragraphNew')],
            card: {
              heading: t('email.rep.cardHeading'),
              name: c.newRep.name + (c.newRep.title ? `, ${c.newRep.title}` : ''),
              lines: [
                { label: t('email.rep.email'), value: c.newRep.email || '', href: c.newRep.email ? `mailto:${c.newRep.email}` : undefined },
                { label: t('email.rep.phone'), value: c.newRep.phone || '', href: c.newRep.phone ? `tel:${c.newRep.phone.replace(/[^\d+]/g, '')}` : undefined },
              ],
            },
            button: base ? { label: t('email.rep.openPortal'), url: `${base}/portal` } : undefined,
            closing: t('email.rep.closingNew'),
            lang, footer,
          }
        : {
            preheader: t('email.rep.preheaderNone'),
            title: t('email.rep.title'),
            paragraphs: [hello, t('email.rep.paragraphNone')],
            button: base ? { label: t('email.rep.openPortal'), url: `${base}/portal` } : undefined,
            closing: t('email.rep.closingNone'),
            lang, footer,
          }
    ),
  };
  const rep = c.newRep
    ? {
        to: c.newRep.email ?? null,
        subject: `New customer assigned: ${c.company}`,
        text: `Hello ${c.newRep.name},\n\n${c.company} has been assigned to you. You can now see their orders and create new ones${base ? `: ${base}/rep/customers` : '.'}\n\nCustomer contact:\n${c.customerEmail ? `Email: ${c.customerEmail}\n` : ''}${c.customerPhone ? `Phone: ${c.customerPhone}\n` : ''}\nRIVIX`,
        html: renderEmailHtml({
          preheader: `${c.company} is now one of your customers.`,
          title: 'A new customer was assigned to you',
          paragraphs: [`Hello ${c.newRep.name},`, `${c.company} has been assigned to you. You can now see their orders and create new ones.`],
          card: {
            heading: 'Customer',
            name: c.company,
            lines: [
              { label: 'Email', value: c.customerEmail || '', href: c.customerEmail ? `mailto:${c.customerEmail}` : undefined },
              { label: 'Phone', value: c.customerPhone || '', href: c.customerPhone ? `tel:${c.customerPhone.replace(/[^\d+]/g, '')}` : undefined },
            ],
          },
          button: base ? { label: 'Open your customers', url: `${base}/rep/customers` } : undefined,
        }),
      }
    : null;
  const previous = c.oldRep
    ? {
        to: c.oldRep.email ?? null,
        subject: `${c.company} is no longer assigned to you`,
        text: `Hello ${c.oldRep.name},\n\n${c.company} is no longer assigned to you. ${c.newRep ? `They were moved to ${c.newRep.name}.` : 'They are now handled directly by admin.'} You will no longer see their orders.\n\nRIVIX`,
        html: renderEmailHtml({
          preheader: `${c.company} was moved${c.newRep ? ` to ${c.newRep.name}` : ' to admin'}.`,
          title: 'A customer is no longer assigned to you',
          paragraphs: [
            `Hello ${c.oldRep.name},`,
            `${c.company} is no longer assigned to you. ${c.newRep ? `They were moved to ${c.newRep.name}.` : 'They are now handled directly by admin.'} You will no longer see their orders.`,
          ],
          button: base ? { label: 'Open your customers', url: `${base}/rep/customers` } : undefined,
          closing: 'If you think this is a mistake, please contact the admin team.',
        }),
      }
    : null;
  return { customer, rep, previous };
}
