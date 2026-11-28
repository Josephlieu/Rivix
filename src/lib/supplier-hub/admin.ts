// Supplier Hub, admin side (2026-11-27). Server only.
import type { SupabaseClient } from '@supabase/supabase-js';
import { customerMentions, type Mention } from './names';

export const ADMIN_RFQ_COLUMNS = 'id, number, title, spec, quantity, unit, size_mix, delivery_region, required_by, preferred_incoterm, closes_at, status, text_checked_by_email, text_checked_at, opened_at, closed_at, created_at, updated_at';
export const ADMIN_FILE_COLUMNS = 'id, kind, display_name, mime_type, file_size, file_sha256, released_by_email, released_at, withdrawn_by_email, withdrawn_at, created_at';
export const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

/** The linked customer's company name and customer code (admin only), for the automatic warning (addition a). */
export async function customerWords(admin: SupabaseClient, rfqId: string): Promise<string[]> {
  const { data } = await admin.from('rfq_admin').select('customer:customers(company_name, customer_code)').eq('rfq_id', rfqId).maybeSingle();
  const c = (data as unknown as { customer: { company_name: string | null; customer_code: string | null } | null } | null)?.customer;
  return [c?.company_name ?? '', c?.customer_code ?? ''].filter(Boolean);
}
/** Warnings when the linked customer's name or code appears in the RFQ's text or its file names. */
export async function rfqWarnings(admin: SupabaseClient, rfqId: string, extra: Record<string, string | null | undefined> = {}): Promise<Mention[]> {
  const words = await customerWords(admin, rfqId);
  if (!words.length) return [];
  const { data: r } = await admin.from('rfqs').select('title, spec, delivery_region, size_mix').eq('id', rfqId).maybeSingle();
  const { data: files } = await admin.from('rfq_files').select('display_name').eq('rfq_id', rfqId);
  const fields: Record<string, string> = { title: r?.title ?? '', spec: r?.spec ?? '', delivery_region: r?.delivery_region ?? '', size_mix: JSON.stringify(r?.size_mix ?? []) };
  for (const [i, f] of (files ?? []).entries()) fields[`file ${i + 1}`] = f.display_name as string;
  return customerMentions({ ...fields, ...extra }, words);
}

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
/** RFQ fields an admin types. mode 'create' needs title, quantity, unit and the closing time. */
export function checkRfq(b: Record<string, unknown>, mode: 'create' | 'update'): { values: Record<string, unknown>; errors: string[] } {
  const v: Record<string, unknown> = {}, e: string[] = [];
  const has = (k: string) => mode === 'create' || k in b;
  const txt = (k: string, max: number, req = false) => {
    if (!has(k)) return;
    const s = typeof b[k] === 'string' ? (b[k] as string).trim() : b[k] == null ? '' : null;
    if (s === null || s.length > max || CONTROL.test(s)) { e.push(`${k}: text up to ${max} characters.`); return; }
    if (req && !s) { e.push(`${k} is required.`); return; }
    v[k] = s || (req ? s : k === 'spec' ? '' : null);
  };
  txt('title', 200, true); txt('spec', 10000); txt('delivery_region', 120);
  if (has('quantity')) { const n = Number(b.quantity); if (!Number.isInteger(n) || n < 1 || n > 100000000) e.push('quantity: a whole number from 1.'); else v.quantity = n; }
  if (has('unit')) { if (!['piece', 'pair'].includes(String(b.unit))) e.push('unit: piece or pair.'); else v.unit = b.unit; }
  if (has('size_mix')) {
    const raw = b.size_mix == null || b.size_mix === '' ? [] : b.size_mix;
    if (!Array.isArray(raw) || raw.length > 40 || raw.some((s) => !s || typeof (s as { size?: unknown }).size !== 'string' || !Number.isInteger(Number((s as { qty?: unknown }).qty)) || Number((s as { qty?: unknown }).qty) < 1)) e.push('size_mix: up to 40 sizes with whole quantities.');
    else v.size_mix = (raw as Array<{ size: string; qty: number }>).map((s) => ({ size: s.size.trim().slice(0, 30), qty: Number(s.qty) }));
  }
  if (has('required_by')) { const d = b.required_by; if (d == null || d === '') v.required_by = null; else if (typeof d !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d)) e.push('required_by: YYYY-MM-DD.'); else v.required_by = d; }
  if (has('preferred_incoterm')) { const t = b.preferred_incoterm; if (t == null || t === '') v.preferred_incoterm = null; else if (!['EXW', 'FOB', 'CIF', 'DDP'].includes(String(t))) e.push('preferred_incoterm: EXW, FOB, CIF or DDP.'); else v.preferred_incoterm = t; }
  if (has('closes_at')) { const t = typeof b.closes_at === 'string' ? Date.parse(b.closes_at) : NaN; if (Number.isNaN(t)) e.push('closes_at: a date and time.'); else v.closes_at = new Date(t).toISOString(); }
  return { values: v, errors: e };
}
