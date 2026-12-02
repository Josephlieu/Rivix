// Deal Room: the indicative estimate (2026-12-01, approved). PURE: no database, network, clock, environment or AI;
// relative imports only, so the tests load it directly. Exact fractions (../pricing/decimal); nothing is a float.
//   Prices come only from an admin-approved price list per family and currency: a "from" price and a MINIMUM price per
//   unit. The minimum never leaves the server (publicEstimate drops everything about it).
//   Units of a line = headcount x the per-person quantity.
//   Discount = the volume tier reached (by people or by units, as the rules say) and the term (one-time, annual,
//   multi-year), added or compounded as the rules say, then capped at the rules' combined maximum.
//   Unit price = from x (1 - discount), rounded ONCE, half up, to the cent; a line never goes below the family's
//   minimum (if it would, the minimum is used). Line = unit price x units. Options (embroidery per logo per unit, name
//   tags per unit, the fit kit once) are added undiscounted; the admin's promises can make embroidery free or shipping
//   free to some provinces. Likely range = total less low% to total plus high%, the low end never below units x minimum.
//   floorWarnings(): which families the rules could push to their minimum (or whose range bottom would show it), so the
//   admin can fix the rules before a clamped price reveals the floor.
import { add, cmp, div, int, mul, ONE, parseNumber, rat, roundHalfUp, scaledToText, sub, ZERO, type Rational } from '../pricing/decimal';

export const PROVINCES = ['AB', 'BC', 'MB', 'NB', 'NL', 'NS', 'NT', 'NU', 'ON', 'PE', 'QC', 'SK', 'YT'] as const;
export const TERMS = ['one_time', 'annual', 'multi_year'] as const;
export const TIMELINES = ['asap', '1_3_months', '3_6_months', 'over_6_months'] as const;
export const LIMITS = { headcount: 100_000, perPerson: 50, lines: 40, sites: 500, tiers: 10 } as const;
export type Term = typeof TERMS[number];

export type Rules = {
  basis: 'people' | 'units';
  tiers: Array<{ min: number; pct: string }>;
  terms: Record<Term, string>;
  combine: 'add' | 'compound';
  max_combined_pct: string;
  options: { embroidery_per_logo_unit: string; max_logos: number; name_tag_unit: string; fit_kit_flat: string };
  promises: { free_embroidery_min_units: number | null; free_shipping: { provinces: string[]; min_total: string } | null };
  range: { low_pct: string; high_pct: string };
};
export type PriceList = { family_id: string; currency: string; from_price: string; min_price: string };
export type Program = { province: string | null; sites: number; term: Term; timeline: string | null; logos: number; name_tags: boolean; colour: string | null; fit_kit: boolean };
export type BuildInput = { industry_key: string | null; headcount: number; lines: Array<{ family_id: string; per_person: number }>; program: Program };

const HUNDRED = int(BigInt(100));
const pctR = (s: string) => div(parseNumber(s, 'percent', { maxDecimals: 4 }), HUNDRED);
const moneyR = (s: string) => parseNumber(s, 'amount', { maxDecimals: 2 });
const cents = (r: Rational) => roundHalfUp(r, 2);
const text = (c: bigint) => scaledToText(c, 2);
// Untrusted JSON is walked with this one loose type; every value is checked before it is used.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = any;
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);

