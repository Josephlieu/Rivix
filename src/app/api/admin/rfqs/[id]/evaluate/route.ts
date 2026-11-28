import { NextResponse } from 'next/server';
import { adminCtx, bad } from '@/lib/catalog-route';
import { isId } from '@/lib/supplier-hub/admin';
import { runEvaluation } from '@/lib/supplier-hub/evaluate-server';
import { audit } from '@/lib/audit';

// Evaluate every current bid (2026-11-27, admin only): landed cost by the pricing engine, disqualifications, flags, the
// fixed ranking. Each run is kept as a snapshot (bid_evaluations).
export async function POST(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const c = await adminCtx(); if (c instanceof NextResponse) return c;
  const { id } = await params; if (!isId(id)) return bad('RFQ not found.', 404);
  const evals = await runEvaluation(c.admin, id, c.who.userId).catch((e: Error) => { throw e; });
  if (!evals) return bad('RFQ not found.', 404);
  const audited = await audit(c.admin, c.actor, { action: 'rfq.evaluate', table: 'rfqs', id, route: 'POST /api/admin/rfqs/[id]/evaluate', after: { bids: evals.length, ranked: evals.filter((e) => e.rank !== null).length, disqualified: evals.filter((e) => e.disqualified).length } });
  return NextResponse.json({ evaluations: evals.map(({ breakdown: _b, assumptions: _a, ...e }) => { void _b; void _a; return e; }), ...audited });
}
