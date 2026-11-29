'use client';
import { useT } from '@/i18n/client';
import { statusLabel } from '@/i18n/labels';

// The stage is stored in English (staff and the database use it); only its label is translated (2026-11-29).
export function useStatusLabel() { const t = useT(); return (status: string) => statusLabel(t, status); }

const styles: Record<string, string> = {
  'Order Received': 'bg-slate-100 text-slate-600',
  'Sampling & Approval': 'bg-violet-50 text-violet-600',
  'In Production': 'bg-amber-50 text-amber-600',
  'QC & Packaging': 'bg-sky-50 text-sky-600',
  Shipped: 'bg-blue-50 text-blue-600',
  Delivered: 'bg-emerald-50 text-emerald-600',
  Cancelled: 'bg-red-50 text-red-500',
};

export default function OrderStatusBadge({ status }: { status: string }) {
  const label = useStatusLabel();
  return (
    <span className={`inline-block whitespace-nowrap text-[10px] font-black uppercase tracking-widest px-3 py-1 rounded-full ${styles[status] || 'bg-slate-100 text-slate-600'}`}>
      {label(status)}
    </span>
  );
}
