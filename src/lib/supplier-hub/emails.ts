// The supplier invite email (2026-11-27), in English and Simplified Chinese (the supplier picks a language after signing
// in). AI-drafted Chinese, marked for review with the other supplier texts. Pure: it builds the email only.
import { renderEmailHtml } from '../email-template';
import { tFor } from '../../i18n/dictionaries';
import { effectiveLocale, isLocale } from '../../i18n/config';
import { DEFAULT_TZ } from '../format';
export function supplierInviteEmail(c: { to: string; supplier: string; link: string; days: number }) {
  const en = `RIVIX invites ${c.supplier} to the RIVIX Supplier Hub, where you receive requests for quotation and submit your bids privately. Open the link below to create your login (it works once and expires in ${c.days} days). RIVIX approves each login, and you will set up two-step sign-in with an authenticator app (Microsoft Authenticator, Authy or any TOTP app).`;
  const zh = `RIVIX 邀请 ${c.supplier} 加入 RIVIX 供应商平台。您可以在平台上接收询价并私下提交报价。请打开下方链接创建您的登录账户（链接仅可使用一次，${c.days} 天后失效）。RIVIX 会审核每个登录账户；您需要使用身份验证器应用（Microsoft Authenticator、Authy 或任何 TOTP 应用）设置两步登录。`;
  return {
    to: c.to,
    subject: 'Your RIVIX Supplier Hub invitation / RIVIX 供应商平台邀请',
    text: [en, zh, c.link, 'RIVIX'].join('\n\n'),
    html: renderEmailHtml({ preheader: en, title: 'RIVIX Supplier Hub / RIVIX 供应商平台', paragraphs: [en, zh], button: { label: 'Create your login / 创建登录账户', url: c.link } }),
  };
}

// The notice to a supplier login whose two-step sign-in an admin reset (2026-11-30, approved). In the login's SAVED
// language (English or Simplified Chinese; supplierEmail.* keys, Chinese AI-drafted and marked for review). A NOTICE ONLY:
// no link, no button, no code, nothing to click or reply to (so a copy of it can never be used to act on the account).
// Pure: it builds the email only.
export function supplierMfaResetEmail(c: { to: string | null; locale: string | null | undefined; at: Date }) {
  const locale = effectiveLocale(isLocale(c.locale) ? c.locale : null, 'supplier');
  const t = tFor(locale);
  const date = new Intl.DateTimeFormat(locale, { timeZone: DEFAULT_TZ, year: 'numeric', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', timeZoneName: 'short' }).format(c.at);
  const paragraphs = [t('supplierEmail.mfaReset.lead', { date }), t('supplierEmail.mfaReset.next'), t('supplierEmail.mfaReset.warn'), t('supplierEmail.mfaReset.noReply')];
  return {
    to: c.to,
    locale,
    subject: t('supplierEmail.mfaReset.subject'),
    text: [...paragraphs, 'RIVIX'].join('\n\n'),
    html: renderEmailHtml({ preheader: paragraphs[0], title: t('supplierEmail.mfaReset.title'), paragraphs, lang: locale.slice(0, 2) }),
  };
}
