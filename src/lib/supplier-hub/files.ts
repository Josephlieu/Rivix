// Supplier Hub files (2026-11-27). Pure; the tests load it directly. The type is ALWAYS taken from the file's contents,
// never from its name or the type the browser declared (addition d).
//   RFQ files (to suppliers): PDF, JPEG, PNG, WebP, Excel (.xlsx); up to RFQ_FILE_MAX_BYTES. Images are re-encoded by the
//     server (metadata gone) and every file gets a neutral name ("RFQ-2026-0001-drawing-1.pdf"); the original name is never
//     stored or shown to suppliers.
//   Supplier documents (from suppliers): PDF, JPEG, PNG; up to BID_DOCUMENT_MAX_BYTES; always served to admins as downloads.
import { BID_DOCUMENT_MAX_BYTES, RFQ_FILE_MAX_BYTES } from './constants';

export type RfqMime = 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp' | 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
export const EXT: Record<RfqMime, string> = { 'application/pdf': 'pdf', 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': 'xlsx' };
const starts = (b: Uint8Array, sig: number[], at = 0) => sig.every((v, i) => b[at + i] === v);
const has = (b: Uint8Array, text: string) => Buffer.from(b.buffer, b.byteOffset, b.byteLength).includes(Buffer.from(text, 'latin1'));

export function sniff(bytes: Uint8Array): RfqMime | null {
  if (starts(bytes, [0x25, 0x50, 0x44, 0x46, 0x2d])) return 'application/pdf';
  if (starts(bytes, [0xff, 0xd8, 0xff])) return 'image/jpeg';
  if (starts(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return 'image/png';
  if (starts(bytes, [0x52, 0x49, 0x46, 0x46]) && starts(bytes, [0x57, 0x45, 0x42, 0x50], 8)) return 'image/webp';
  // .xlsx: a ZIP with an Excel workbook inside (not .docx, not any other ZIP). Macro files (.xlsm, vbaProject) are refused.
  if (starts(bytes, [0x50, 0x4b, 0x03, 0x04]) && has(bytes, '[Content_Types].xml') && has(bytes, 'xl/workbook.xml') && !has(bytes, 'vbaProject')) return 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  return null;
}
export function checkRfqFile(bytes: Uint8Array, max = RFQ_FILE_MAX_BYTES): { type: RfqMime } | { error: string; code: string } {
  if (!bytes.length) return { error: 'the file is empty', code: 'file_empty' };
  if (bytes.length > max) return { error: `the file is over ${Math.round(max / 1048576)} MB`, code: 'file_too_large' };
  const t = sniff(bytes);
  return t ? { type: t } : { error: 'only PDF, JPEG, PNG, WebP or Excel (.xlsx) files are accepted (checked by the file content)', code: 'file_type' };
}
export function checkSupplierDocument(bytes: Uint8Array): { type: 'application/pdf' | 'image/jpeg' | 'image/png' } | { error: string; code: string } {
  if (!bytes.length) return { error: 'the file is empty', code: 'file_empty' };
  if (bytes.length > BID_DOCUMENT_MAX_BYTES) return { error: `the file is over ${Math.round(BID_DOCUMENT_MAX_BYTES / 1048576)} MB`, code: 'file_too_large' };
  const t = sniff(bytes);
  return t === 'application/pdf' || t === 'image/jpeg' || t === 'image/png' ? { type: t } : { error: 'only PDF, JPEG or PNG files are accepted (checked by the file content)', code: 'file_type' };
}
/** The neutral name suppliers see: "<RFQ number>-<kind>-<n>.<ext>". */
export const neutralName = (rfqNumber: string, kind: string, n: number, type: RfqMime) => `${rfqNumber}-${kind.replace(/_/g, '-')}-${n}.${EXT[type]}`;
/** A supplier document's display name: the RFQ number, the document type and a counter (the supplier's file name is kept out). */
export const documentName = (rfqNumber: string, docType: string, n: number, type: string) => `${rfqNumber}-${docType.replace(/_/g, '-')}-${n}.${type === 'application/pdf' ? 'pdf' : type === 'image/png' ? 'png' : 'jpg'}`;
