// Bid comparison (2026-11-27, approved). Pure; the tests load it directly. Admin only: nothing here ever reaches a supplier.
//   - Landed cost is calculated by RIVIX with the pricing engine from the bid's price and Incoterm plus RIVIX's own
//     assumptions for the RFQ (exchange rates and their source, freight, insurance, brokerage, duty, importer of record).
//     A cost the bid's Incoterm leaves to the supplier is never added (it is inside the supplier's price).
//   - Disqualified, whatever the price: a required standard without proof (a verified, unexpired third-party certificate
//     or accredited lab report on that bid for that exact standard), or the bid's validity has passed.
//   - Flags (shown, not disqualifying): the bid cannot meet the RFQ's required-by date; MOQ above the RFQ quantity;
//     a carton price converted; no landed cost (unit not comparable, a missing exchange rate, ...).
//   - The fixed ranking: lowest landed cost per unit (CAD), then the shorter total lead time, then the earlier submission.
import { quote, moneyText, type QuoteInput } from '../pricing/index';
import { payer, type CostKey, type Incoterm } from '../pricing/incoterms';
import { pricePerRfqUnit, unitsOf } from './bid';

export type Assumptions = {
  fx?: Array<{ from: string; to: string; rate: string; date: string; source: string }>;
  fxBuffer?: string;
  freightMode?: 'ocean' | 'air_cargo' | 'express_courier';
  importerOfRecord?: 'rivix' | 'supplier';
  /** Order-level costs in their currency: freight, insurance, brokerage, clearance, destinationHandling, domesticDelivery, ... */
  costs?: Partial<Record<CostKey, { amount: string; currency: string }>>;
  /** Freight per supplier (overrides costs.freight for that supplier's bid). */
  freightBySupplier?: Record<string, { amount: string; currency: string }>;
  /** Ad valorem duty on the customs value (the converted supplier cost), if RIVIX imports. */
  duty?: { hsCode: string; tariffTreatment?: string; rate: string };
  /** Days from the order to delivery after production (shipping and clearance), for the required-by check. */
  transitDays?: number;
};
export type BidInput = {
  bid_id: string; supplier_id: string; revision: number; submitted_at: string;
  unit_price: string; currency: string; price_unit: string; units_per_carton: number | null; moq: number | null; moq_unit: string | null;
  incoterm: string; production_lead_days: number; valid_until: string; origin_country: string | null;
};
export type Proof = { bid_id: string; standard_id: string; document_type: string; status: string; expires_on: string | null };
export type Evaluation = {
  bid_id: string; supplier_id: string; revision: number;
  landed_order_cents: string | null; landed_unit_cad: string | null; total_lead_days: number;
  disqualified: boolean; disqualify_reasons: string[]; flags: string[]; rank: number | null;
  breakdown: Array<{ key: string; label: string; value: string }>; assumptions: Assumptions;
};

const DAY = 86_400_000;
const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * DAY).toISOString().slice(0, 10);

