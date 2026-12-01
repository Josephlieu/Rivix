// Supplier quote intake: the pricing arithmetic (2026-12-01, approved; SOP "AI-Assisted Supplier Quote Normalization &
// Competitive Pricing", sections 2, 5 and 7). PURE: no database, network, clock, environment or AI; relative imports only,
// so the tests load it directly. Every number is an exact fraction (../pricing/decimal); nothing is a float.
//   Step B  price per piece: inner-pack price / pieces per pack, or case price / pieces per case. Both given and more than
//           price_conflict_pct apart = PRICE_CONFLICT, and the HIGHER is used until an admin confirms the basis.
//   Step C  landed CAD per piece = price x FX x (1 + duty% + brokerage%) + freight per container / m3 per container x m3 per
//           piece. DDP: no duty, no freight. CAD: FX = 1. No Incoterm: treated as FOB (INCOTERM_UNKNOWN).
//   Step D  rank checked exact/partial lines by landed cost; skip (with the reason) MOQ > 2x the annual quantity or a lead
//           time over the client's limit; show the top 3; ties are shown as ties.
//   Step E  target = landed / (1 - target margin); cap = cheapest competitor per piece x (1 - undercut); floor = landed /
//           (1 - min margin); recommended = min(target, cap), never below the floor (cap < floor = CANNOT_WIN_ON_PRICE).
//   Rounding (approved 2026-12-01): ONCE, at the client's pack price, half up to the cent; if half up would put the pack
//           under the floor (the minimum margin), it rounds UP to the cent instead. Case price = pack price x packs per case.
//   Reviewer option: when the pack price is more than deep_undercut_trigger_pct under the competitor's, offer the
//           competitor's price less deep_undercut_price_pct (never below the floor).
//   Holds (approval blocked until cleared): PRICE_CONFLICT, SPEC_DIFFERENT (chosen), SPEC_UNCONFIRMED (chosen, medical
//           item), CANNOT_WIN_ON_PRICE, NO_QUOTE, SUPPLIER_QUOTE_EXPIRED (chosen). Manager sign-off (a second admin): annual
//           sell value over the threshold, a margin under the minimum, or no annual quantity (ANNUAL_QTY_MISSING).
import { add, cmp, div, int, isZero, max, mul, ONE, parseNumber, rat, ratText, roundHalfUp, roundUp, scaledToText, sub, type Rational } from '../pricing/decimal';

export const SOP_FLAGS = ['PRICE_CONFLICT', 'SPEC_UNCONFIRMED', 'SPEC_DIFFERENT', 'PACK_MISMATCH', 'MISSING_PACK_QTY', 'MOQ_TOO_HIGH', 'ESTIMATED_PRICE',
  'NO_QUOTE', 'STALE_MARKET_DATA', 'NO_MARKET_DATA', 'CANNOT_WIN_ON_PRICE', 'INCOTERM_UNKNOWN'] as const;
// Approved 2026-12-01 in addition to the SOP's codes.
export const EXTRA_FLAGS = ['ANNUAL_QTY_MISSING', 'LEAD_TIME_TOO_LONG', 'SUPPLIER_QUOTE_EXPIRED', 'CURRENCY_UNSUPPORTED', 'NOT_FOUND_IN_SOURCE'] as const;
export type FlagCode = typeof SOP_FLAGS[number] | typeof EXTRA_FLAGS[number];
/** Holds a reviewer clears with a reason. NO_QUOTE cannot be cleared (reject the line); ANNUAL_QTY_MISSING is cleared by the manager's sign-off. */
export const REVIEWER_HOLDS: FlagCode[] = ['PRICE_CONFLICT', 'SPEC_DIFFERENT', 'SPEC_UNCONFIRMED', 'CANNOT_WIN_ON_PRICE', 'SUPPLIER_QUOTE_EXPIRED'];
export const SUPPORTED_CURRENCIES = ['USD', 'CAD'];

