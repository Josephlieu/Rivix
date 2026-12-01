// Supplier quote intake: checking what an admin sends (2026-12-01). PURE (relative imports only; the tests load it).
// Each check returns the clean values to store (numbers as exact decimal text) or the list of problems; the database
// checks the same limits again.
type R = Record<string, unknown>;
export type Checked = { values: R; errors: string[] };
const text = (v: unknown, max: number) => (typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : null);
const decRe = (maxInt: number, maxDec: number) => new RegExp(`^\\d{1,${maxInt}}(\\.\\d{1,${maxDec}})?$`);
function dec(b: R, k: string, label: string, e: string[], o: { maxInt?: number; maxDec?: number; required?: boolean; min?: number; maxVal?: number; positive?: boolean } = {}) {
  const v = b[k];
  if (v === undefined) return undefined;
  if (v === null || v === '') { if (o.required) e.push(`${label} is required.`); return null; }
  const s = typeof v === 'number' && Number.isSafeInteger(v) ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!decRe(o.maxInt ?? 9, o.maxDec ?? 6).test(s)) { e.push(`${label} must be a plain decimal number (up to ${o.maxDec ?? 6} decimals), given as text.`); return null; }
  const n = Number(s);
  if (o.positive && !(n > 0)) e.push(`${label} must be more than 0.`);
  if (o.maxVal !== undefined && n > o.maxVal) e.push(`${label} must be at most ${o.maxVal}.`);
  return s;
}
function int(b: R, k: string, label: string, e: string[], min: number, max: number, required = false) {
  const v = b[k];
  if (v === undefined) return undefined;
  if (v === null || v === '') { if (required) e.push(`${label} is required.`); return null; }
  const n = typeof v === 'string' && /^\d+$/.test(v.trim()) ? Number(v) : v;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < min || n > max) { e.push(`${label} must be a whole number from ${min} to ${max}.`); return null; }
  return n;
}
const pick = <T>(v: unknown, list: readonly T[]) => (list.includes(v as T) ? (v as T) : undefined);
const date = (v: unknown) => (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) ? v : undefined);
const set = (out: R, k: string, v: unknown) => { if (v !== undefined) out[k] = v; };

