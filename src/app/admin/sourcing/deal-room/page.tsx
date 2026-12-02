'use client';
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { api, btn, btnGhost, card, input, label } from '../ui';

// Deal Room administration (2026-12-01, approved; admin only). The live switch; price lists per family (the "from" and
// MINIMUM price per unit, CAD); the rules (tiers, terms, cap, options, promises, range) with the floor warnings: the
// families these rules could push to their minimum, where a clamped price would show the floor; industries and the
// family order in each. Each new price list or rules version alerts every other admin; with "second admin approves"
// on, it waits for another admin.
type Settings = { live: boolean; second_approval: boolean; updated_by_email: string | null };
type Fam = { id: string; code: string; name: string; visible_to_customers: boolean; active: boolean };
type PL = { id: string; family_id: string; currency: string; version: number; from_price: string; min_price: string; status: string; created_by_email: string; created_at: string; approved_by_email: string | null; note: string | null };
type Warn = { family: string; family_id: string; currency: string; kind: 'reaches_minimum' | 'range_shows_minimum'; lowest_unit: string; min_price: string; room_pct: string };
type RV = { id: string; version: number; status: string; note: string; created_by_email: string; created_at: string; approved_by_email: string | null; rules: Record<string, unknown> };
const defaultRules = { basis: 'people', tiers: [{ min: 50, pct: '3' }, { min: 250, pct: '6' }, { min: 1000, pct: '10' }], terms: { one_time: '0', annual: '2', multi_year: '4' }, combine: 'add', max_combined_pct: '12',
  options: { embroidery_per_logo_unit: '3.50', max_logos: 2, name_tag_unit: '1.50', fit_kit_flat: '150.00' }, promises: { free_embroidery_min_units: null as number | null, free_shipping: null as null | { provinces: string[]; min_total: string } }, range: { low_pct: '5', high_pct: '10' } };

export default function DealRoomAdmin() {
  const [s, setS] = useState<Settings | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const load = useCallback(() => api<{ settings: Settings }>('/api/admin/deal-room/settings').then((r) => (r.ok ? setS(r.data.settings) : setErr(r.error))), []);
  useEffect(() => { load(); }, [load]);
  const flip = async (k: 'live' | 'second_approval') => { if (!s) return; const r = await api('/api/admin/deal-room/settings', 'PATCH', { [k]: !s[k] }); if (r.ok) load(); else setErr(r.error); };
  return (
    <div className="space-y-4" data-testid="deal-room-admin">
      <div className={card}>
        <h2 className="font-bold text-slate-900">Deal Room</h2>
        <p className="text-xs text-slate-500">Customers build a program and see an indicative estimate (calculated in code from the prices and rules below). The minimum prices never leave the server.</p>
        {err && <p className="text-xs font-semibold text-red-600">{err}</p>}
        {s && <div className="flex flex-wrap gap-4 text-sm">
          <label className="flex items-center gap-2"><input type="checkbox" checked={s.live} onChange={() => flip('live')} data-testid="dr-admin-live" /><b>Deal Room live</b> (customers see it)</label>
          <label className="flex items-center gap-2"><input type="checkbox" checked={s.second_approval} onChange={() => flip('second_approval')} />New versions need a second admin&apos;s approval</label>
        </div>}
      </div>
      <Rules />
      <Prices />
      <Industries />
    </div>
  );
}

function Warnings({ list }: { list: Warn[] }) {
  if (!list.length) return <p className="text-xs text-emerald-700" data-testid="dr-admin-no-warnings">No family can reach its minimum price with these rules.</p>;
  return (
    <div className="bg-amber-50 rounded-xl p-3 text-xs text-amber-900 space-y-1" data-testid="dr-admin-warnings">
      <p className="font-bold flex items-center gap-1"><AlertTriangle size={14} />Floor warning: a clamped price shows the customer the minimum.</p>
      <ul className="list-disc pl-5">{list.map((w) => <li key={`${w.family_id}${w.currency}`}>{w.family} ({w.currency}): {w.kind === 'reaches_minimum' ? `the largest discount gives ${w.lowest_unit}, below the minimum ${w.min_price}` : `the range bottom (from ${w.lowest_unit}) would go below the minimum ${w.min_price}`}. Room before the minimum: {w.room_pct}%. Lower the cap or the range, or review the prices.</li>)}</ul>
    </div>
  );
}