export type Assumptions = {
  id: string; version: number; fx_usd_cad: string; fx_buffer_pct: string; freight_per_container_cad: string; m3_per_container: string;
  brokerage_pct: string; undercut_pct: string; price_conflict_pct: string; stale_after_days: number; approval_threshold_cad: string;
  deep_undercut_trigger_pct: string; deep_undercut_price_pct: string;
};
export type MasterItem = {
  id: string; code: string; description: string; unit: 'piece' | 'pair' | 'lb'; standard_sell_pack_qty: number; standard_case_qty: number;
  duty_rate_pct: string; volume_per_piece_m3: string; target_margin_pct: string; min_margin_pct: string; medical: boolean;
};
export type RequestLine = {
  id: string; master_item_id: string; client_description: string; client_pack_qty: number | null; client_case_qty: number | null;
  annual_qty: number | null; max_lead_time_days: number | null;
};
export type Source = { ref?: string; text?: string; verified?: boolean | null };
export type QuoteLine = {
  id: string; supplier_id: string; supplier_code: string; supplier_name: string; master_item_id: string | null; supplier_description: string;
  unit: string | null; pcs_per_inner_pack: number | null; inner_packs_per_case: number | null; pcs_per_case: number | null;
  price_per_inner_pack: string | null; price_per_case: string | null; currency: string | null; incoterm: string | null;
  moq_qty: number | null; moq_unit: 'piece' | 'inner_pack' | 'case' | null; lead_time_days: number | null; quote_date: string | null;
  valid_until: string | null; price_estimated: boolean; spec_match: 'exact' | 'partial' | 'different' | null; spec_note: string | null;
  confirmed_price_basis: 'inner_pack' | 'case' | null; status: 'extracted' | 'checked' | 'rejected'; sources: Record<string, Source>;
};
export type MarketPrice = {
  id: string; master_item_id: string | null; source_name: string; description: string; pack_qty: number | null; case_qty: number | null;
  price: string | null; price_basis: 'pack' | 'case'; currency: string | null; date_checked: string | null; assumed_note: string | null;
  status: 'extracted' | 'checked' | 'rejected';
};
export type ReviewEvent = {
  id: string; action: 'clear_hold' | 'choose_supplier' | 'accept' | 'adjust' | 'reject' | 'manager_signoff' | 'reopen';
  hold_code: string | null; quote_line_id: string | null; price_per_pack: string | null; reason: string | null; inputs_sha256: string;
  actor_user_id: string; actor_email: string; created_at: string;
};

const HUNDRED = int(BigInt(100));
const pct = (s: string, what: string) => div(parseNumber(s, what, { maxDecimals: 6 }), HUNDRED);
const num = (s: string, what: string) => parseNumber(s, what, { maxDecimals: 12 });
const whole = (n: number) => int(BigInt(n));
const p6 = (r: Rational | null) => (r ? ratText(r, 6) : null);
const p4 = (r: Rational | null) => (r ? ratText(r, 4) : null);
const centsText = (c: bigint) => scaledToText(c, 2);
const fromCents = (c: bigint) => rat(c, BigInt(100));
const pctText = (r: Rational) => ratText(mul(r, HUNDRED), 2);

// ---- Step B ---------------------------------------------------------------------------------------------------------
export type PerPiece = {
  perPiece: Rational | null; fromPack: Rational | null; fromCase: Rational | null; used: 'inner_pack' | 'case' | null;
  conflict: boolean; conflictResolved: boolean; missingPack: boolean; pcsPerCase: number | null;
};
export function pricePerPiece(q: Pick<QuoteLine, 'pcs_per_inner_pack' | 'inner_packs_per_case' | 'pcs_per_case' | 'price_per_inner_pack' | 'price_per_case' | 'confirmed_price_basis'>, conflictPct: Rational): PerPiece {
  const pcsCase = q.pcs_per_case ?? (q.pcs_per_inner_pack && q.inner_packs_per_case ? q.pcs_per_inner_pack * q.inner_packs_per_case : null);
  const fromPack = q.price_per_inner_pack && q.pcs_per_inner_pack ? div(num(q.price_per_inner_pack, 'price per inner pack'), whole(q.pcs_per_inner_pack)) : null;
  const fromCase = q.price_per_case && pcsCase ? div(num(q.price_per_case, 'price per case'), whole(pcsCase)) : null;
  const missingPack = !q.pcs_per_inner_pack || !pcsCase || (!!q.price_per_inner_pack && !fromPack) || (!!q.price_per_case && !fromCase);
  let conflict = false, conflictResolved = false, perPiece: Rational | null = fromPack ?? fromCase, used: PerPiece['used'] = fromPack ? 'inner_pack' : fromCase ? 'case' : null;
  if (fromPack && fromCase) {
    const lo = cmp(fromPack, fromCase) <= 0 ? fromPack : fromCase;
    const diff = div(sub(max(fromPack, fromCase), lo), lo);
    if (cmp(diff, conflictPct) > 0) {
      conflict = true;
      if (q.confirmed_price_basis) { conflictResolved = true; used = q.confirmed_price_basis; perPiece = used === 'inner_pack' ? fromPack : fromCase; }
      else { perPiece = max(fromPack, fromCase); used = cmp(fromPack, fromCase) >= 0 ? 'inner_pack' : 'case'; }
    }
  }
  return { perPiece, fromPack, fromCase, used, conflict, conflictResolved, missingPack, pcsPerCase: pcsCase };
}

