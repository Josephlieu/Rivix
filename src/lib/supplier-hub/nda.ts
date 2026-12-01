// NDA versions, admin side (2026-11-27). Pure.
export const NDA_COLUMNS = 'id, version, version_label, language, governs, title, body, body_sha256, is_placeholder, published_at, published_by_email, created_at';
export function checkNda(body: Record<string, unknown>, partial: boolean): { values: Record<string, unknown> } | { error: string } {
  const v: Record<string, unknown> = {};
  if (!partial || 'version' in body) { const n = Number(body.version); if (!Number.isInteger(n) || n < 1 || n > 9999) return { error: 'The version is a whole number from 1.' }; v.version = n; }
  if (!partial || 'language' in body) { if (!['en-CA', 'fr-CA', 'zh-CN'].includes(String(body.language))) return { error: 'Choose the language.' }; v.language = body.language; }
  if ('governs' in body) v.governs = body.governs === true;
  if (!partial || 'title' in body) { const t = String(body.title ?? '').trim(); if (!t || t.length > 200) return { error: 'Give a title (up to 200 characters).' }; v.title = t; }
  if (!partial || 'body' in body) { const t = String(body.body ?? ''); if (!t.trim() || t.length > 100000) return { error: 'The text is required.' }; v.body = t; }
  if ('is_placeholder' in body) v.is_placeholder = body.is_placeholder !== false;
  // 2026-11-30: how the version is shown ("1.0"); optional. The SHA-256 of the text is always the database's.
  if ('version_label' in body) { const l = String(body.version_label ?? '').trim(); if (l && !/^[0-9]{1,4}(\.[0-9]{1,4}){0,2}$/.test(l)) return { error: 'The version label looks like 1.0 or 1.0.1.' }; v.version_label = l || null; }
  return { values: v };
}
