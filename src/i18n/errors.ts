// Customer-visible error messages (2026-11-29). The server's input checks are shared with staff pages and stay in English;
// the customer side translates a message by matching it against the English templates of the `errors.` group
// ("Size {size} is listed twice."), then filling the same values into the page's language. A message with no template is
// shown as it came (the i18n-customer test fails if a customer page shows one). Pure: relative imports only.
import type { Messages, T, MessageKey } from './translate';

type Compiled = { key: string; re: RegExp; names: string[]; literal: number };
const compiled = new WeakMap<Messages, Compiled[]>();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function compile(templates: Messages): Compiled[] {
  let c = compiled.get(templates);
  if (c) return c;
  c = Object.entries(templates).map(([key, text]) => {
    const names: string[] = [];
    const re = new RegExp('^' + text.split(/(\{\w+\})/).map((part) => {
      const m = /^\{(\w+)\}$/.exec(part);
      if (m) { names.push(m[1]); return '([\\s\\S]+?)'; }
      return escape(part);
    }).join('') + '$');
    return { key, re, names, literal: text.replace(/\{\w+\}/g, '').length };
  });
  // the most specific template first: more fixed text wins ("The note must be text." beats "{label} must be text.")
  c.sort((a, b) => b.literal - a.literal || a.names.length - b.names.length);
  compiled.set(templates, c);
  return c;
}

/** The English `errors.` group of en-CA as { key: template } (server side: the root layout passes it to the browser). */
export function errorTemplates(enFlat: Messages): Messages {
  return Object.fromEntries(Object.entries(enFlat).filter(([k]) => k.startsWith('errors.')));
}

/** The message in the page's language when it matches a template; otherwise the message as it came. */
export function localizeError(message: string | null | undefined, templates: Messages, t: T): string {
  const msg = String(message ?? '').trim();
  if (!msg) return '';
  for (const { key, re, names } of compile(templates)) {
    const m = re.exec(msg);
    if (m) return t(key as MessageKey, Object.fromEntries(names.map((n, i) => [n, m[i + 1]])));
  }
  return msg;
}