// ---- Step C ---------------------------------------------------------------------------------------------------------
export function landedPerPiece(perPiece: Rational, currency: string, incoterm: string | null, item: Pick<MasterItem, 'duty_rate_pct' | 'volume_per_piece_m3'>, a: Assumptions): Rational | null {
  if (!SUPPORTED_CURRENCIES.includes(currency)) return null;
  const fx = currency === 'CAD' ? int(ONE) : mul(num(a.fx_usd_cad, 'FX'), add(int(ONE), pct(a.fx_buffer_pct, 'FX buffer')));
  const brk = pct(a.brokerage_pct, 'brokerage');
  if (incoterm === 'DDP') return mul(mul(perPiece, fx), add(int(ONE), brk));
  const duty = pct(item.duty_rate_pct, 'duty');
  const freight = mul(div(num(a.freight_per_container_cad, 'freight'), num(a.m3_per_container, 'm3 per container')), num(item.volume_per_piece_m3, 'm3 per piece'));
  return add(mul(mul(perPiece, fx), add(add(int(ONE), duty), brk)), freight);
}
export function moqPieces(q: Pick<QuoteLine, 'moq_qty' | 'moq_unit' | 'pcs_per_inner_pack'>, pcsPerCase: number | null): number | null {
  if (!q.moq_qty || !q.moq_unit) return null;
  if (q.moq_unit === 'piece') return q.moq_qty;
  if (q.moq_unit === 'inner_pack') return q.pcs_per_inner_pack ? q.moq_qty * q.pcs_per_inner_pack : null;
  return pcsPerCase ? q.moq_qty * pcsPerCase : null;
}

// ---- Step E: the client's pack price, rounded once ------------------------------------------------------------------
/** The pack price in cents: half up, or UP when half up would fall under the floor. */
export function packPriceCents(perPiece: Rational, packQty: number, floorPerPiece: Rational): { cents: bigint; rounding: 'half_up' | 'up_to_floor' } {
  const exact = mul(perPiece, whole(packQty));
  const floorPack = mul(floorPerPiece, whole(packQty));
  const half = roundHalfUp(exact, 2);
  if (cmp(fromCents(half), floorPack) < 0) return { cents: roundUp(exact, 2), rounding: 'up_to_floor' };
  return { cents: half, rounding: 'half_up' };
}
export const marginOf = (packCents: bigint, landedPerPiece: Rational, packQty: number): Rational => {
  const price = fromCents(packCents);
  return div(sub(price, mul(landedPerPiece, whole(packQty))), price);
};

// ---- One request line --------------------------------------------------------------------------------------------------
export type Flag = { code: FlagCode; level: 'hold' | 'review'; message: string; quoteLineId?: string; cleared?: { by: string; at: string; reason: string } | null };
export type RankedQuote = {
  id: string; supplier_id: string; supplier_code: string; supplier_name: string; supplier_description: string; status: QuoteLine['status'];
  spec_match: QuoteLine['spec_match']; spec_note: string | null; currency: string | null; incoterm: string | null; pcs_per_inner_pack: number | null;
  pcs_per_case: number | null; per_piece: string | null; per_piece_from_pack: string | null; per_piece_from_case: string | null; price_basis_used: PerPiece['used'];
  landed_per_piece: string | null; landed_per_client_pack: string | null; moq_pieces: number | null; lead_time_days: number | null; valid_until: string | null;
  flags: FlagCode[]; excluded: string | null; skipped: string | null; rank: number | null; tie: boolean;
};
export type LineAnalysis = {
  request_line_id: string; master_item_id: string; item_code: string; client_item: string; unit: MasterItem['unit'];
  client_pack_qty: number; case_qty: number | null; packs_per_case: number | null; annual_qty: number | null;
  quotes: RankedQuote[]; top3: string[]; best: string | null; best_reason: string; chosen_by: 'ranking' | 'reviewer' | null;
  competitor: { market_price_id: string; source: string; description: string; per_piece_cad: string; per_client_pack_cad: string; date_checked: string; stale: boolean; assumed_note: string | null } | null;
  price: null | {
    landed_per_piece: string; target_per_piece: string; cap_per_piece: string | null; floor_per_piece: string; recommended_per_piece: string;
    recommended_per_client_pack: string; recommended_per_case: string | null; rounding: 'half_up' | 'up_to_floor'; margin_pct: string;
    under_competitor_pct: string | null; cannot_win_gap_per_piece: string | null; annual_sell_value_cad: string | null;
  };
  option: null | { per_client_pack: string; margin_pct: string; under_competitor_pct: string; reason: string };
  flags: Flag[]; holds_open: FlagCode[]; manager_reasons: string[]; questions: string[];
  assumptions_version: number; inputs: unknown;
  /** The calculation on the exact fractions, for the accept and adjust checks. */
  exact: null | { landed: Rational; floor: Rational; packQty: number; packCents: bigint; competitorPerPiece: Rational | null };
};

