// Supplier Hub UI helpers (2026-11-27).
/** A full page load (not client navigation): after signing in, the two-step code or signing out, the server must see the
 *  new session cookie, so the proxy checks the new state (the same as the admin two-step page). */
export function fullLoad(path: string) { window.location.assign(path); }
export const input = 'w-full px-3 py-2 bg-white border border-slate-200 rounded-xl text-sm outline-none focus:ring-2 focus:ring-rivix/20';
export const label = 'text-[10px] font-black text-slate-400 uppercase tracking-widest';
export const btn = 'px-5 py-2.5 rounded-xl text-sm font-bold bg-slate-950 text-white hover:bg-rivix disabled:opacity-50';
export const card = 'bg-white rounded-2xl border border-slate-100 shadow-sm p-5 space-y-3';
/** A supplier API call; errors come back as a translation key (supplier.errors.<code>) when the code is known. */
export async function sapi<T = Record<string, unknown>>(url: string, method = 'GET', body?: unknown): Promise<{ ok: true; data: T } | { ok: false; code: string; error: string; data: Record<string, unknown> }> {
  try {
    const r = await fetch(url, { method, headers: body === undefined ? undefined : { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) });
    const d = await r.json().catch(() => ({}));
    if (!r.ok) return { ok: false, code: (d as { code?: string }).code ?? 'failed', error: (d as { error?: string }).error ?? '', data: d as Record<string, unknown> };
    return { ok: true, data: d as T };
  } catch { return { ok: false, code: 'failed', error: '', data: {} }; }
}
