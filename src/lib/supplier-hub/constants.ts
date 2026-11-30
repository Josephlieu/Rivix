// Supplier Hub, Phase 1 (2026-11-27, approved). Pure; the tests load this file directly.
/** The one place to change the RFQ file size limit (with the rfq-files bucket's own setting). 20 MB for now. */
export const RFQ_FILE_MAX_BYTES = 20 * 1024 * 1024;
export const BID_DOCUMENT_MAX_BYTES = 10 * 1024 * 1024;
export const RFQ_BUCKET = 'rfq-files';
export const SUPPLIER_DOCS_BUCKET = 'supplier-documents';
export const INVITE_DAYS = 7;
export const RATE_LIMITS = {
  invite: { failures: 10, minutes: 15 },        // wrong or used invite links, per caller (IP)
  loginEmail: { failures: 5, minutes: 15 },     // wrong passwords, per email
  loginIp: { failures: 20, minutes: 15 },       // wrong passwords, per caller (IP)
  inviteCreate: { count: 20, minutes: 60 },     // invites an admin may create
  // Two-step resets of supplier logins (2026-11-30, approved), counted from the audit log (supplier_user.mfa_reset rows):
  mfaResetAdmin: { count: 5, minutes: 60 },     // resets one admin may do
  mfaResetLogin: { count: 3, minutes: 1440 },   // resets of one supplier login, by any admin
} as const;
export const INCOTERMS = ['EXW', 'FCA', 'FAS', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP'] as const;
export const PRICE_UNITS = ['piece', 'pair', 'carton'] as const;
export const RFQ_UNITS = ['piece', 'pair'] as const;
export const RFQ_FILE_KINDS = ['drawing', 'image', 'spec_sheet', 'branding_artwork', 'other'] as const;
export const DOC_TYPES = ['third_party_certificate', 'accredited_lab_report', 'manufacturer_declaration', 'other'] as const;
/** What a supplier is ever told about an RFQ's outcome (never the number of bids, never who won). */
export type SupplierOutcome = 'open' | 'closed' | 'awarded' | 'not_awarded' | 'cancelled';
export function supplierOutcome(status: string, awardedToThisSupplier: boolean, closesAt?: string, now = Date.now()): SupplierOutcome {
  // Past its deadline an RFQ is closed for bids (the database refuses them), even before an admin closes it.
  if (status === 'open') return closesAt && Date.parse(closesAt) <= now ? 'closed' : 'open';
  if (status === 'cancelled') return 'cancelled';
  if (status === 'awarded') return awardedToThisSupplier ? 'awarded' : 'not_awarded';
  return 'closed';
}