const omit = <T extends object, K extends keyof T>(o: T, keys: K[]): Omit<T, K> => { const c = { ...o }; for (const k of keys) delete c[k]; return c; };
const daysBetween = (from: string, to: string) => Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
const label = (q: { supplier_code: string; supplier_name: string }) => q.supplier_name || q.supplier_code;

export function analyzeLine(args: {
  line: RequestLine; item: MasterItem; quotes: QuoteLine[]; market: MarketPrice[]; a: Assumptions; today: string; chosenQuoteLineId?: string | null;
}): LineAnalysis {
  const { line, item, a, today } = args;
  const conflictPct = pct(a.price_conflict_pct, 'price conflict');
  const clientPack = line.client_pack_qty ?? item.standard_sell_pack_qty;
  const caseQty = line.client_case_qty ?? (item.standard_case_qty % clientPack === 0 ? item.standard_case_qty : null);
  const packsPerCase = caseQty && caseQty % clientPack === 0 ? caseQty / clientPack : null;
  const flags: Flag[] = [];
  const addFlag = (f: Flag) => { if (!flags.some((x) => x.code === f.code && x.quoteLineId === f.quoteLineId)) flags.push(f); };

  // Every line quoted for this item (checked lines only are used; the others are listed).
  const rows: Array<RankedQuote & { landedR: Rational | null; q: QuoteLine; pp: PerPiece }> = [];
  for (const q of args.quotes.filter((x) => x.master_item_id === item.id && x.status !== 'rejected')) {
    const pp = pricePerPiece(q, conflictPct);
    const lf: FlagCode[] = [];
    if (pp.conflict) lf.push('PRICE_CONFLICT');
    if (pp.missingPack) lf.push('MISSING_PACK_QTY');
    if (q.spec_match === 'partial') lf.push('SPEC_UNCONFIRMED');
    if (q.spec_match === 'different') lf.push('SPEC_DIFFERENT');
    if (q.pcs_per_inner_pack !== clientPack && pp.pcsPerCase !== clientPack) lf.push('PACK_MISMATCH');
    if (q.price_estimated) lf.push('ESTIMATED_PRICE');
    if (!q.incoterm) lf.push('INCOTERM_UNKNOWN');
    const currencyOk = !!q.currency && SUPPORTED_CURRENCIES.includes(q.currency);
    if (!currencyOk) lf.push('CURRENCY_UNSUPPORTED');
    if (q.valid_until && q.valid_until < today) lf.push('SUPPLIER_QUOTE_EXPIRED');
    if (Object.values(q.sources ?? {}).some((s) => s && s.verified === false)) lf.push('NOT_FOUND_IN_SOURCE');
    const landedR = pp.perPiece && currencyOk ? landedPerPiece(pp.perPiece, q.currency!, q.incoterm ?? 'FOB', item, a) : null;
    const moq = moqPieces(q, pp.pcsPerCase);
    let excluded: string | null = null, skipped: string | null = null;
    if (q.status !== 'checked') excluded = 'not checked yet';
    else if (q.spec_match === 'different') excluded = 'spec different';
    else if (!q.spec_match) excluded = 'spec match not set';
    else if (!currencyOk) excluded = q.currency ? `currency ${q.currency} not supported` : 'currency not given';
    else if (!pp.perPiece) excluded = 'no price per piece (pieces per pack or case missing)';
    if (!excluded && moq !== null && line.annual_qty !== null && moq > 2 * line.annual_qty) { lf.push('MOQ_TOO_HIGH'); skipped = `MOQ ${moq.toLocaleString('en-CA')} pieces is more than 2x the annual quantity (${line.annual_qty.toLocaleString('en-CA')})`; }
    if (!excluded && q.lead_time_days !== null && line.max_lead_time_days !== null && q.lead_time_days > line.max_lead_time_days) { lf.push('LEAD_TIME_TOO_LONG'); skipped = (skipped ? `${skipped}; ` : '') + `lead time ${q.lead_time_days} days is over the client's ${line.max_lead_time_days}`; }
    rows.push({
      id: q.id, supplier_id: q.supplier_id, supplier_code: q.supplier_code, supplier_name: q.supplier_name, supplier_description: q.supplier_description, status: q.status,
      spec_match: q.spec_match, spec_note: q.spec_note, currency: q.currency, incoterm: q.incoterm, pcs_per_inner_pack: q.pcs_per_inner_pack, pcs_per_case: pp.pcsPerCase,
      per_piece: p6(pp.perPiece), per_piece_from_pack: p6(pp.fromPack), per_piece_from_case: p6(pp.fromCase), price_basis_used: pp.used,
      landed_per_piece: p6(landedR), landed_per_client_pack: landedR ? ratText(mul(landedR, whole(clientPack)), 4) : null, moq_pieces: moq,
      lead_time_days: q.lead_time_days, valid_until: q.valid_until, flags: lf, excluded, skipped, rank: null, tie: false, landedR, q, pp,
    });
  }
  // Rank: checked exact/partial with a landed cost, cheapest first (ties by supplier code, then id).
  const ranked = rows.filter((r) => !r.excluded && r.landedR).sort((x, y) => cmp(x.landedR!, y.landedR!) || x.supplier_code.localeCompare(y.supplier_code) || x.id.localeCompare(y.id));
  ranked.forEach((r, i) => { r.rank = i + 1; r.tie = ranked.some((o) => o !== r && cmp(o.landedR!, r.landedR!) === 0); });

  // The winner: the cheapest not skipped (or the reviewer's choice).
  let best = ranked.find((r) => !r.skipped) ?? null;
  let bestReason = '';
  let chosenBy: LineAnalysis['chosen_by'] = null;
  const skippedBefore = best ? ranked.filter((r) => r.rank! < best!.rank!) : [];
  if (best) { chosenBy = 'ranking'; bestReason = skippedBefore.length ? `Lowest landed cost after skipping ${skippedBefore.map((r) => `${label(r)} (${r.skipped})`).join('; ')}.` : 'Lowest landed cost.'; }
  else if (ranked.length) { best = ranked[0]; chosenBy = 'ranking'; bestReason = 'Every ranked supplier has an MOQ or lead-time problem; the cheapest is shown.'; }
  if (args.chosenQuoteLineId) {
    const pick = rows.find((r) => r.id === args.chosenQuoteLineId && r.status === 'checked' && r.landedR);
    if (pick) { best = pick; chosenBy = 'reviewer'; bestReason = 'Chosen by the reviewer.'; }
  }
  if (best?.tie) bestReason += ` Tie with ${ranked.filter((o) => o !== best && cmp(o.landedR!, best!.landedR!) === 0).map(label).join(', ')}.`;

  // Competitor: the cheapest checked, complete market price for this item.
  let comp: (LineAnalysis['competitor'] & { r: Rational }) | null = null;
  for (const m of args.market.filter((x) => x.master_item_id === item.id && x.status === 'checked')) {
    const qty = m.price_basis === 'case' ? m.case_qty : m.pack_qty;
    if (!m.price || !qty || !m.currency || !SUPPORTED_CURRENCIES.includes(m.currency) || !m.date_checked) continue;
    const fx = m.currency === 'CAD' ? int(ONE) : num(a.fx_usd_cad, 'FX');
    const r = mul(div(num(m.price, 'competitor price'), whole(qty)), fx);
    if (!comp || cmp(r, comp.r) < 0) comp = { market_price_id: m.id, source: m.source_name, description: m.description, per_piece_cad: ratText(r, 6), per_client_pack_cad: ratText(mul(r, whole(clientPack)), 4), date_checked: m.date_checked, stale: daysBetween(m.date_checked, today) > a.stale_after_days, assumed_note: m.assumed_note, r };
  }

  let price: LineAnalysis['price'] = null, option: LineAnalysis['option'] = null, exact: LineAnalysis['exact'] = null;
  const managerReasons: string[] = [];
  if (!best) addFlag({ code: 'NO_QUOTE', level: 'hold', message: 'No checked supplier price for this item (source domestically, or check a quote line).' });
  if (!comp) addFlag({ code: 'NO_MARKET_DATA', level: 'review', message: 'No checked competitor or market price: the target margin is used.' });
  else if (comp.stale) addFlag({ code: 'STALE_MARKET_DATA', level: 'review', message: `The competitor price is from ${comp.date_checked}, more than ${a.stale_after_days} days ago.` });
  if (line.annual_qty === null) { addFlag({ code: 'ANNUAL_QTY_MISSING', level: 'hold', message: 'No annual quantity: the manager signs off.' }); managerReasons.push('No annual quantity.'); }

  if (best && best.landedR) {
    const landed = best.landedR;
    const target = div(landed, sub(int(ONE), pct(item.target_margin_pct, 'target margin')));
    const floor = div(landed, sub(int(ONE), pct(item.min_margin_pct, 'minimum margin')));
    const cap = comp ? mul(comp.r, sub(int(ONE), pct(a.undercut_pct, 'undercut'))) : null;
    let rec = cap && cmp(cap, target) < 0 ? cap : target;
    let gap: Rational | null = null;
    if (cap && cmp(cap, floor) < 0) { gap = sub(floor, cap); rec = floor; addFlag({ code: 'CANNOT_WIN_ON_PRICE', level: 'hold', message: `The competitor is below our floor: the cap is ${ratText(cap, 4)} per piece, the floor ${ratText(floor, 4)} (gap ${ratText(gap, 4)}).` }); }
    if (cmp(rec, floor) < 0) rec = floor;
    const pack = packPriceCents(rec, clientPack, floor);
    const margin = marginOf(pack.cents, landed, clientPack);
    const packR = fromCents(pack.cents);
    const compPack = comp ? mul(comp.r, whole(clientPack)) : null;
    const under = compPack && !isZero(compPack) ? div(sub(compPack, packR), compPack) : null;
    const annual = line.annual_qty !== null ? mul(div(packR, whole(clientPack)), whole(line.annual_qty)) : null;
    if (annual && cmp(annual, num(a.approval_threshold_cad, 'threshold')) > 0) managerReasons.push(`Annual sell value CAD ${ratText(annual, 2)} is over CAD ${a.approval_threshold_cad}.`);
    if (cmp(margin, pct(item.min_margin_pct, 'minimum margin')) < 0) managerReasons.push(`Margin ${pctText(margin)}% is under the minimum ${item.min_margin_pct}%.`);
    price = {
      landed_per_piece: ratText(landed, 6), target_per_piece: ratText(target, 6), cap_per_piece: cap ? ratText(cap, 6) : null, floor_per_piece: ratText(floor, 6),
      recommended_per_piece: ratText(rec, 6), recommended_per_client_pack: centsText(pack.cents), recommended_per_case: packsPerCase ? centsText(pack.cents * BigInt(packsPerCase)) : null,
      rounding: pack.rounding, margin_pct: pctText(margin), under_competitor_pct: under ? pctText(under) : null, cannot_win_gap_per_piece: gap ? ratText(gap, 6) : null,
      annual_sell_value_cad: annual ? ratText(annual, 2) : null,
    };
    exact = { landed, floor, packQty: clientPack, packCents: pack.cents, competitorPerPiece: comp?.r ?? null };
    if (comp && under && cmp(under, pct(a.deep_undercut_trigger_pct, 'deep undercut trigger')) > 0) {
      const opt = packPriceCents(mul(comp.r, sub(int(ONE), pct(a.deep_undercut_price_pct, 'deep undercut price'))), clientPack, floor);
      const optUnder = div(sub(compPack!, fromCents(opt.cents)), compPack!);
      option = { per_client_pack: centsText(opt.cents), margin_pct: pctText(marginOf(opt.cents, landed, clientPack)), under_competitor_pct: pctText(optUnder),
        reason: `We are ${pctText(under)}% under ${comp.source}: price at the competitor less ${a.deep_undercut_price_pct}%.` };
    }
    // The chosen line's own flags; the holds among them.
    for (const c of best.flags) {
      const hold = c === 'PRICE_CONFLICT' ? !best.pp.conflictResolved : c === 'SPEC_DIFFERENT' || c === 'SUPPLIER_QUOTE_EXPIRED' || (c === 'SPEC_UNCONFIRMED' && item.medical);
      if (c === 'PRICE_CONFLICT' && best.pp.conflictResolved) continue;
      addFlag({ code: c, level: hold ? 'hold' : 'review', quoteLineId: best.id, message: flagMessage(c, best, clientPack, item) });
    }
  }
  // Questions for suppliers (the chosen one and the rest of the top 3), from their flags.
  const top3 = ranked.slice(0, 3);
  const asked = best && !top3.includes(best) ? [best, ...top3] : top3;
  const questions: string[] = [];
  for (const r of asked) {
    const qs: string[] = [];
    if (r.flags.includes('SPEC_UNCONFIRMED')) qs.push(`confirm the spec${r.spec_note ? ` (${r.spec_note})` : ''}`);
    if (r.flags.includes('PRICE_CONFLICT') && !r.pp.conflictResolved) qs.push(`the pack price gives ${p4(r.pp.fromPack)} and the case price ${p4(r.pp.fromCase)} per piece: which is right?`);
    if (r.flags.includes('PACK_MISMATCH')) qs.push(`can you pack ${clientPack} per pack (you quote ${r.pcs_per_inner_pack ?? '?'} per pack, ${r.pcs_per_case ?? '?'} per case)?`);
    if (r.flags.includes('MISSING_PACK_QTY')) qs.push('pieces per inner pack and per case?');
    if (r.flags.includes('INCOTERM_UNKNOWN')) qs.push('is the price FOB or delivered (DDP)?');
    if (r.flags.includes('ESTIMATED_PRICE')) qs.push('please confirm the estimated price');
    if (r.flags.includes('SUPPLIER_QUOTE_EXPIRED')) qs.push(`is the price still valid (it expired ${r.valid_until})?`);
    if (r.q.moq_qty === null || r.lead_time_days === null) qs.push(`${[r.q.moq_qty === null ? 'MOQ' : null, r.lead_time_days === null ? 'lead time' : null].filter(Boolean).join(' and ')}?`);
    if (qs.length) questions.push(`${label(r)}: ${qs.join('; ')}`);
  }
  const holdsOpen = flags.filter((f) => f.level === 'hold' && f.code !== 'ANNUAL_QTY_MISSING').map((f) => f.code);
  const inputs = {
    assumptions: a.id, item: { ...item }, line: { ...line },
    quotes: rows.filter((r) => r.status === 'checked').map((r) => ({ ...r.q, sources: undefined })).sort((x, y) => x.id.localeCompare(y.id)),
    market: args.market.filter((m) => m.master_item_id === item.id && m.status === 'checked').sort((x, y) => x.id.localeCompare(y.id)),
    chosen: args.chosenQuoteLineId ?? null,
  };
  return {
    request_line_id: line.id, master_item_id: item.id, item_code: item.code, client_item: line.client_description, unit: item.unit,
    client_pack_qty: clientPack, case_qty: packsPerCase ? caseQty : null, packs_per_case: packsPerCase, annual_qty: line.annual_qty,
    quotes: rows.map((r) => omit(r, ['landedR', 'q', 'pp'])), top3: top3.map((r) => r.id), best: best?.id ?? null, best_reason: bestReason, chosen_by: chosenBy,
    competitor: comp ? omit(comp, ['r']) : null, price, option, flags, holds_open: holdsOpen, manager_reasons: managerReasons, questions,
    assumptions_version: a.version, inputs, exact,
  };
}

