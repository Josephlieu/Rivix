// Supplier NDA acceptance records (2026-11-30, approved). Pure (relative imports only), so the tests load it directly.
//   - the two typed names: whitespace collapsed, 2 to 200 characters, no control characters;
//   - the company-name check: the typed name against the supplier record, ignoring case, spaces, punctuation and the
//     usual company-type words at the end ("Co., Ltd.", "Company Limited", 有限公司). A difference is FLAGGED for admins, never blocked;
//   - the IP address: only from headers Vercel sets itself (x-vercel-forwarded-for, then x-real-ip), never from the
//     client-controllable x-forwarded-for. Off Vercel: the tests' stand-in x-rivix-test-ip (only with RIVIX_TEST_IP=1,
//     which only the local test server sets), else "local-dev";
//   - the SHA-256 of the exact NDA text (UTF-8), as the database computes it;
//   - CSV cells that a spreadsheet never runs as a formula.
import crypto from 'crypto';

export const NAME_MIN = 2, NAME_MAX = 200;

/** A typed name, cleaned; or null when it is missing, too short or too long, or has control characters. */
export function cleanTypedName(v: unknown): string | null {
  if (typeof v !== 'string') return null;
  if (/[\u0000-\u001f\u007f]/.test(v.replace(/[\t\n\r]/g, ' '))) return null;
  const s = v.normalize('NFC').replace(/\s+/g, ' ').trim();
  return s.length >= NAME_MIN && s.length <= NAME_MAX ? s : null;
}

// The usual company-type words. At the END of a name they are left out of the check ("ZZ Works" = "ZZ Works Co., Ltd."),
// but never the whole name.
const COMPANY_TYPE = new Set(['limited', 'ltd', 'company', 'co', 'corporation', 'corp', 'incorporated', 'inc', 'llc']);
const ZH_COMPANY_TYPE = /(股份有限公司|有限责任公司|有限公司)$/;
/** The comparable form of a company name (for the check only; the record keeps exactly what was typed). */
export function companyKey(name: string): string {
  const words = name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
  while (words.length > 1 && COMPANY_TYPE.has(words[words.length - 1])) words.pop();
  const key = words.join('');
  const zh = key.replace(ZH_COMPANY_TYPE, '');
  return zh.length > 0 ? zh : key;
}
export function companyNamesMatch(typed: string, record: string): boolean {
  const a = companyKey(typed), b = companyKey(record);
  return a.length > 0 && a === b;
}

type Env = { VERCEL?: string; RIVIX_TEST_IP?: string; [k: string]: string | undefined };
const ipShape = (v: string | null | undefined) => {
  const s = (v ?? '').split(',')[0].trim();
  return /^[0-9A-Fa-f:.]{2,64}$/.test(s) ? s : null;
};
/** The IP address recorded with an acceptance. `get` reads a request header. */
export function acceptanceIp(get: (name: string) => string | null, env: Env): string {
  if (env.VERCEL === '1') return ipShape(get('x-vercel-forwarded-for')) ?? ipShape(get('x-real-ip')) ?? 'unknown';
  if (env.RIVIX_TEST_IP === '1') return ipShape(get('x-rivix-test-ip')) ?? 'local-dev';
  return 'local-dev';
}

/** SHA-256 (hex) of a text's UTF-8 bytes: the same as the database's body_sha256. */
export const sha256Hex = (text: string) => crypto.createHash('sha256').update(text, 'utf8').digest('hex');

export const versionLabel = (v: { version: number; version_label?: string | null }) => v.version_label || String(v.version);

/** One CSV cell: quoted, inner quotes doubled; a value a spreadsheet would run as a formula gets a leading '. */
export function csvCell(v: unknown): string {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return `"${s.replace(/"/g, '""')}"`;
}
export const csvLines = (rows: unknown[][]) => '﻿' + rows.map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