function Rules() {
  const [versions, setVersions] = useState<RV[]>([]);
  const [warnings, setWarnings] = useState<Warn[]>([]);
  const [r, setR] = useState(defaultRules);
  const [note, setNote] = useState('');
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => api<{ versions: RV[]; current: { id: string } | null; warnings: Warn[] }>('/api/admin/deal-room/rules').then((x) => {
    if (!x.ok) return;
    setVersions(x.data.versions); setWarnings(x.data.warnings);
    const cur = x.data.versions.find((v) => v.id === x.data.current?.id);
    if (cur) setR(cur.rules as typeof defaultRules);
  }), []);
  useEffect(() => { load(); }, [load]);
  const save = async () => { const x = await api<{ warnings: Warn[] }>('/api/admin/deal-room/rules', 'POST', { rules: r, note }); if (!x.ok) { setMsg(x.error); return; } setMsg('Saved.'); setNote(''); load(); };
  const approve = async (id: string) => { const x = await api(`/api/admin/deal-room/rules/${id}/approve`, 'POST', {}); setMsg(x.ok ? 'Approved.' : x.error); load(); };
  const num = (v: string) => v;
  return (
    <div className={card} data-testid="dr-admin-rules">
      <h2 className="font-bold text-slate-900">Rules</h2>
      <Warnings list={warnings} />
      <div className="grid sm:grid-cols-4 gap-3 text-sm">
        <label className="space-y-1"><span className={label}>Tiers count</span><select className={input} value={r.basis} onChange={(e) => setR({ ...r, basis: e.target.value })}><option value="people">people</option><option value="units">units</option></select></label>
        <label className="space-y-1"><span className={label}>Tier + term</span><select className={input} value={r.combine} onChange={(e) => setR({ ...r, combine: e.target.value })}><option value="add">added</option><option value="compound">compounded</option></select></label>
        <label className="space-y-1"><span className={label}>Combined cap %</span><input className={input} value={r.max_combined_pct} onChange={(e) => setR({ ...r, max_combined_pct: num(e.target.value) })} /></label>
        <label className="space-y-1"><span className={label}>Range low % / high %</span><span className="flex gap-1"><input className={input} value={r.range.low_pct} onChange={(e) => setR({ ...r, range: { ...r.range, low_pct: e.target.value } })} /><input className={input} value={r.range.high_pct} onChange={(e) => setR({ ...r, range: { ...r.range, high_pct: e.target.value } })} /></span></label>
        <div className="sm:col-span-4 space-y-1"><span className={label}>Volume tiers (threshold, %)</span>
          <div className="flex flex-wrap gap-2">{r.tiers.map((t, i) => <span key={i} className="flex gap-1"><input className={`${input} w-24`} value={t.min} onChange={(e) => setR({ ...r, tiers: r.tiers.map((x, j) => (j === i ? { ...x, min: Number(e.target.value) } : x)) })} /><input className={`${input} w-20`} value={t.pct} onChange={(e) => setR({ ...r, tiers: r.tiers.map((x, j) => (j === i ? { ...x, pct: e.target.value } : x)) })} /><button className={btnGhost} onClick={() => setR({ ...r, tiers: r.tiers.filter((_, j) => j !== i) })}>×</button></span>)}
            <button className={btnGhost} onClick={() => setR({ ...r, tiers: [...r.tiers, { min: (r.tiers.at(-1)?.min ?? 0) + 100, pct: r.tiers.at(-1)?.pct ?? '0' }] })}>Add tier</button></div></div>
        {(['one_time', 'annual', 'multi_year'] as const).map((k) => <label key={k} className="space-y-1"><span className={label}>Term {k.replace('_', '-')} %</span><input className={input} value={r.terms[k]} onChange={(e) => setR({ ...r, terms: { ...r.terms, [k]: e.target.value } })} /></label>)}
        <label className="space-y-1"><span className={label}>Embroidery / logo / unit</span><input className={input} value={r.options.embroidery_per_logo_unit} onChange={(e) => setR({ ...r, options: { ...r.options, embroidery_per_logo_unit: e.target.value } })} /></label>
        <label className="space-y-1"><span className={label}>Most logos</span><input className={input} value={r.options.max_logos} onChange={(e) => setR({ ...r, options: { ...r.options, max_logos: Number(e.target.value) } })} /></label>
        <label className="space-y-1"><span className={label}>Name tag / unit</span><input className={input} value={r.options.name_tag_unit} onChange={(e) => setR({ ...r, options: { ...r.options, name_tag_unit: e.target.value } })} /></label>
        <label className="space-y-1"><span className={label}>Fit kit</span><input className={input} value={r.options.fit_kit_flat} onChange={(e) => setR({ ...r, options: { ...r.options, fit_kit_flat: e.target.value } })} /></label>
        <label className="space-y-1"><span className={label}>Free embroidery from units (empty = none)</span><input className={input} value={r.promises.free_embroidery_min_units ?? ''} onChange={(e) => setR({ ...r, promises: { ...r.promises, free_embroidery_min_units: e.target.value ? Number(e.target.value) : null } })} /></label>
        <label className="space-y-1 sm:col-span-2"><span className={label}>Free shipping: provinces (e.g. ON BC) and from amount (empty = none)</span><span className="flex gap-1"><input className={input} value={r.promises.free_shipping?.provinces.join(' ') ?? ''} onChange={(e) => { const p = e.target.value.toUpperCase().split(/[\s,]+/).filter(Boolean); setR({ ...r, promises: { ...r.promises, free_shipping: p.length ? { provinces: p, min_total: r.promises.free_shipping?.min_total ?? '0.00' } : null } }); }} /><input className={input} value={r.promises.free_shipping?.min_total ?? ''} disabled={!r.promises.free_shipping} onChange={(e) => setR({ ...r, promises: { ...r.promises, free_shipping: r.promises.free_shipping ? { ...r.promises.free_shipping, min_total: e.target.value } : null } })} /></span></label>
        <label className="space-y-1 sm:col-span-4"><span className={label}>Why the change</span><input className={input} value={note} onChange={(e) => setNote(e.target.value)} /></label>
      </div>
      {msg && <p className="text-xs text-slate-600">{msg}</p>}
      <button className={btn} onClick={save}>Save as a new version</button>
      <ul className="text-xs text-slate-600 space-y-1">{versions.map((v) => <li key={v.id}>v{v.version} · {v.status} · {v.created_by_email} · {v.created_at.slice(0, 10)}{v.approved_by_email ? ` · approved by ${v.approved_by_email}` : ''} · {v.note} {v.status === 'pending' && <button className="underline" onClick={() => approve(v.id)}>approve</button>}</li>)}</ul>
    </div>
  );
}

