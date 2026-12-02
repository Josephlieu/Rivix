// The message files (2026-11-27). Server code and tests only: the browser gets one locale's flat messages through the
// provider, never this file. Pure (relative imports; the tests load it directly).
import en from './messages/en-CA.json' with { type: 'json' };
import fr from './messages/fr-CA.json' with { type: 'json' };
import us from './messages/en-US.json' with { type: 'json' };
import zh from './messages/zh-CN.json' with { type: 'json' };
import { type Locale } from './config';
import { chainOf, translator, type Messages, type T } from './translate';

export type Dict = { [k: string]: string | Dict };
export const DICTS: Record<Locale, Dict> = { 'en-CA': en as Dict, 'fr-CA': fr as Dict, 'en-US': us as Dict, 'zh-CN': zh as Dict };

export function flatten(d: Dict, p = '', out: Messages = {}): Messages {
  for (const [k, v] of Object.entries(d)) { if (typeof v === 'string') out[p + k] = v; else flatten(v, `${p}${k}.`, out); }
  return out;
}
/** One locale's messages, merged with its fallback (its own text wins). */
export function flatMessages(locale: Locale): Messages {
  const out: Messages = {};
  for (const l of [...chainOf(locale)].reverse()) Object.assign(out, flatten(DICTS[l]));
  return out;
}
const cache = new Map<Locale, Messages>();
export const messagesFor = (locale: Locale): Messages => { let m = cache.get(locale); if (!m) { m = flatMessages(locale); cache.set(locale, m); } return m; };
export const tFor = (locale: Locale): T => translator(locale, messagesFor(locale));

/** Groups only the server uses (emails, notifications as written, and the privacy and terms pages, drawn on the server).
 *  The browser never gets them (2026-11-29): smaller pages, and no server-only wording in a page's HTML. */
export const SERVER_ONLY_GROUPS = ['email.', 'notify.', 'privacy.', 'terms.', 'supplierEmail.'] as const;
/** Which groups each part of the site sends to the browser (2026-12-02): a page gets only the wording its side uses.
 *  public   = the root layout (sign-in, home, not found, and what every page shares); shell = the root layout on a staff
 *  page (marked by the proxy); staff pages are English, so they need no customer error templates;
 *  customer = the customer portal; staff = rep and admin pages (never Supplier Hub wording, never the customer's Deal
 *  Room or account wording); supplier = the Supplier Hub. A provider deeper in the page replaces the root's messages. */
export type MessageSide = 'public' | 'shell' | 'customer' | 'staff' | 'supplier';
const PUBLIC_GROUPS = ['common', 'switcher', 'home', 'certification', 'login', 'forgot', 'reset', 'notFound', 'errors', 'time'] as const;
export const SIDE_GROUPS: Record<MessageSide, readonly string[]> = {
  public: PUBLIC_GROUPS,
  shell: ['common', 'switcher', 'notFound'], // the root layout on a staff page (the staff layout adds the rest)
  customer: [...PUBLIC_GROUPS, 'nav', 'portal', 'catalog', 'categories', 'orderStatus', 'docs', 'docType', 'notifications', 'sizes', 'account', 'dealRoom'],
  staff: ['common', 'switcher', 'staff', 'notFound', 'time', 'nav', 'notifications', 'portal', 'catalog', 'certification', 'categories', 'sizes', 'docs', 'docType', 'orderStatus'],
  supplier: ['common', 'switcher', 'notFound', 'errors', 'time', 'supplier', 'nda'],
};
const clientCache = new Map<string, Messages>();
/** The messages a page sends to the browser: its side's groups in its locale, never the server-only groups. Every layout
 *  passes its side; without one (checks only) it is every group a browser may ever get. */
export const clientMessagesFor = (locale: Locale, side?: MessageSide): Messages => {
  const key = `${side ?? 'any'}|${locale}`;
  let m = clientCache.get(key);
  if (!m) {
    const groups = side ? SIDE_GROUPS[side] : null;
    m = Object.fromEntries(Object.entries(messagesFor(locale)).filter(([k]) => !SERVER_ONLY_GROUPS.some((g) => k.startsWith(g)) && (!groups || groups.some((g) => k.startsWith(`${g}.`)))));
    clientCache.set(key, m);
  }
  return m;
};