function flagMessage(c: FlagCode, r: RankedQuote & { pp: PerPiece }, clientPack: number, item: MasterItem): string {
  switch (c) {
    case 'PRICE_CONFLICT': return `Pack and case prices disagree (${p4(r.pp.fromPack)} vs ${p4(r.pp.fromCase)} per piece): the higher is used until confirmed.`;
    case 'SPEC_UNCONFIRMED': return `Spec to confirm${r.spec_note ? `: ${r.spec_note}` : ''}${item.medical ? ' (medical item: must be confirmed before quoting)' : ''}.`;
    case 'SPEC_DIFFERENT': return `The chosen supplier's spec is different${r.spec_note ? `: ${r.spec_note}` : ''}.`;
    case 'PACK_MISMATCH': return `Supplier packs ${r.pcs_per_inner_pack ?? '?'} (case ${r.pcs_per_case ?? '?'}); the client buys ${clientPack}.`;
    case 'MISSING_PACK_QTY': return 'Pieces per inner pack or per case not given.';
    case 'MOQ_TOO_HIGH': return r.skipped ?? 'MOQ is more than 2x the annual quantity.';
    case 'LEAD_TIME_TOO_LONG': return r.skipped ?? 'Lead time is over the client\'s limit.';
    case 'ESTIMATED_PRICE': return 'The supplier marked the price as estimated.';
    case 'INCOTERM_UNKNOWN': return 'No Incoterm given: treated as FOB.';
    case 'SUPPLIER_QUOTE_EXPIRED': return `The supplier's quote expired on ${r.valid_until}.`;
    case 'CURRENCY_UNSUPPORTED': return 'Currency missing or not USD/CAD.';
    case 'NOT_FOUND_IN_SOURCE': return 'A value was not found where the extraction said it was: check it against the file.';
    default: return c;
  }
}

