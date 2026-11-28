'use client';
import { useCallback, useEffect, useState } from 'react';
import { api, btn, btnGhost, card, input, label, ErrorText } from '../ui';

// The supplier NDA (2026-11-27, admin only). Each version can have English, French and Chinese texts; exactly one
// language governs. Publishing makes a version current: every supplier must accept it (again) before seeing any RFQ.
// Published versions are never changed or deleted. The text is a PLACEHOLDER until RIVIX's lawyer supplies it.
type V = { id: string; version: number; language: string; governs: boolean; title: string; body: string; is_placeholder: boolean; published_at: string | null; published_by_email: string | null; acceptances: number };
const EMPTY = { version: '', language: 'en-CA', governs: true, title: '', body: '', is_placeholder: true };
export default function NdaPage() {
  const [rows, setRows] = useState<V[] | null>(null);
  const [form, setForm] = useState(EMPTY);
  const [editing, setEditing] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const load = useCallback(() => { api<{ versions: V[] }>('/api/admin/nda-versions').then((r) => r.ok ? setRows(r.data.versions) : setError(r.error)); }, []);
  useEffect(() => { load(); }, [load]);
  const versions = [...new Set((rows ?? []).map((r) => r.version))];
  return (
    <div className="space-y-6">
      <div className={card}>
        <h2 className="font-bold text-slate-900">{editing ? 'Edit draft text' : 'New NDA text'}</h2>
        <form className="grid sm:grid-cols-4 gap-3" onSubmit={async (e) => {
          e.preventDefault();
          const body = { ...form, version: Number(form.version) };
          const r = editing ? await api(`/api/admin/nda-versions/${editing}`, 'PATCH', body) : await api('/api/admin/nda-versions', 'POST', body);
          if (!r.ok) { setError(r.error); return; }
          setError(null); setForm(EMPTY); setEditing(null); load();
        }}>
          <label className="space-y-1"><span className={label}>Version</span><input className={input} inputMode="numeric" value={form.version} onChange={(e) => setForm({ ...form, version: e.target.value })} /></label>
          <label className="space-y-1"><span className={label}>Language</span><select className={input} value={form.language} onChange={(e) => setForm({ ...form, language: e.target.value })}><option value="en-CA">English</option><option value="fr-CA">French</option><option value="zh-CN">Chinese (Simplified)</option></select></label>
          <label className="flex items-center gap-2 text-sm pt-5"><input type="checkbox" checked={form.governs} onChange={(e) => setForm({ ...form, governs: e.target.checked })} />This language governs</label>
          <label className="flex items-center gap-2 text-sm pt-5"><input type="checkbox" checked={form.is_placeholder} onChange={(e) => setForm({ ...form, is_placeholder: e.target.checked })} />Placeholder text</label>
          <label className="space-y-1 sm:col-span-4"><span className={label}>Title</span><input className={input} value={form.title} onChange={(e) => setForm({ ...form, title: e.target.value })} /></label>
          <label className="space-y-1 sm:col-span-4"><span className={label}>Text</span><textarea rows={8} className={input} value={form.body} onChange={(e) => setForm({ ...form, body: e.target.value })} /></label>
          <div className="sm:col-span-4 flex gap-2"><button className={btn}>{editing ? 'Save' : 'Add'}</button>{editing && <button type="button" className={btnGhost} onClick={() => { setEditing(null); setForm(EMPTY); }}>Cancel</button>}</div>
        </form>
      </div>
      <ErrorText error={error} />
      {versions.map((v) => {
        const texts = (rows ?? []).filter((r) => r.version === v);
        const published = texts.some((t) => t.published_at);
        return (
          <div key={v} className={card} data-testid="nda-version">
            <div className="flex items-center justify-between">
              <h3 className="font-bold">Version {v} {published ? <span className="text-xs text-emerald-700">published {texts[0].published_by_email ? `by ${texts[0].published_by_email}` : ''} · {texts[0].acceptances} acceptance(s)</span> : <span className="text-xs text-amber-700">draft</span>}</h3>
              {!published && <button className={btn} onClick={async () => { if (!window.confirm(`Publish version ${v}? Every supplier must accept it before seeing RFQs. Published texts cannot be changed.`)) return; const r = await api('/api/admin/nda-versions/publish', 'POST', { version: v }); if (!r.ok) setError(r.error); else load(); }}>Publish</button>}
            </div>
            {texts.map((t) => (
              <div key={t.id} className="border-t border-slate-100 pt-2 text-sm">
                <p className="font-semibold">{t.language}{t.governs ? ' (governs)' : ''}{t.is_placeholder ? ' · PLACEHOLDER' : ''}: {t.title}</p>
                <p className="text-slate-500 line-clamp-2 whitespace-pre-line">{t.body}</p>
                {!t.published_at && <div className="space-x-2 mt-1"><button className={btnGhost} onClick={() => { setEditing(t.id); setForm({ version: String(t.version), language: t.language, governs: t.governs, title: t.title, body: t.body, is_placeholder: t.is_placeholder }); }}>Edit</button><button className={btnGhost} onClick={async () => { if (!window.confirm('Delete this draft text?')) return; const r = await api(`/api/admin/nda-versions/${t.id}`, 'DELETE'); if (!r.ok) setError(r.error); else load(); }}>Delete</button></div>}
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
