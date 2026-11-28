// (a) Automatic warning when a customer's company name or customer code appears in RFQ text or a file name (2026-11-27).
// Pure. Case-insensitive, on word boundaries; very short names (under 4 characters) are matched as whole words only.
const norm = (s: string) => s.normalize('NFKD').replace(/[̀-ͯ]/g, '').toLowerCase();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export type Mention = { field: string; found: string };
export function customerMentions(fields: Record<string, string | null | undefined>, names: Array<string | null | undefined>): Mention[] {
  const words = [...new Set(names.map((n) => (n ?? '').trim()).filter((n) => n.length >= 2))];
  const out: Mention[] = [];
  for (const [field, value] of Object.entries(fields)) {
    const text = norm(value ?? '');
    if (!text) continue;
    for (const w of words) {
      const re = new RegExp(`(^|[^\\p{L}\\p{N}])${escape(norm(w))}($|[^\\p{L}\\p{N}])`, 'u');
      if (re.test(text)) out.push({ field, found: w });
    }
  }
  return out;
}
