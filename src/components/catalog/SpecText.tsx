'use client';
import { OTHER_PREFIX, type Spec } from '@/lib/catalog-families';
import type { FamilyDisplay } from '@/lib/family-translations';
import { useT } from '@/i18n/client';

// A customer's spec as PLAIN TEXT (2026-11-26): React text only, line breaks kept. Never parsed as HTML or markdown, and
// what the customer typed is never translated (translate="no" also stops the browser's own translate feature; 2026-11-27).
// French (2026-11-29): the field names follow the page's language (staff pages get English, the same text as specLines),
// and on a customer page `display` turns the stored ENGLISH option labels and choices into French labels. The stored spec
// never changes; "Other: <typed text>" keeps the typed text exactly.
export default function SpecText({ spec, className = '', display }: { spec: Partial<Spec> | null | undefined; className?: string; display?: FamilyDisplay | null }) {
  const t = useT();
  if (!spec || typeof spec !== 'object') return null;
  const lines: string[] = [];
  for (const o of Array.isArray(spec.options) ? spec.options : []) {
    if (!o || typeof o.label !== 'string') continue;
    const v = String(o.value ?? ''), d = display?.options[o.label];
    const shown = v.startsWith(OTHER_PREFIX) ? `${t('catalog.spec.other')} ${v.slice(OTHER_PREFIX.length)}` : d?.choices[v] ?? v;
    lines.push(`${d?.label ?? o.label}: ${shown}`);
  }
  if (spec.colour) lines.push(`${t('catalog.spec.colour')} ${spec.colour}`);
  if (spec.standard) lines.push(`${t('catalog.spec.standard')} ${spec.standard}`);
  if (spec.branding) lines.push(`${t('catalog.spec.branding')} ${spec.branding}`);
  if (spec.details) lines.push(`${t('catalog.spec.details')} ${spec.details}`);
  if (!lines.length) return null;
  return <span translate="no" className={`block whitespace-pre-line break-words ${className}`}>{lines.join('\n')}</span>;
}