export function checkMasterItem(b: R, mode: 'create' | 'update'): Checked {
  const e: string[] = [], v: R = {};
  const req = mode === 'create';
  if (b.code !== undefined || req) { const c = typeof b.code === 'string' ? b.code.trim().toUpperCase() : ''; if (!/^[A-Z0-9][A-Z0-9-]{1,39}$/.test(c)) e.push('Code: 2 to 40 capital letters, digits or dashes (e.g. GLV-NIT-BLU-35).'); else v.code = c; }
  for (const [k, label, max] of [['item_family', 'Item family', 120], ['description', 'Description', 300]] as const) if (b[k] !== undefined || req) { const t = text(b[k], max); if (!t) e.push(`${label} is required.`); else v[k] = t; }
  if (b.key_specs !== undefined) v.key_specs = text(b.key_specs, 1000);
  if (b.unit !== undefined || req) { const u = pick(b.unit, ['piece', 'pair', 'lb'] as const); if (!u) e.push('Unit: piece, pair or lb.'); else v.unit = u; }
  set(v, 'standard_sell_pack_qty', int(b, 'standard_sell_pack_qty', 'Standard sell pack', e, 1, 1_000_000, req));
  set(v, 'standard_case_qty', int(b, 'standard_case_qty', 'Standard case', e, 1, 10_000_000, req));
  set(v, 'duty_rate_pct', dec(b, 'duty_rate_pct', 'Duty %', e, { maxInt: 3, maxDec: 4, required: req, maxVal: 100 }));
  set(v, 'volume_per_piece_m3', dec(b, 'volume_per_piece_m3', 'm3 per piece', e, { maxInt: 2, maxDec: 12, required: req }));
  set(v, 'target_margin_pct', dec(b, 'target_margin_pct', 'Target margin %', e, { maxInt: 2, maxDec: 3, required: req, positive: true }));
  set(v, 'min_margin_pct', dec(b, 'min_margin_pct', 'Minimum margin %', e, { maxInt: 2, maxDec: 3, required: req }));
  if (b.medical !== undefined) v.medical = b.medical === true;
  if (b.active !== undefined) v.active = b.active !== false;
  for (const k of ['product_id', 'family_id']) if (b[k] !== undefined) { if (b[k] === null || isId(b[k])) v[k] = b[k]; else e.push(`${k} is not an id.`); }
  if (typeof v.target_margin_pct === 'string' && typeof v.min_margin_pct === 'string' && Number(v.min_margin_pct) > Number(v.target_margin_pct)) e.push('The minimum margin cannot be above the target margin.');
  return { values: v, errors: e };
}
export function checkRequestLine(b: R, mode: 'create' | 'update'): Checked {
  const e: string[] = [], v: R = {};
  const req = mode === 'create';
  if (b.master_item_id !== undefined || req) { if (!isId(b.master_item_id)) e.push('Choose a master item.'); else v.master_item_id = b.master_item_id; }
  if (b.client_description !== undefined || req) { const t = text(b.client_description, 300); if (!t) e.push('Client description is required.'); else v.client_description = t; }
  set(v, 'client_pack_qty', int(b, 'client_pack_qty', 'Client pack', e, 1, 1_000_000));
  set(v, 'client_case_qty', int(b, 'client_case_qty', 'Client case', e, 1, 10_000_000));
  set(v, 'annual_qty', int(b, 'annual_qty', 'Annual quantity', e, 1, 2_000_000_000));
  set(v, 'max_lead_time_days', int(b, 'max_lead_time_days', 'Longest lead time (days)', e, 0, 3650));
  if (b.required_specs !== undefined) v.required_specs = text(b.required_specs, 1000);
  if (typeof v.client_case_qty === 'number' && typeof v.client_pack_qty === 'number' && v.client_case_qty % v.client_pack_qty !== 0) e.push('The client case must be a whole number of client packs.');
  return { values: v, errors: e };
}
/** Quote line fields an admin may set or correct (never status, checked_by or sources: those are the server's). */
export function checkQuoteFields(b: R): Checked {
  const e: string[] = [], v: R = {};
  if (b.supplier_description !== undefined) { const t = text(b.supplier_description, 500); if (!t) e.push('Supplier description is required.'); else v.supplier_description = t; }
  if (b.master_item_id !== undefined) { if (b.master_item_id === null || isId(b.master_item_id)) v.master_item_id = b.master_item_id; else e.push('master_item_id is not an id.'); }
  if (b.spec_match !== undefined) { if (b.spec_match === null) v.spec_match = null; else { const s = pick(b.spec_match, ['exact', 'partial', 'different'] as const); if (!s) e.push('Spec match: exact, partial or different.'); else v.spec_match = s; } }
  if (b.spec_note !== undefined) v.spec_note = text(b.spec_note, 1000);
  if (b.notes !== undefined) v.notes = text(b.notes, 2000);
  if (b.unit !== undefined) { if (b.unit === null) v.unit = null; else { const u = pick(b.unit, ['piece', 'pair', 'lb'] as const); if (!u) e.push('Unit: piece, pair or lb.'); else v.unit = u; } }
  set(v, 'pcs_per_inner_pack', int(b, 'pcs_per_inner_pack', 'Pieces per inner pack', e, 1, 10_000_000));
  set(v, 'inner_packs_per_case', int(b, 'inner_packs_per_case', 'Inner packs per case', e, 1, 100_000));
  set(v, 'pcs_per_case', int(b, 'pcs_per_case', 'Pieces per case', e, 1, 100_000_000));
  set(v, 'price_per_inner_pack', dec(b, 'price_per_inner_pack', 'Price per inner pack', e, { maxInt: 9, maxDec: 8, positive: true }));
  set(v, 'price_per_case', dec(b, 'price_per_case', 'Price per case', e, { maxInt: 9, maxDec: 8, positive: true }));
  if (b.currency !== undefined) { if (b.currency === null) v.currency = null; else if (typeof b.currency === 'string' && /^[A-Z]{3}$/.test(b.currency)) v.currency = b.currency; else e.push('Currency: a 3-letter code (USD, CAD).'); }
  if (b.incoterm !== undefined) { if (b.incoterm === null) v.incoterm = null; else { const t = pick(b.incoterm, INCOTERMS); if (!t) e.push('Incoterm is not valid.'); else v.incoterm = t; } }
  if (b.incoterm_place !== undefined) v.incoterm_place = text(b.incoterm_place, 120);
  set(v, 'moq_qty', int(b, 'moq_qty', 'MOQ', e, 1, 2_000_000_000));
  if (b.moq_unit !== undefined) { if (b.moq_unit === null) v.moq_unit = null; else { const u = pick(b.moq_unit, ['piece', 'inner_pack', 'case'] as const); if (!u) e.push('MOQ unit: piece, inner_pack or case.'); else v.moq_unit = u; } }
  set(v, 'lead_time_days', int(b, 'lead_time_days', 'Lead time', e, 0, 3650));
  for (const k of ['quote_date', 'valid_until']) if (b[k] !== undefined) { if (b[k] === null) v[k] = null; else { const d = date(b[k]); if (!d) e.push(`${k}: YYYY-MM-DD.`); else v[k] = d; } }
  if (b.price_estimated !== undefined) v.price_estimated = b.price_estimated === true;
  return { values: v, errors: e };
}
export function checkMarketFields(b: R): Checked {
  const e: string[] = [], v: R = {};
  if (b.master_item_id !== undefined) { if (b.master_item_id === null || isId(b.master_item_id)) v.master_item_id = b.master_item_id; else e.push('master_item_id is not an id.'); }
  if (b.source_name !== undefined) { const t = text(b.source_name, 200); if (!t) e.push('Source is required.'); else v.source_name = t; }
  if (b.source_url !== undefined) { if (b.source_url === null || b.source_url === '') v.source_url = null; else if (typeof b.source_url === 'string' && /^https:\/\/\S{3,990}$/.test(b.source_url)) v.source_url = b.source_url; else e.push('Source link must start with https://.'); }
  if (b.description !== undefined) { const t = text(b.description, 500); if (!t) e.push('Description is required.'); else v.description = t; }
  set(v, 'pack_qty', int(b, 'pack_qty', 'Pack quantity', e, 1, 10_000_000));
  set(v, 'case_qty', int(b, 'case_qty', 'Case quantity', e, 1, 100_000_000));
  set(v, 'price', dec(b, 'price', 'Price', e, { maxInt: 9, maxDec: 4, positive: true }));
  if (b.price_basis !== undefined) { const p = pick(b.price_basis, ['pack', 'case'] as const); if (!p) e.push('Price basis: pack or case.'); else v.price_basis = p; }
  if (b.currency !== undefined) { if (b.currency === null) v.currency = null; else if (typeof b.currency === 'string' && /^[A-Z]{3}$/.test(b.currency)) v.currency = b.currency; else e.push('Currency: a 3-letter code.'); }
  if (b.date_checked !== undefined) { if (b.date_checked === null) v.date_checked = null; else { const d = date(b.date_checked); if (!d) e.push('Date checked: YYYY-MM-DD.'); else v.date_checked = d; } }
  if (b.assumed_note !== undefined) v.assumed_note = text(b.assumed_note, 500);
  return { values: v, errors: e };
}
export function checkAssumptions(b: R): Checked {
  const e: string[] = [], v: R = {};
  v.fx_usd_cad = dec(b, 'fx_usd_cad', 'USD to CAD', e, { maxInt: 4, maxDec: 6, required: true, positive: true });
  v.fx_buffer_pct = dec(b, 'fx_buffer_pct', 'FX buffer %', e, { maxInt: 2, maxDec: 4, required: true, maxVal: 50 });
  v.freight_per_container_cad = dec(b, 'freight_per_container_cad', 'Freight per container', e, { maxInt: 8, maxDec: 2, required: true });
  v.m3_per_container = dec(b, 'm3_per_container', 'm3 per container', e, { maxInt: 5, maxDec: 3, required: true, positive: true });
  v.brokerage_pct = dec(b, 'brokerage_pct', 'Brokerage %', e, { maxInt: 3, maxDec: 4, required: true, maxVal: 100 });
  v.undercut_pct = dec(b, 'undercut_pct', 'Undercut %', e, { maxInt: 2, maxDec: 4, required: true, maxVal: 50 });
  v.price_conflict_pct = dec(b, 'price_conflict_pct', 'Price conflict %', e, { maxInt: 3, maxDec: 4, required: true, maxVal: 100 });
  v.stale_after_days = int(b, 'stale_after_days', 'Stale after (days)', e, 1, 3650, true);
  v.approval_threshold_cad = dec(b, 'approval_threshold_cad', 'Manager threshold (CAD a year)', e, { maxInt: 12, maxDec: 2, required: true });
  v.deep_undercut_trigger_pct = dec(b, 'deep_undercut_trigger_pct', 'Deep undercut trigger %', e, { maxInt: 3, maxDec: 4, required: true, maxVal: 100 });
  v.deep_undercut_price_pct = dec(b, 'deep_undercut_price_pct', 'Deep undercut price %', e, { maxInt: 3, maxDec: 4, required: true, maxVal: 100 });
  const note = text(b.note, 1000); if (!note || note.length < 3) e.push('Say why the assumptions change (3 characters or more).'); else v.note = note;
  return { values: v, errors: e };
}
export const reasonOf = (v: unknown) => { const t = typeof v === 'string' ? v.trim() : ''; return t.length >= 3 && t.length <= 1000 ? t : null; };
export const isId = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export const INCOTERMS = ['EXW', 'FCA', 'FAS', 'FOB', 'CFR', 'CIF', 'CPT', 'CIP', 'DAP', 'DPU', 'DDP'] as const;