function Prices() {
  const [fams, setFams] = useState<Fam[]>([]);
  const [versions, setVersions] = useState<PL[]>([]);
  const [warnings, setWarnings] = useState<Warn[]>([]);
  const [f, setF] = useState({ family_id: '', from_price: '', min_price: '', note: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => api<{ families: Fam[]; versions: PL[]; warnings: Warn[] }>('/api/admin/deal-room/price-lists').then((x) => { if (x.ok) { setFams(x.data.families); setVersions(x.data.versions); setWarnings(x.data.warnings); } }), []);
  useEffect(() => { load(); }, [load]);
  const save = async () => { const x = await api<{ warnings: Warn[] }>('/api/admin/deal-room/price-lists', 'POST', { ...f, currency: 'CAD', note: f.note || null }); setMsg(x.ok ? (x.data.warnings.length ? 'Saved, with a floor warning (see the rules).' : 'Saved.') : x.error); if (x.ok) { setF({ family_id: '', from_price: '', min_price: '', note: '' }); load(); } };
  const approve = async (id: string) => { const x = await api(`/api/admin/deal-room/price-lists/${id}/approve`, 'POST', {}); setMsg(x.ok ? 'Approved.' : x.error); load(); };
  const current = (fid: string) => versions.find((v) => v.family_id === fid && v.status === 'approved' && v.currency === 'CAD');
  return (
    <div className={card} data-testid="dr-admin-prices">
      <h2 className="font-bold text-slate-900">Price lists (CAD per unit)</h2>
      <Warnings list={warnings} />
      <div className="grid sm:grid-cols-5 gap-2">
        <select className={input} value={f.family_id} onChange={(e) => setF({ ...f, family_id: e.target.value })}><option value="">Family…</option>{fams.map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}</select>
        <input className={input} placeholder='"From" price' value={f.from_price} onChange={(e) => setF({ ...f, from_price: e.target.value })} />
        <input className={input} placeholder="Minimum price" value={f.min_price} onChange={(e) => setF({ ...f, min_price: e.target.value })} />
        <input className={input} placeholder="Note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} />
        <button className={btn} disabled={!f.family_id} onClick={save}>Save version</button>
      </div>
      {msg && <p className="text-xs text-slate-600">{msg}</p>}
      <table className="w-full text-xs"><thead className="text-left text-[10px] font-black text-slate-400 uppercase"><tr><th className="p-1.5">Family</th><th className="p-1.5">Customers see</th><th className="p-1.5">From / minimum (current)</th><th className="p-1.5">Pending</th></tr></thead>
        <tbody>{fams.map((x) => { const c = current(x.id); const pend = versions.filter((v) => v.family_id === x.id && v.status === 'pending'); return (
          <tr key={x.id} className="border-t border-slate-100"><td className="p-1.5">{x.code} · {x.name}</td><td className="p-1.5">{x.visible_to_customers && x.active ? 'published' : 'hidden'}</td><td className="p-1.5">{c ? `${c.from_price} / ${c.min_price} (v${c.version}, ${c.approved_by_email})` : 'Price on quote'}</td>
            <td className="p-1.5">{pend.map((v) => <span key={v.id}>v{v.version} {v.from_price}/{v.min_price} by {v.created_by_email} <button className="underline" onClick={() => approve(v.id)}>approve</button> </span>)}</td></tr>); })}</tbody></table>
    </div>
  );
}

function Industries() {
  const [inds, setInds] = useState<Array<{ key: string; name_en: string; name_fr: string; sort: number; active: boolean }>>([]);
  const [links, setLinks] = useState<Array<{ family_id: string; industry_key: string; sort: number }>>([]);
  const [fams, setFams] = useState<Fam[]>([]);
  const [f, setF] = useState({ key: '', name_en: '', name_fr: '' });
  const [msg, setMsg] = useState<string | null>(null);
  const load = useCallback(() => api<{ industries: typeof inds; links: typeof links; families: Fam[] }>('/api/admin/deal-room/industries').then((x) => { if (x.ok) { setInds(x.data.industries); setLinks(x.data.links); setFams(x.data.families); } }), []);
  useEffect(() => { load(); }, [load]);
  const add = async () => { const x = await api('/api/admin/deal-room/industries', 'POST', { ...f, sort: inds.length }); setMsg(x.ok ? 'Added.' : x.error); if (x.ok) { setF({ key: '', name_en: '', name_fr: '' }); load(); } };
  const order = async (key: string, ids: string[]) => { const x = await api(`/api/admin/deal-room/industries/${key}`, 'PUT', { family_ids: ids }); setMsg(x.ok ? 'Saved.' : x.error); load(); };
  return (
    <div className={card} data-testid="dr-admin-industries">
      <h2 className="font-bold text-slate-900">Industries</h2>
      <div className="grid sm:grid-cols-4 gap-2">
        <input className={input} placeholder="key (e.g. greenhouse)" value={f.key} onChange={(e) => setF({ ...f, key: e.target.value })} />
        <input className={input} placeholder="English name" value={f.name_en} onChange={(e) => setF({ ...f, name_en: e.target.value })} />
        <input className={input} placeholder="French name" value={f.name_fr} onChange={(e) => setF({ ...f, name_fr: e.target.value })} />
        <button className={btn} onClick={add}>Add industry</button>
      </div>
      {msg && <p className="text-xs text-slate-600">{msg}</p>}
      {inds.map((i) => { const mine = links.filter((l) => l.industry_key === i.key).sort((a, b) => a.sort - b.sort).map((l) => l.family_id); return (
        <div key={i.key} className="border-t border-slate-100 pt-2 text-xs space-y-1">
          <p className="font-bold">{i.name_en} / {i.name_fr} <span className="text-slate-400">({i.key})</span></p>
          <ol className="list-decimal pl-5">{mine.map((id, n) => <li key={id}>{fams.find((x) => x.id === id)?.name ?? id} <button className="underline" disabled={n === 0} onClick={() => order(i.key, mine.map((x, j) => (j === n - 1 ? id : j === n ? mine[n - 1] : x)))}>up</button> <button className="underline" onClick={() => order(i.key, mine.filter((x) => x !== id))}>remove</button></li>)}</ol>
          <select className={`${input} w-auto`} value="" onChange={(e) => e.target.value && order(i.key, [...mine, e.target.value])}><option value="">Add a family…</option>{fams.filter((x) => !mine.includes(x.id)).map((x) => <option key={x.id} value={x.id}>{x.code} · {x.name}</option>)}</select>
        </div>); })}
    </div>
  );
}
