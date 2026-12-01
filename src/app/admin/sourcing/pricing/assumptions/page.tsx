'use client';
import { useEffect, useState } from 'react';
import { api, btn, card, input, label } from '../../ui';
import { PricingTabs } from '../tabs';

// Pricing assumptions (SOP 4.5; 2026-12-01, admin only). Saving makes a NEW version (the old ones are kept and never
// changed); open calculations use the newest, and each review records the version it used.
type A = Record<string, string | number | null> & { id: string; version: number; created_by_email: string | null; created_at: string; note: string | null };
const FIELDS: Array<[string, string]> = [['fx_usd_cad', 'USD to CAD'], ['fx_buffer_pct', 'FX buffer %'], ['freight_per_container_cad', 'Freight per 40\' container (CAD)'], ['m3_per_container', 'Usable m3 per container'], ['brokerage_pct', 'Brokerage, insurance, port %'], ['undercut_pct', 'Undercut %'], ['price_conflict_pct', 'Pack vs case conflict %'], ['stale_after_days', 'Competitor price stale after (days)'], ['approval_threshold_cad', 'Manager sign-off over (CAD a year)'], ['deep_undercut_trigger_pct', 'Reviewer option when under the competitor by more than %'], ['deep_undercut_price_pct', 'Reviewer option: competitor less %']];
export default function Assumptions() {
  const [versions, setVersions] = useState<A[] | null>(null);
  const [f, setF] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const load = () => api<{ versions: A[] }>('/api/admin/pricing/assumptions').then((r) => {
    if (!r.ok) { setError(r.error); return; }
    setVersions(r.data.versions);
    const cur = r.data.versions[0]; if (cur) setF({ ...Object.fromEntries(FIELDS.map(([k]) => [k, String(cur[k] ?? '')])), note: '' });
  });
  useEffect(() => { load(); }, []);
  const save = async () => { const r = await api('/api/admin/pricing/assumptions', 'POST', f); if (!r.ok) setError(r.error); else { setError(null); load(); } };
  return (
    <div className="space-y-4">
      <PricingTabs />
      <div className={card}>
        <h2 className="font-bold text-slate-900">Assumptions {versions?.[0] && <span className="text-sm text-slate-400">version {versions[0].version}</span>}</h2>
        <p className="text-xs text-slate-500">Saving creates a new version; earlier hold clearances and decisions stop counting until reviewed again.</p>
        <div className="grid sm:grid-cols-3 gap-3">
          {FIELDS.map(([k, l]) => <label key={k} className="space-y-1"><span className={label}>{l}</span><input className={input} value={f[k] ?? ''} onChange={(e) => setF({ ...f, [k]: e.target.value })} /></label>)}
          <label className="space-y-1 sm:col-span-3"><span className={label}>Why the change</span><input className={input} value={f.note ?? ''} onChange={(e) => setF({ ...f, note: e.target.value })} /></label>
        </div>
        {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
        <button className={btn} onClick={save}>Save as a new version</button>
      </div>
      <div className={card}>
        <h2 className="font-bold text-slate-900">History</h2>
        <ul className="text-xs text-slate-600 space-y-1">{(versions ?? []).map((v) => <li key={v.id}>v{v.version} · {v.created_at.slice(0, 10)} · {v.created_by_email ?? 'system'} · FX {String(v.fx_usd_cad)} · freight {String(v.freight_per_container_cad)} / {String(v.m3_per_container)} m3 · brokerage {String(v.brokerage_pct)}% · {v.note}</li>)}</ul>
      </div>
    </div>
  );
}