// ---- Checking what an admin saves --------------------------------------------------------------------------------------
const isPct = (v: unknown, max: number) => typeof v === 'string' && /^\d{1,3}(\.\d{1,4})?$/.test(v) && Number(v) <= max;
const isMoney = (v: unknown, max = 100000) => typeof v === 'string' && /^\d{1,7}(\.\d{1,2})?$/.test(v) && Number(v) <= max;
const isInt = (v: unknown, min: number, max: number) => typeof v === 'number' && Number.isSafeInteger(v) && v >= min && v <= max;
export function checkRules(raw: unknown): { rules: Rules } | { errors: string[] } {
  const e: string[] = [];
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Json>;
  if (r.basis !== 'people' && r.basis !== 'units') e.push('Tiers count: people or units.');
  const tiers = Array.isArray(r.tiers) ? r.tiers : null;
  if (!tiers || tiers.length > LIMITS.tiers) e.push(`Volume tiers: a list of up to ${LIMITS.tiers}.`);
  else tiers.forEach((t: Json, i: number) => {
    if (!isInt(t?.min, 1, 10_000_000)) e.push(`Tier ${i + 1}: the threshold is a whole number of at least 1.`);
    if (!isPct(t?.pct, 50)) e.push(`Tier ${i + 1}: the discount is a percent from 0 to 50 (up to 4 decimals).`);
    if (i > 0 && isInt(t?.min, 1, 1e7) && isInt(tiers[i - 1]?.min, 1, 1e7) && t.min <= tiers[i - 1].min) e.push(`Tier ${i + 1}: thresholds must go up.`);
    if (i > 0 && isPct(t?.pct, 50) && isPct(tiers[i - 1]?.pct, 50) && Number(t.pct) < Number(tiers[i - 1].pct)) e.push(`Tier ${i + 1}: a bigger tier cannot give a smaller discount.`);
  });
  for (const k of TERMS) if (!isPct(r.terms?.[k], 50)) e.push(`Term discount (${k.replace('_', '-')}): a percent from 0 to 50.`);
  if (r.combine !== 'add' && r.combine !== 'compound') e.push('Tier and term discounts: added or compounded.');
  if (!isPct(r.max_combined_pct, 60)) e.push('Combined discount cap: a percent from 0 to 60.');
  const o = r.options ?? {};
  if (!isMoney(o.embroidery_per_logo_unit, 1000)) e.push('Embroidery per logo per unit: an amount (2 decimals).');
  if (!isInt(o.max_logos, 0, 4)) e.push('Most logos: 0 to 4.');
  if (!isMoney(o.name_tag_unit, 1000)) e.push('Name tag per unit: an amount.');
  if (!isMoney(o.fit_kit_flat, 100000)) e.push('Fit kit: an amount.');
  const p = r.promises ?? {};
  if (p.free_embroidery_min_units !== null && !isInt(p.free_embroidery_min_units, 1, 10_000_000)) e.push('Free embroidery from: a number of units, or none.');
  if (p.free_shipping !== null) {
    const fs = p.free_shipping ?? {};
    if (!Array.isArray(fs.provinces) || !fs.provinces.length || fs.provinces.some((x: unknown) => !(PROVINCES as readonly string[]).includes(x as string))) e.push('Free shipping: one or more provinces (AB, BC, …), or none.');
    if (!isMoney(fs.min_total, 10_000_000)) e.push('Free shipping from: an amount.');
  }
  if (!isPct(r.range?.low_pct, 50) || !isPct(r.range?.high_pct, 100)) e.push('Likely range: low 0 to 50%, high 0 to 100%.');
  if (e.length) return { errors: e };
  const rules: Rules = {
    basis: r.basis, tiers: tiers!.map((t: Json) => ({ min: t.min, pct: t.pct })), terms: { one_time: r.terms.one_time, annual: r.terms.annual, multi_year: r.terms.multi_year },
    combine: r.combine, max_combined_pct: r.max_combined_pct,
    options: { embroidery_per_logo_unit: o.embroidery_per_logo_unit, max_logos: o.max_logos, name_tag_unit: o.name_tag_unit, fit_kit_flat: o.fit_kit_flat },
    promises: { free_embroidery_min_units: p.free_embroidery_min_units ?? null, free_shipping: p.free_shipping ? { provinces: [...new Set<string>(p.free_shipping.provinces)].sort(), min_total: p.free_shipping.min_total } : null },
    range: { low_pct: r.range.low_pct, high_pct: r.range.high_pct },
  };
  return { rules };
}

