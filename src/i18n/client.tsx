'use client';
// The locale in the browser (2026-11-27). The root layout provides the customer-side locale; the rep and admin layouts
// provide their own (English for now), so every page gets the right one. Only that locale's messages reach the browser.
import { createContext, useContext, useMemo } from 'react';
import { DEFAULT_LOCALE, type Locale } from './config';
import { translator, type Messages, type T } from './translate';
import { localizeError } from './errors';

// `templates`: the English `errors.` messages (customer side only), so a server message can be shown in the page's language.
type Ctx = { selected: Locale; locale: Locale; messages: Messages; templates?: Messages };
const I18nContext = createContext<Ctx>({ selected: DEFAULT_LOCALE, locale: DEFAULT_LOCALE, messages: {} });

export function I18nProvider({ selected, locale, messages, templates, children }: Ctx & { children: React.ReactNode }) {
  const value = useMemo(() => ({ selected, locale, messages, templates }), [selected, locale, messages, templates]);
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}
/** The locale this page is drawn in (language and formats). */
export const useLocale = (): Locale => useContext(I18nContext).locale;
/** What the person chose in the switcher (may differ: staff pages stay in English). */
export const useSelectedLocale = (): Locale => useContext(I18nContext).selected;
export function useT(): T {
  const { locale, messages } = useContext(I18nContext);
  return useMemo(() => translator(locale, messages), [locale, messages]);
}
/** A server error message in the page's language (see errors.ts); English pages get it as it came. */
export function useErrorText(): (message: string | null | undefined, fallback?: string) => string {
  const { locale, messages, templates } = useContext(I18nContext);
  return useMemo(() => {
    const t = translator(locale, messages);
    return (message, fallback) => (message ? (templates ? localizeError(message, templates, t) : String(message)) : (fallback ?? ''));
  }, [locale, messages, templates]);
}
/**
 * A label for a value that is STORED in English (a document type, a category, an option): the translation under
 * `<prefix><value>` when there is one, else the value itself. The stored value never changes (2026-11-29).
 */
export function useLabelOf(): (prefix: string, value: string) => string {
  const { messages } = useContext(I18nContext);
  return useMemo(() => (prefix, value) => messages[`${prefix}${value}`] ?? value, [messages]);
}
