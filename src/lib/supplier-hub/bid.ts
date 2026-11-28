// The supplier's bid form (2026-11-27, approved). Pure; the tests load it directly.
// A supplier enters their own price, currency, unit, MOQ, quantity breaks, Incoterm and named place, lead times, sample
// price, tooling/artwork charges, packing, origin, validity, exclusions and notes. They NEVER enter landed cost or
// logistics: RIVIX calculates landed cost from the price and the Incoterm (ranking.ts). A body that tries is refused.
export const BID_INCOTERMS = ['EXW', 'FOB', 'CIF', 'DDP'] as const; // the terms the pricing engine calculates
export type BidValues = {
  unit_price: string; currency: string; price_unit: 'piece' | 'pair' | 'carton'; units_per_carton: number | null;
  moq: number | null; moq_unit: 'piece' | 'pair' | 'carton' | null; quantity_breaks: Array<{ min_qty: number; unit_price: string }>;
  incoterm: (typeof BID_INCOTERMS)[number]; named_place: string; production_lead_days: number; sample_lead_days: number | null;
  sample_price: string | null; tooling_charge: string | null; artwork_charge: string | null; packing: string | null;
  origin_country: string | null; valid_until: string; exclusions: string | null; supplier_notes: string | null;
};
export type BidError = { field: string; code: string };

const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/;
const dec = (v: unknown, places: number, max = 1e9): string | null => {
  const s = typeof v === 'number' ? String(v) : typeof v === 'string' ? v.trim() : '';
  if (!new RegExp(`^\\d{1,10}(\\.\\d{1,${places}})?$`).test(s)) return null;
  return Number(s) <= max ? s : null;
};
const int = (v: unknown, min: number, max: number): number | null => {
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v) : typeof v === 'number' ? v : NaN;
  return Number.isInteger(n) && n >= min && n <= max ? n : null;
};
const text = (v: unknown, max: number): { ok: true; value: string | null } | { ok: false } => {
  if (v === undefined || v === null || (typeof v === 'string' && !v.trim())) return { ok: true, value: null };
  if (typeof v !== 'string' || v.trim().length > max || CONTROL.test(v)) return { ok: false };
  return { ok: true, value: v.trim() };
};
const blank = (v: unknown) => v === undefined || v === null || (typeof v === 'string' && v.trim() === '');

