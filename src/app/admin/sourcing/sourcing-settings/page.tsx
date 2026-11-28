'use client';
import { useEffect, useState } from 'react';
import { api, btn, card, input, label, ErrorText } from '../ui';

// Award settings (2026-11-27): above this amount (landed order cost, CAD) an award waits for a SECOND admin's approval.
// Empty = off (Phase 1 default).
export default function AwardSettingsPage() {
  const [value, setValue] = useState('');
  const [info, setInfo] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<{ settings: { award_second_approval_above_cad: number | null; updated_by_email: string | null } | null }>('/api/admin/sourcing-settings').then((r) => { if (r.ok) { setValue(r.data.settings?.award_second_approval_above_cad == null ? '' : String(r.data.settings.award_second_approval_above_cad)); setInfo(r.data.settings?.updated_by_email ? `Last changed by ${r.data.settings.updated_by_email}` : null); } else setError(r.error); }); }, []);
  return (
    <div className={card}>
      <h2 className="font-bold text-slate-900">Second approval for awards</h2>
      <p className="text-sm text-slate-500">When set, an award whose landed order cost is above this amount (CAD) needs a second admin to approve it before the supplier is told. Leave empty to switch it off.</p>
      <form className="flex gap-3 items-end" onSubmit={async (e) => { e.preventDefault(); const r = await api('/api/admin/sourcing-settings', 'PATCH', { award_second_approval_above_cad: value.trim() === '' ? null : value.trim() }); if (!r.ok) setError(r.error); else { setError(null); setInfo('Saved.'); } }}>
        <label className="space-y-1"><span className={label}>Amount (CAD)</span><input className={input} inputMode="decimal" value={value} onChange={(e) => setValue(e.target.value)} placeholder="off" /></label>
        <button className={btn}>Save</button>
      </form>
      {info && <p className="text-xs text-slate-400">{info}</p>}
      <ErrorText error={error} />
    </div>
  );
}
