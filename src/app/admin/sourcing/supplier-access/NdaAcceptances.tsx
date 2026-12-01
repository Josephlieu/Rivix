'use client';
import { useEffect, useState } from 'react';
import { AlertTriangle, FileDown } from 'lucide-react';
import { api, card } from '../ui';

// Supplier NDA acceptances (2026-11-30, approved; admin only). Every acceptance, newest first, with what the supplier typed,
// the login, the IP address, the version and the text's fingerprint. "Company name differs": the typed company name does
// not match the supplier record (ignoring case, spaces, punctuation and Co./Ltd. words); flagged only, never blocked.
// The signed-copy PDF of each, and "Export CSV" (recorded in the audit log).
type Row = { id: string; accepted_at: string; supplier_code: string | null; supplier_company_name: string; company_name_typed: string; company_name_matches: boolean; representative_name: string; login_email: string; ip_address: string; version_label: string; language_shown: string; page_language: string; nda_sha256: string };
const utc = (v: string) => `${new Date(v).toISOString().replace('T', ' ').slice(0, 19)} UTC`;
export default function NdaAcceptances() {
  const [rows, setRows] = useState<Row[] | null>(null);
  const [flagged, setFlagged] = useState(0);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => { api<{ acceptances: Row[]; flagged: number }>('/api/admin/nda-acceptances').then((r) => { if (r.ok) { setRows(r.data.acceptances); setFlagged(r.data.flagged); } else setError(r.error); }); }, []);
  return (
    <div className={card} data-testid="nda-acceptances">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-bold text-slate-900">NDA acceptances</h2>
          <p className="text-xs text-slate-500">Kept as evidence of the agreement; never changed or deleted.{flagged > 0 && <span className="text-amber-700 font-semibold" data-testid="nda-flag-count"> {flagged} with a company name that differs from the supplier record: check them.</span>}</p>
        </div>
        <a className="px-4 py-2 rounded-xl text-sm font-bold border border-slate-200 text-slate-700 inline-flex items-center gap-2" href="/api/admin/nda-acceptances?format=csv" data-testid="nda-export-csv"><FileDown size={15} />Export CSV</a>
      </div>
      {error && <p className="text-xs font-semibold text-red-600">{error}</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="text-left text-[10px] font-black text-slate-400 uppercase tracking-widest"><tr><th className="p-2">Accepted (UTC)</th><th className="p-2">Supplier</th><th className="p-2">Company name typed</th><th className="p-2">Representative</th><th className="p-2">Login</th><th className="p-2">IP</th><th className="p-2">Version</th><th className="p-2"></th></tr></thead>
          <tbody>
            {rows === null && !error && <tr><td colSpan={8} className="p-3 text-slate-400">Loading…</td></tr>}
            {rows?.length === 0 && <tr><td colSpan={8} className="p-3 text-slate-400">No acceptances yet.</td></tr>}
            {rows?.map((r) => (
              <tr key={r.id} className={`border-t border-slate-100 align-top ${r.company_name_matches ? '' : 'bg-amber-50/60'}`} data-testid="nda-acceptance-row">
                <td className="p-2 whitespace-nowrap">{utc(r.accepted_at)}</td>
                <td className="p-2"><span translate="no">{r.supplier_code} · {r.supplier_company_name}</span></td>
                <td className="p-2"><span translate="no">{r.company_name_typed}</span>
                  {!r.company_name_matches && <span className="mt-1 flex items-center gap-1 text-xs font-bold text-amber-800" data-testid="nda-name-differs"><AlertTriangle size={13} />Company name differs</span>}</td>
                <td className="p-2" translate="no">{r.representative_name}</td>
                <td className="p-2 break-all">{r.login_email}</td>
                <td className="p-2 font-mono text-xs">{r.ip_address}</td>
                <td className="p-2 whitespace-nowrap">{r.version_label} <span className="text-xs text-slate-400">({r.language_shown}; page {r.page_language})</span><div className="font-mono text-[10px] text-slate-400" title={r.nda_sha256}>{r.nda_sha256.slice(0, 12)}…</div></td>
                <td className="p-2"><a className="text-xs font-bold text-rivix hover:underline inline-flex items-center gap-1" href={`/api/admin/nda-acceptances/${r.id}/pdf`}><FileDown size={13} />PDF</a></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