/** A build as the customer sends it, checked (never trusted for prices: those come from the server). */
export function checkBuild(raw: unknown, maxLogos = 4): { build: BuildInput } | { errors: string[] } {
  const e: string[] = [];
  const b = (raw && typeof raw === 'object' ? raw : {}) as Record<string, Json>;
  const headcount = b.headcount;
  if (!isInt(headcount, 1, LIMITS.headcount)) e.push(`Headcount: a whole number from 1 to ${LIMITS.headcount.toLocaleString('en-CA')}.`);
  const lines = Array.isArray(b.lines) ? b.lines : [];
  if (lines.length > LIMITS.lines) e.push(`At most ${LIMITS.lines} products in a build.`);
  const seen = new Set<string>();
  const clean: BuildInput['lines'] = [];
  for (const l of lines.slice(0, LIMITS.lines)) {
    if (!isUuid(l?.family_id) || seen.has(l.family_id)) { e.push('A product is missing or listed twice.'); continue; }
    if (!isInt(l?.per_person, 1, LIMITS.perPerson)) { e.push(`Per person: a whole number from 1 to ${LIMITS.perPerson}.`); continue; }
    seen.add(l.family_id); clean.push({ family_id: l.family_id, per_person: l.per_person });
  }
  const p = (b.program && typeof b.program === 'object' ? b.program : {}) as Record<string, Json>;
  const program: Program = {
    province: p.province === null || p.province === undefined || p.province === '' ? null : (PROVINCES as readonly string[]).includes(p.province) ? p.province : (e.push('Province: a Canadian province or territory.'), null),
    sites: p.sites === undefined ? 1 : isInt(p.sites, 1, LIMITS.sites) ? p.sites : (e.push(`Sites: 1 to ${LIMITS.sites}.`), 1),
    term: p.term === undefined ? 'one_time' : (TERMS as readonly string[]).includes(p.term) ? p.term : (e.push('Term: one-time, annual or multi-year.'), 'one_time'),
    timeline: p.timeline === undefined || p.timeline === null || p.timeline === '' ? null : (TIMELINES as readonly string[]).includes(p.timeline) ? p.timeline : (e.push('Timeline is not valid.'), null),
    logos: p.logos === undefined ? 0 : isInt(p.logos, 0, maxLogos) ? p.logos : (e.push(`Logos: 0 to ${maxLogos}.`), 0),
    name_tags: p.name_tags === true,
    colour: typeof p.colour === 'string' && p.colour.trim() ? p.colour.trim().slice(0, 60) : null,
    fit_kit: p.fit_kit === true,
  };
  const industry = typeof b.industry_key === 'string' && /^[a-z0-9][a-z0-9-]{1,39}$/.test(b.industry_key) ? b.industry_key : null;
  if (e.length) return { errors: e };
  return { build: { industry_key: industry, headcount, lines: clean, program } };
}

// ---- The estimate -------------------------------------------------------------------------------------------------------
export type EstimateLine = { family_id: string; per_person: number; units: number; price_on_quote: boolean; from_price: string | null; unit_price: string | null; line_total: string | null; clamped: boolean };
export type Estimate = {
  currency: string; headcount: number; total_units: number;
  discount: { tier_pct: string; term_pct: string; combined_pct: string; capped: boolean };
  tier: { current: { min: number; pct: string } | null; next: { min: number; pct: string; more_needed: number } | null; basis: Rules['basis'] };
  lines: EstimateLine[];
  options: { embroidery: { logos: number; charge: string; free: boolean }; name_tags: { charge: string }; fit_kit: { charge: string } };
  subtotal: string; total: string; range: { low: string; high: string };
  promises: Array<{ kind: 'free_embroidery'; min_units: number } | { kind: 'free_shipping'; province: string; min_total: string }>;
  shipping: 'free' | 'quoted_separately';
  priced_lines: number;
};
const pctText = (r: Rational) => { const s = scaledToText(roundHalfUp(mul(r, HUNDRED), 2), 2); return s.replace(/\.?0+$/, '') || '0'; };

export function combinedDiscount(rules: Rules, count: number, term: Term) {
  const reached = [...rules.tiers].filter((t) => t.min <= count).pop() ?? null;
  const next = rules.tiers.find((t) => t.min > count) ?? null;
  const tier = reached ? pctR(reached.pct) : int(ZERO), termR = pctR(rules.terms[term]);
  const raw = rules.combine === 'add' ? add(tier, termR) : sub(int(ONE), mul(sub(int(ONE), tier), sub(int(ONE), termR)));
  const cap = pctR(rules.max_combined_pct);
  const capped = cmp(raw, cap) > 0;
  return { tier, term: termR, combined: capped ? cap : raw, capped, reached, next };
}

