// Labels for values that are STORED in English (2026-11-29). Pure (relative imports): server code, emails and tests use it.
// The stored value never changes; only what a customer reads is translated.
import type { MessageKey, T } from './translate';

/** The order stages (orders.status, stored in English) and their message keys. */
export const STATUS_KEYS: Record<string, MessageKey> = {
  'Order Received': 'orderStatus.received', 'Sampling & Approval': 'orderStatus.sampling', 'In Production': 'orderStatus.production',
  'QC & Packaging': 'orderStatus.qc', Shipped: 'orderStatus.shipped', Delivered: 'orderStatus.delivered', Cancelled: 'orderStatus.cancelled',
};
export const statusLabel = (t: T, status: string) => (STATUS_KEYS[status] ? t(STATUS_KEYS[status]) : status);