export function evaluateBids(
  rfq: { quantity: number; unit: string; required_by: string | null; closes_at: string },
  requiredStandardIds: string[],
  bids: BidInput[],
  proofs: Proof[],
  a: Assumptions,
  today: string,
): Evaluation[] {
  const transit = Number.isInteger(a.transitDays) && (a.transitDays as number) >= 0 ? (a.transitDays as number) : 0;
  const start = rfq.closes_at.slice(0, 10) > today ? rfq.closes_at.slice(0, 10) : today; // production cannot start before the award
  const rows: Evaluation[] = bids.map((b) => {
    const reasons: string[] = [], flags: string[] = [];
    // Required certifications: proof on this bid, verified, a counting document type, not expired.
    for (const sid of requiredStandardIds) {
      const ok = proofs.some((p) => p.bid_id === b.bid_id && p.standard_id === sid && p.status === 'verified'
        && (p.document_type === 'third_party_certificate' || p.document_type === 'accredited_lab_report') && p.expires_on !== null && p.expires_on >= today);
      if (!ok) reasons.push(`missing_certification:${sid}`);
    }
    if (b.valid_until < today) reasons.push('validity_expired');
    const totalLead = b.production_lead_days + transit;
    if (rfq.required_by && addDays(start, totalLead) > rfq.required_by) flags.push('misses_required_by');
    const moqUnits = unitsOf(b.moq, b.moq_unit, b.units_per_carton);
    if (moqUnits !== null && moqUnits > rfq.quantity) flags.push('moq_above_quantity');
    // Landed cost.
    let landedOrder: string | null = null, landedUnit: string | null = null;
    const breakdown: Evaluation['breakdown'] = [];
    const per = pricePerRfqUnit(b, rfq.unit);
    if (!per.ok) flags.push(`not_comparable:${per.reason}`);
    else {
      if (per.converted) flags.push('carton_price_converted');
      const term = b.incoterm as Incoterm;
      const opts = { cifDestinationHandlingPaidBy: 'buyer' as const };
      const costs: QuoteInput['costs'] = {};
      for (const [k, v] of Object.entries(a.costs ?? {}) as Array<[CostKey, { amount: string; currency: string }]>) {
        if (!v || k === 'otherDirect') continue;
        const amount = k === 'freight' && a.freightBySupplier?.[b.supplier_id] ? a.freightBySupplier[b.supplier_id] : v;
        if (payer(term, k, opts) === 'buyer') (costs as Record<string, unknown>)[k] = amount;
      }
      const importer = term === 'DDP' ? 'supplier' : (a.importerOfRecord ?? 'rivix');
      const rate = (a.fx ?? []).find((f) => f.from === b.currency && f.to === 'CAD')?.rate;
      let duties: QuoteInput['lines'][number]['duties'];
      if (a.duty && payer(term, 'duties', opts) === 'buyer' && importer === 'rivix') {
        const supplierCad = b.currency === 'CAD' ? Number(per.price) * rfq.quantity : rate ? Number(per.price) * rfq.quantity * Number(rate) : null;
        if (supplierCad === null) flags.push(`missing_exchange_rate:${b.currency}`);
        else duties = { hsCode: a.duty.hsCode, countryOfOrigin: b.origin_country ?? 'XX', tariffTreatment: a.duty.tariffTreatment ?? 'MFN', dutyBase: { amount: supplierCad.toFixed(2), currency: 'CAD' }, customs_duty: { rate: a.duty.rate } };
      }
      const r = quote({
        incoterm: term, importerOfRecord: importer, freightMode: a.freightMode ?? 'ocean', commissionRate: '0', fx: a.fx, fxBuffer: a.fxBuffer,
        allocation: Object.fromEntries(Object.keys(costs ?? {}).map((k) => [k, 'line_value'])) as QuoteInput['allocation'],
        costs, lines: [{ id: b.bid_id, quantity: rfq.quantity, supplierUnitCost: { amount: per.price, currency: b.currency }, duties, targetMargin: '0' }],
      });
      if (r.ok) {
        landedOrder = r.value.landedCost.cents.toString();
        landedUnit = r.value.lines[0].unitLandedCost;
        for (const l of r.breakdown) breakdown.push({ key: l.key, label: l.label, value: l.money ? moneyText(l.money) : String(l.value ?? '') });
        for (const w of r.warnings) flags.push(`pricing_warning:${w}`);
      } else flags.push(`no_landed_cost:${r.error.code}:${r.error.message}`);
    }
    return { bid_id: b.bid_id, supplier_id: b.supplier_id, revision: b.revision, landed_order_cents: landedOrder, landed_unit_cad: landedUnit, total_lead_days: totalLead,
      disqualified: reasons.length > 0, disqualify_reasons: reasons, flags, rank: null, breakdown, assumptions: a };
  });
  // The fixed ranking, among bids that are not disqualified and have a landed cost.
  const order = new Map(bids.map((b) => [b.bid_id, b.submitted_at]));
  rows.filter((r) => !r.disqualified && r.landed_unit_cad !== null)
    .sort((x, y) => Number(x.landed_unit_cad) - Number(y.landed_unit_cad) || x.total_lead_days - y.total_lead_days || String(order.get(x.bid_id)).localeCompare(String(order.get(y.bid_id))))
    .forEach((r, i) => { r.rank = i + 1; });
  return rows;
}