export function estimate(input: BuildInput, rules: Rules, prices: Map<string, PriceList>, currency: string): Estimate {
  const totalUnits = input.lines.reduce((n, l) => n + input.headcount * l.per_person, 0);
  const count = rules.basis === 'people' ? input.headcount : totalUnits;
  const d = combinedDiscount(rules, count, input.program.term);
  let sub0 = ZERO, minSum = ZERO, priced = 0;
  const lines: EstimateLine[] = input.lines.map((l) => {
    const units = input.headcount * l.per_person;
    const pl = prices.get(l.family_id);
    if (!pl || pl.currency !== currency) return { family_id: l.family_id, per_person: l.per_person, units, price_on_quote: true, from_price: null, unit_price: null, line_total: null, clamped: false };
    const from = moneyR(pl.from_price), min = moneyR(pl.min_price);
    let unit = cents(mul(from, sub(int(ONE), d.combined)));
    const minC = cents(min);
    const clamped = unit < minC;
    if (clamped) unit = minC;
    const line = unit * BigInt(units);
    sub0 += line; minSum += minC * BigInt(units); priced++;
    return { family_id: l.family_id, per_person: l.per_person, units, price_on_quote: false, from_price: text(cents(from)), unit_price: text(unit), line_total: text(line), clamped };
  });
  // Options (on the priced units only; the others are priced in the written quote).
  const pricedUnits = lines.filter((l) => !l.price_on_quote).reduce((n, l) => n + l.units, 0);
  const logos = Math.min(input.program.logos, rules.options.max_logos);
  const freeEmb = rules.promises.free_embroidery_min_units !== null && totalUnits >= rules.promises.free_embroidery_min_units && logos > 0;
  const emb = freeEmb ? ZERO : cents(moneyR(rules.options.embroidery_per_logo_unit)) * BigInt(logos) * BigInt(pricedUnits);
  const tags = input.program.name_tags ? cents(moneyR(rules.options.name_tag_unit)) * BigInt(pricedUnits) : ZERO;
  const kit = input.program.fit_kit && priced > 0 ? cents(moneyR(rules.options.fit_kit_flat)) : ZERO;
  const extras = emb + tags + kit;
  const total = sub0 + extras;
  const totalR = rat(total, BigInt(100));
  let low = priced ? cents(mul(totalR, sub(int(ONE), pctR(rules.range.low_pct)))) : ZERO;
  if (low < minSum + extras) low = minSum + extras;
  const high = priced ? cents(mul(totalR, add(int(ONE), pctR(rules.range.high_pct)))) : ZERO;
  const promises: Estimate['promises'] = [];
  if (freeEmb) promises.push({ kind: 'free_embroidery', min_units: rules.promises.free_embroidery_min_units! });
  const fs = rules.promises.free_shipping;
  const freeShip = !!fs && !!input.program.province && fs.provinces.includes(input.program.province) && priced > 0 && cmp(totalR, moneyR(fs.min_total)) >= 0;
  if (freeShip) promises.push({ kind: 'free_shipping', province: input.program.province!, min_total: fs!.min_total });
  return {
    currency, headcount: input.headcount, total_units: totalUnits,
    discount: { tier_pct: pctText(d.tier), term_pct: pctText(d.term), combined_pct: pctText(d.combined), capped: d.capped },
    tier: { current: d.reached, next: d.next ? { ...d.next, more_needed: d.next.min - count } : null, basis: rules.basis },
    lines, options: { embroidery: { logos, charge: text(emb), free: freeEmb }, name_tags: { charge: text(tags) }, fit_kit: { charge: text(kit) } },
    subtotal: text(sub0), total: text(total), range: { low: text(low), high: text(high) }, promises, shipping: freeShip ? 'free' : 'quoted_separately', priced_lines: priced,
  };
}

/** What a customer (or rep) may see: the estimate without anything about the minimum price. */
export function publicEstimate(e: Estimate) {
  return { ...e, lines: e.lines.map((l) => { const c: Partial<EstimateLine> = { ...l }; delete c.clamped; return c as Omit<EstimateLine, 'clamped'>; }), discount: { tier_pct: e.discount.tier_pct, term_pct: e.discount.term_pct, combined_pct: e.discount.combined_pct } };
}

/** Families the rules could push to their minimum (the largest discount = the cap), or whose range bottom would show it. */
export function floorWarnings(rules: Rules, prices: PriceList[]): Array<{ family_id: string; currency: string; kind: 'reaches_minimum' | 'range_shows_minimum'; lowest_unit: string; min_price: string; room_pct: string }> {
  const cap = pctR(rules.max_combined_pct), low = pctR(rules.range.low_pct);
  const out: ReturnType<typeof floorWarnings> = [];
  for (const p of prices) {
    const from = moneyR(p.from_price), min = moneyR(p.min_price);
    const lowest = cents(mul(from, sub(int(ONE), cap)));
    const room = sub(int(ONE), div(min, from)); // the largest discount that stays above the minimum
    if (lowest < cents(min)) out.push({ family_id: p.family_id, currency: p.currency, kind: 'reaches_minimum', lowest_unit: text(lowest), min_price: text(cents(min)), room_pct: pctText(room) });
    else if (cmp(mul(rat(lowest, BigInt(100)), sub(int(ONE), low)), min) < 0) out.push({ family_id: p.family_id, currency: p.currency, kind: 'range_shows_minimum', lowest_unit: text(lowest), min_price: text(cents(min)), room_pct: pctText(room) });
  }
  return out;
}
export const LABEL_KEY = 'dealRoom.label';