/** today: YYYY-MM-DD (the business day). Returns the values, or every problem as { field, code }. */
export function checkBid(input: Record<string, unknown>, today: string): { value: BidValues } | { errors: BidError[] } {
  const errors: BidError[] = [];
  const err = (field: string, code: string) => errors.push({ field, code });
  for (const k of Object.keys(input)) if (/landed|logistic|total_cost|freight|duty|duties/i.test(k)) err(k, 'landed_cost_not_allowed');
  const unit_price = dec(input.unit_price, 4); if (!unit_price || Number(unit_price) <= 0) err('unit_price', 'price_required');
  const currency = typeof input.currency === 'string' ? input.currency.trim().toUpperCase() : '';
  if (!/^[A-Z]{3}$/.test(currency)) err('currency', 'currency_required');
  const price_unit = input.price_unit as BidValues['price_unit'];
  if (!['piece', 'pair', 'carton'].includes(price_unit as string)) err('price_unit', 'unit_required');
  const moq_unit = blank(input.moq_unit) ? null : (input.moq_unit as BidValues['moq_unit']);
  if (moq_unit !== null && !['piece', 'pair', 'carton'].includes(moq_unit as string)) err('moq_unit', 'unit_invalid');
  const units_per_carton = blank(input.units_per_carton) ? null : int(input.units_per_carton, 1, 100000);
  if (!blank(input.units_per_carton) && units_per_carton === null) err('units_per_carton', 'whole_number');
  if ((price_unit === 'carton' || moq_unit === 'carton') && units_per_carton === null) err('units_per_carton', 'carton_needs_count');
  const moq = blank(input.moq) ? null : int(input.moq, 1, 100000000);
  if (!blank(input.moq) && moq === null) err('moq', 'whole_number');
  const breaks: BidValues['quantity_breaks'] = [];
  const rawBreaks = Array.isArray(input.quantity_breaks) ? input.quantity_breaks : [];
  if (!Array.isArray(input.quantity_breaks) && !blank(input.quantity_breaks)) err('quantity_breaks', 'breaks_invalid');
  if (rawBreaks.length > 10) err('quantity_breaks', 'too_many_breaks');
  for (const b of rawBreaks.slice(0, 10)) {
    const q = int((b as { min_qty?: unknown })?.min_qty, 1, 100000000), p = dec((b as { unit_price?: unknown })?.unit_price, 4);
    if (q === null || !p || Number(p) <= 0) { err('quantity_breaks', 'breaks_invalid'); break; }
    if (breaks.length && q <= breaks[breaks.length - 1].min_qty) { err('quantity_breaks', 'breaks_order'); break; }
    breaks.push({ min_qty: q, unit_price: p });
  }
  const incoterm = typeof input.incoterm === 'string' ? input.incoterm.trim().toUpperCase() : '';
  if (!(BID_INCOTERMS as readonly string[]).includes(incoterm)) err('incoterm', 'incoterm_required');
  const place = text(input.named_place, 120); if (!place.ok || !place.value) err('named_place', 'place_required');
  const production = int(input.production_lead_days, 0, 730); if (production === null) err('production_lead_days', 'lead_time_required');
  const sampleLead = blank(input.sample_lead_days) ? null : int(input.sample_lead_days, 0, 365);
  if (!blank(input.sample_lead_days) && sampleLead === null) err('sample_lead_days', 'whole_number');
  const money = (k: string, places: number) => { if (blank(input[k])) return null; const d = dec(input[k], places); if (d === null) err(k, 'amount_invalid'); return d; };
  const sample_price = money('sample_price', 4), tooling_charge = money('tooling_charge', 2), artwork_charge = money('artwork_charge', 2);
  const packing = text(input.packing, 500); if (!packing.ok) err('packing', 'text_too_long');
  const origin = blank(input.origin_country) ? null : String(input.origin_country).trim().toUpperCase();
  if (origin !== null && !/^[A-Z]{2}$/.test(origin)) err('origin_country', 'country_invalid');
  const valid = typeof input.valid_until === 'string' ? input.valid_until.trim() : '';
  if (!/^\d{4}-\d{2}-\d{2}$/.test(valid) || Number.isNaN(Date.parse(`${valid}T00:00:00Z`))) err('valid_until', 'validity_required');
  else if (valid < today) err('valid_until', 'validity_past');
  const exclusions = text(input.exclusions, 2000); if (!exclusions.ok) err('exclusions', 'text_too_long');
  const notes = text(input.supplier_notes, 2000); if (!notes.ok) err('supplier_notes', 'text_too_long');
  if (errors.length) return { errors };
  return { value: {
    unit_price: unit_price!, currency, price_unit, units_per_carton, moq, moq_unit: moq === null ? null : (moq_unit ?? (price_unit === 'carton' ? 'carton' : price_unit)),
    quantity_breaks: breaks, incoterm: incoterm as BidValues['incoterm'], named_place: (place as { value: string }).value, production_lead_days: production!,
    sample_lead_days: sampleLead, sample_price, tooling_charge, artwork_charge, packing: (packing as { value: string | null }).value, origin_country: origin,
    valid_until: valid, exclusions: (exclusions as { value: string | null }).value, supplier_notes: (notes as { value: string | null }).value,
  } };
}

/**
 * The bid's price per RFQ unit (piece or pair), in the bid's currency, as an exact decimal string with up to 4 places
 * (half up), plus whether it is comparable at all: a price per piece is not comparable with an RFQ in pairs (or the reverse).
 * A carton price is divided by the units per carton (the carton holds the RFQ's unit).
 */
export function pricePerRfqUnit(b: { unit_price: string; price_unit: string; units_per_carton: number | null }, rfqUnit: string): { ok: true; price: string; converted: boolean } | { ok: false; reason: string } {
  if (b.price_unit !== 'carton' && b.price_unit !== rfqUnit) return { ok: false, reason: `priced per ${b.price_unit}, the RFQ is per ${rfqUnit}` };
  const [w, f = ''] = b.unit_price.split('.');
  const scaled = BigInt(w) * BigInt(10000) + BigInt((f + '0000').slice(0, 4));
  if (b.price_unit !== 'carton') return { ok: true, price: b.unit_price, converted: false };
  if (!b.units_per_carton) return { ok: false, reason: 'carton price without units per carton' };
  const n = BigInt(b.units_per_carton);
  const two = BigInt(2);
  const q = (scaled * two + n) / (two * n); // half up, 4 places
  const s = q.toString().padStart(5, '0');
  return { ok: true, price: `${s.slice(0, -4)}.${s.slice(-4)}`, converted: true };
}
/** A quantity in RFQ units (an MOQ in cartons times the units per carton). */
export const unitsOf = (qty: number | null, unit: string | null, unitsPerCarton: number | null): number | null =>
  qty === null ? null : unit === 'carton' ? (unitsPerCarton ? qty * unitsPerCarton : null) : qty;
