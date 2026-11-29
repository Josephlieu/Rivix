// French for product families (2026-11-29, approved: languages A2). DISPLAY ONLY: carts, quote requests, samples, orders
// and RFQs always store the canonical English values of product_families; the customer sees the French label, staff and
// suppliers always get English. A field with no French falls back to English. Category names come from message keys
// (categories.<key>), falling back to the database label.
// Pure checks (relative imports): the admin route and the tests use them directly.
import { SPEC_LIMITS, type OptionGroup } from './catalog-families';

export const TRANSLATION_LANGUAGES = ['fr-CA'] as const;
export type TranslationLanguage = (typeof TRANSLATION_LANGUAGES)[number];
export const TRANSLATION_COLUMNS = 'family_id, language, name, description, option_labels, updated_at, updated_by_email';
/** { "<English group label>": { label?: "<French>", choices?: { "<English choice>": "<French>" } } } */
export type OptionLabels = Record<string, { label?: string; choices?: Record<string, string> }>;
export type TranslationRow = { family_id: string; language: string; name: string | null; description: string | null; option_labels: OptionLabels };

/** What a customer page shows for one family (every field already falls back to English). */
export type FamilyDisplay = {
  name: string; description: string | null; categoryLabel: string;
  /** Per English group label: its shown label and, per English choice, the shown label. */
  options: Record<string, { label: string; choices: Record<string, string> }>;
};

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const clean = (v: unknown, max: number, what: string, multiline = false): { value: string | null } | { error: string } => {
  if (v === undefined || v === null) return { value: null };
  if (typeof v !== 'string') return { error: `${what} must be text.` };
  const s = multiline ? v.replace(/\r\n?/g, '\n').trim() : v.replace(/\s+/g, ' ').trim();
  if (!s) return { value: null };
  if (s.length > max) return { error: `${what} is too long (at most ${max} characters).` };
  if (CONTROL.test(s.replace(/\n/g, ''))) return { error: `${what} contains characters that cannot be stored.` };
  return { value: s };
};

/**
 * The admin's French for one family. Every key of option_labels must be a real group of the family, every choice key a
 * real choice of that group (so a French label can never stand for a value the customer could not pick in English).
 */
export function checkTranslation(input: Record<string, unknown>, family: { typical_options: OptionGroup[] }):
  { value: { name: string | null; description: string | null; option_labels: OptionLabels } } | { error: string } {
  const name = clean(input.name, 120, 'The French name'); if ('error' in name) return name;
  const description = clean(input.description, 4000, 'The French description', true); if ('error' in description) return description;
  const raw = input.option_labels ?? {};
  if (typeof raw !== 'object' || Array.isArray(raw) || raw === null) return { error: 'The French option labels must be a list per option.' };
  const out: OptionLabels = {};
  for (const [group, val] of Object.entries(raw as Record<string, unknown>)) {
    const g = family.typical_options.find((x) => x.label === group);
    if (!g) return { error: `"${group}" is not an option of this product.` };
    const v = (val && typeof val === 'object' && !Array.isArray(val) ? val : {}) as Record<string, unknown>;
    const label = clean(v.label, SPEC_LIMITS.label, `The French label of "${group}"`); if ('error' in label) return label;
    const choices: Record<string, string> = {};
    const rc = v.choices ?? {};
    if (typeof rc !== 'object' || Array.isArray(rc) || rc === null) return { error: `The French choices of "${group}" must be a list.` };
    for (const [choice, fr] of Object.entries(rc as Record<string, unknown>)) {
      if (!g.choices.includes(choice)) return { error: `"${choice}" is not a choice of "${group}".` };
      const c = clean(fr, SPEC_LIMITS.choice, `The French label of "${choice}"`); if ('error' in c) return c;
      if (c.value) choices[choice] = c.value;
    }
    if (label.value || Object.keys(choices).length) out[group] = { ...(label.value ? { label: label.value } : {}), ...(Object.keys(choices).length ? { choices } : {}) };
  }
  return { value: { name: name.value, description: description.value, option_labels: out } };
}

/** The display for one family: the French where there is some, English otherwise. */
export function familyDisplay(
  family: { name: string; description: string | null; categoryLabel: string; typicalOptions: OptionGroup[] },
  tr: Pick<TranslationRow, 'name' | 'description' | 'option_labels'> | null | undefined,
  categoryLabel?: string,
): FamilyDisplay {
  const labels = (tr?.option_labels && typeof tr.option_labels === 'object' ? tr.option_labels : {}) as OptionLabels;
  const options: FamilyDisplay['options'] = {};
  for (const g of family.typicalOptions) {
    const l = labels[g.label] ?? {};
    options[g.label] = { label: l.label || g.label, choices: Object.fromEntries(g.choices.map((c) => [c, l.choices?.[c] || c])) };
  }
  return { name: tr?.name || family.name, description: tr?.description ?? family.description, categoryLabel: categoryLabel ?? family.categoryLabel, options };
}