// ---- The review state of a line, from its events --------------------------------------------------------------------
export type ReviewState = {
  status: 'open' | 'decided' | 'rejected';
  cleared: Record<string, { by: string; at: string; reason: string }>;
  chosen_quote_line_id: string | null;
  decision: ReviewEvent | null; signoff: ReviewEvent | null;
  decision_stale: boolean;
};
/** Events after the last "reopen" count. A clearance or decision counts only while the inputs are unchanged (same SHA-256). */
export function reviewState(events: ReviewEvent[], inputsSha: string): ReviewState {
  const sorted = [...events].sort((x, y) => x.created_at.localeCompare(y.created_at));
  const lastReopen = sorted.map((e) => e.action).lastIndexOf('reopen');
  const live = sorted.slice(lastReopen + 1);
  const cleared: ReviewState['cleared'] = {};
  let chosen: string | null = null;
  for (const e of sorted) if (e.action === 'choose_supplier') chosen = e.quote_line_id;
  for (const e of live) if (e.action === 'clear_hold' && e.hold_code && e.inputs_sha256 === inputsSha) cleared[e.hold_code] = { by: e.actor_email, at: e.created_at, reason: e.reason ?? '' };
  const decisions = live.filter((e) => e.action === 'accept' || e.action === 'adjust' || e.action === 'reject');
  const decision = decisions.at(-1) ?? null;
  const stale = !!decision && decision.inputs_sha256 !== inputsSha;
  const signoff = decision && !stale ? live.filter((e) => e.action === 'manager_signoff' && e.created_at >= decision.created_at && e.actor_user_id !== decision.actor_user_id && e.inputs_sha256 === inputsSha).at(-1) ?? null : null;
  let status: ReviewState['status'] = 'open';
  if (decision && !stale) status = decision.action === 'reject' ? 'rejected' : 'decided';
  return { status, cleared, chosen_quote_line_id: chosen, decision: stale ? null : decision, signoff, decision_stale: stale };
}

