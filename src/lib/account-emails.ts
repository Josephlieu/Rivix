// Emails about account change requests. Pure builders (they import only the template), so the e2e test can check
// them without sending anything.
import { renderEmailHtml } from './email-template';
import { FIELD_LABELS, type RequestField } from './account-fields';
import { emailLang } from './email-i18n';

const siteUrl = () => (process.env.NEXT_PUBLIC_SITE_URL || '').replace(/\/$/, '');

// Sent to the OLD login address when a change is requested, and again when it is approved, so the real owner
// notices if someone else asked for it. In the customer's saved language (`locale`; English when not given; 2026-11-29).
export function loginEmailChangeEmail(c: { oldEmail: string | null; newEmail: string; company?: string | null; stage: 'requested' | 'approved'; locale?: string | null }) {
  const { t, lang, footer } = emailLang(c.locale);
  const hello = c.company ? t('email.hello', { name: c.company }) : t('email.helloPlain');
  const what = c.stage === 'requested' ? t('email.login.leadRequested', { email: c.newEmail }) : t('email.login.leadApproved', { email: c.newEmail });
  const warn = t('email.login.warn');
  const subject = c.stage === 'requested' ? t('email.login.subjectRequested', { email: c.newEmail }) : t('email.login.subjectApproved', { email: c.newEmail });
  return {
    to: c.oldEmail,
    subject,
    text: `${hello}\n\n${what}\n\n${warn}\n\nRIVIX`,
    html: renderEmailHtml({ preheader: what, title: t('email.login.title'), paragraphs: [hello, what, warn], closing: t('email.login.closing'), lang, footer }),
  };
}

// Sent to each admin when a customer asks for account changes.
export function changeRequestAdminEmail(c: { to: string | null; company: string; customerId: string; changes: { field: RequestField; oldValue: string | null; newValue: string }[] }) {
  const base = siteUrl();
  const link = base ? `${base}/admin/clients/${c.customerId}` : '';
  const lines = c.changes.map((x) => `${FIELD_LABELS[x.field]}: ${x.oldValue || '(empty)'} -> ${x.newValue}`);
  const intro = `${c.company} asked to change their account details. Approve or reject the change on their client page.`;
  return {
    to: c.to,
    subject: `Account change request: ${c.company}`,
    text: `${intro}\n\n${lines.join('\n')}\n\n${link ? `Open the client: ${link}\n\n` : ''}RIVIX portal`,
    html: renderEmailHtml({
      preheader: intro,
      title: 'Account change request',
      paragraphs: [intro, lines.join('\n')],
      button: link ? { label: 'Review the request', url: link } : undefined,
    }),
  };
}