/** The margin and manager reasons of a price the reviewer sets (adjust), on the exact numbers. */
export function priceCheck(exact: NonNullable<LineAnalysis['exact']>, packPrice: string, item: Pick<MasterItem, 'min_margin_pct'>, annualQty: number | null, a: Assumptions) {
  const cents = BigInt(packPrice.replace('.', ''));
  const margin = marginOf(cents, exact.landed, exact.packQty);
  const reasons: string[] = [];
  if (annualQty === null) reasons.push('No annual quantity.');
  else { const annual = mul(div(fromCents(cents), whole(exact.packQty)), whole(annualQty)); if (cmp(annual, num(a.approval_threshold_cad, 'threshold')) > 0) reasons.push(`Annual sell value CAD ${ratText(annual, 2)} is over CAD ${a.approval_threshold_cad}.`); }
  if (cmp(margin, pct(item.min_margin_pct, 'minimum margin')) < 0) reasons.push(`Margin ${pctText(margin)}% is under the minimum ${item.min_margin_pct}%.`);
  return { cents, margin_pct: pctText(margin), manager_reasons: reasons };
}
export const isPackPrice = (v: unknown): v is string => typeof v === 'string' && /^\d{1,7}\.\d{2}$/.test(v) && !/^0+\.00$/.test(v);

/** Where a line stands: open, awaiting the manager (a second admin), approved or rejected. */
export function lineStatus(an: LineAnalysis, st: ReviewState, item: Pick<MasterItem, 'min_margin_pct'>, a: Assumptions): { status: 'open' | 'awaiting_manager' | 'approved' | 'rejected'; manager_reasons: string[]; price_per_pack: string | null } {
  if (st.status === 'rejected') return { status: 'rejected', manager_reasons: [], price_per_pack: null };
  if (st.status !== 'decided' || !st.decision?.price_per_pack || !an.exact) return { status: 'open', manager_reasons: an.manager_reasons, price_per_pack: null };
  const chk = priceCheck(an.exact, st.decision.price_per_pack, item, an.annual_qty, a);
  return { status: chk.manager_reasons.length && !st.signoff ? 'awaiting_manager' : 'approved', manager_reasons: chk.manager_reasons, price_per_pack: st.decision.price_per_pack };
}
