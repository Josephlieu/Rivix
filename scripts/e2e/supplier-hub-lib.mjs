// Shared helpers for the Supplier Hub tests (2026-11-28). Not a test file itself (run-all.mjs runs *.test.mjs only).
// TEST PROJECT ONLY (env.mjs refuses anything else). Everything a test creates is named "ZZ SH…" / zz-sh… and removed at
// the end: the history the hub protects (RFQs, bids, revisions, documents, awards, NDA acceptances, approved supplier
// logins) is removed with the test-only database function delete_test_supplier_hub_data (105-supplier-hub-test-cleanup.sql,
// never on Development), which deletes only ZZ rows. Audit rows stay, by design.
import crypto from 'crypto';
import { env } from './env.mjs';
import { createClient } from '@supabase/supabase-js';
import { createRequire } from 'module';
import { stepUp, totp } from './mfa.mjs';
const { createServerClient } = createRequire(import.meta.url)('@supabase/ssr');

export const BASE = 'http://localhost:10001';
export const ok = (n, c, x = '') => console.log(c ? 'PASS' : 'FAIL', n, x);
export const PDF = (tag) => Buffer.from(`%PDF-1.4\n% zz-sh ${tag}\n1 0 obj << /Type /Catalog >> endobj\n%%EOF\n`, 'binary');
// A 1x1 PNG.
export const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
export const sha = (v) => crypto.createHash('sha256').update(v).digest('hex');
/** The rate-limit key the server stores for a test IP (server.ts callerKey) or an email (emailKey). */
export const ipKey = (kind, ip) => sha(`supplier-${kind}:ip:${ip}`);
export const emailKey = (email) => sha(`supplier-login:email:${email.trim().toLowerCase()}`);
export const HUB_TABLES = ['supplier_users', 'supplier_invites', 'supplier_access_attempts', 'nda_versions', 'nda_acceptances', 'rfqs', 'rfq_admin', 'rfq_standards', 'rfq_files', 'rfq_invitations', 'bids', 'bid_revisions', 'bid_documents', 'bid_evaluations', 'awards', 'sourcing_settings'];

export function hub(tag) {
  const U = env.NEXT_PUBLIC_SUPABASE_URL, AK = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  const a = createClient(U, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const anon = createClient(U, AK, { auth: { persistSession: false } });
  const pw = 'Tmp-pass-9876!', t = Date.now(), started = new Date(Date.now() - 5000).toISOString();
  const users = [], ids = { rfqs: [], suppliers: [], standards: [], customers: [], reps: [], requests: [] }, ips = new Set(), emails = new Set();
  const secrets = new Map(); // supplier user id -> TOTP secret
  let settingsBefore; // the sourcing setting, restored at the end

  const email = (name) => `zz-sh${tag}-${name}-${t}@yopmail.com`;
  const mk = async (name, meta) => {
    const { data, error } = await a.auth.admin.createUser({ email: email(name), password: pw, email_confirm: true, ...(meta ? { app_metadata: meta } : {}) });
    if (error) throw error; users.push(data.user); return data.user;
  };
  const jarClient = (jar) => createServerClient(U, AK, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => jar.set(name, value)) } });
  const cookieOf = (jar) => [...jar].map(([k, v]) => `${k}=${v}`).join('; ');
  /** A signed-in session as cookies. Admins are taken to aal2 unless two=false. */
  const signIn = async (addr, { two = true, password = pw } = {}) => {
    const jar = new Map(), sb = jarClient(jar);
    const x = await sb.auth.signInWithPassword({ email: addr, password }); if (x.error) throw x.error;
    if (two) await stepUp(sb);
    return { sb, jar, get cookie() { return cookieOf(jar); } };
  };
  /** A supplier session at aal2: sets up an authenticator the first time (as the app would), then enters the code. */
  const supplierSignIn = async (addr, { two = true, password = pw } = {}) => {
    const s = await signIn(addr, { two: false, password });
    if (!two) return s;
    const { data: { user } } = await s.sb.auth.getUser();
    const verified = (user.factors || []).find((f) => f.factor_type === 'totp' && f.status === 'verified');
    if (!verified) {
      const { data: en, error } = await s.sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: `zz-sh-${Date.now()}` }); if (error) throw error;
      const v = await s.sb.auth.mfa.challengeAndVerify({ factorId: en.id, code: totp(en.totp.secret) }); if (v.error) throw v.error;
      secrets.set(user.id, en.totp.secret);
    } else {
      const v = await s.sb.auth.mfa.challengeAndVerify({ factorId: verified.id, code: totp(secrets.get(user.id)) }); if (v.error) throw v.error;
    }
    return s;
  };
  /** A route call. ip: a test IP for the rate limits (x-rivix-test-ip, honoured only by the local test server). */
  const call = async (method, url, cookie, body, { ip, headers = {} } = {}) => {
    if (ip) ips.add(ip);
    const r = await fetch(BASE + url, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}), ...(ip ? { 'x-rivix-test-ip': ip } : {}), ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { /* not JSON */ }
    return { status: r.status, j, text, headers: r.headers };
  };

  // ---- The leak recorder: every supplier response and every file a supplier downloads -------------------------------
  const seen = []; // { who, label, text, keys }
  const keysOf = (v, out = []) => { if (Array.isArray(v)) v.forEach((x) => keysOf(x, out)); else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { out.push(k); keysOf(x, out); } return out; };
  const record = (who, label, text, json) => seen.push({ who, label, text: String(text), keys: json ? keysOf(json) : [] });
  /** A supplier's call, recorded for the leak scan. */
  const scall = async (who, method, url, cookie, body, opts) => { const r = await call(method, url, cookie, body, opts); record(who, `${method} ${url}`, r.text + ' ' + [...r.headers].map(([k, v]) => `${k}: ${v}`).join(' '), r.j); return r; };
  /** A supplier downloads a file through the route (302 to a signed link): the bytes and headers are recorded. */
  const sdownload = async (who, url, cookie) => {
    const r = await call('GET', url, cookie);
    if (r.status !== 302) { record(who, `GET ${url}`, r.text, r.j); return { status: r.status }; }
    const loc = r.headers.get('location'); record(who, `redirect ${url}`, loc ?? '');
    const f = await fetch(loc); const bytes = Buffer.from(await f.arrayBuffer());
    record(who, `file ${url}`, bytes.toString('latin1') + ' ' + [...f.headers].map(([k, v]) => `${k}: ${v}`).join(' '));
    return { status: 302, fileStatus: f.status, bytes, disposition: f.headers.get('content-disposition') ?? '' };
  };
  /** Every recorded text (and key) for `who` that contains one of `needles`: [{ label, needle }]. */
  const leaks = (who, needles) => {
    const out = [];
    for (const s of seen.filter((x) => who === '*' || x.who === who)) for (const n of needles.filter(Boolean)) if (s.text.toLowerCase().includes(String(n).toLowerCase())) out.push(`${s.label} has "${String(n).slice(0, 30)}"`);
    return out;
  };
  const badKeys = (who, re) => [...new Set(seen.filter((x) => who === '*' || x.who === who).flatMap((s) => s.keys.filter((k) => re.test(k)).map((k) => `${s.label}: ${k}`)))];

  // ---- Fixtures ------------------------------------------------------------------------------------------------------
  /** A supplier record through the admin route (it picks the neutral "Supplier NN" code). */
  const supplier = async (adminCookie, name) => {
    const r = await call('POST', '/api/admin/suppliers', adminCookie, { name: `ZZ SH ${name} ${t}` });
    if (!r.j.supplier) throw new Error(`supplier create failed: ${r.status} ${r.text.slice(0, 200)}`);
    ids.suppliers.push(r.j.supplier.id); return { id: r.j.supplier.id, code: r.j.supplier.code, name: r.j.supplier.name };
  };
  /** An approved supplier login at aal2 (made directly; the invite flow itself is tested in supplier-hub.test.mjs). */
  const supplierLogin = async (name, sup, approver, status = 'approved') => {
    const u = await mk(name, { role: 'supplier' });
    const { error } = await a.from('supplier_users').insert({ user_id: u.id, supplier_id: sup.id, status, ...(status === 'approved' ? { approved_by: approver.id, approved_by_email: approver.email, approved_at: new Date().toISOString() } : {}) });
    if (error) throw error;
    return u;
  };
  /** A published ZZ NDA version above any existing one (made directly; the admin routes are tested separately). */
  const publishNda = async (admin, languages = ['en-CA', 'zh-CN']) => {
    const { data: top } = await a.from('nda_versions').select('version').order('version', { ascending: false }).limit(1);
    const version = (top?.[0]?.version ?? 0) + 1;
    const rows = languages.map((language, i) => ({ version, language, governs: i === 0, title: `ZZ SH NDA v${version} ${language}`, body: `ZZ SH placeholder agreement ${language}`, created_by: admin.id, published_at: new Date().toISOString(), published_by: admin.id, published_by_email: admin.email }));
    const { data, error } = await a.from('nda_versions').insert(rows).select('id, version, language'); if (error) throw error;
    return { version, rows: data };
  };
  const acceptNda = async (cookie, who = 'supplier') => {
    const n = await (who ? scall(who, 'GET', '/api/supplier/nda', cookie) : call('GET', '/api/supplier/nda', cookie));
    const text = n.j.texts?.find((x) => x.governs) ?? n.j.texts?.[0];
    // 2026-11-30: the full acceptance (both names, both ticks, the page language).
    return call('POST', '/api/supplier/nda/accept', cookie, { nda_version_id: text?.id, company_name: 'ZZ SH Test Supplier', representative_name: 'ZZ Test Representative', agreed: true, authority_confirmed: true, page_language: 'en-CA' });
  };
  const customer = async (rep) => {
    const cu = await mk('cust');
    const { data, error } = await a.from('customers').insert({ user_id: cu.id, company_name: `ZZ SH Maplewood Outfitters ${t}`, contact_email: cu.email, customer_code: '', rep_id: rep?.id ?? null }).select('id, company_name, customer_code').single();
    if (error) throw error; ids.customers.push(data.id); return { user: cu, row: data };
  };
  const repRow = async (u) => { const { data, error } = await a.from('reps').insert({ name: `ZZ SH Rep ${t}`, email: u.email, user_id: u.id, active: true }).select('id').single(); if (error) throw error; ids.reps.push(data.id); return data; };
  const standard = async (adminCookie, n = 1) => {
    const r = await call('POST', '/api/admin/standards', adminCookie, { designation: `ZZ SH STD ${n} ${t}` });
    if (!r.j.standard) throw new Error(`standard create failed: ${r.status} ${r.text.slice(0, 200)}`);
    ids.standards.push(r.j.standard.id); return r.j.standard;
  };
  /** An admin creates an RFQ (title "ZZ SH …"); returns its row. */
  const rfq = async (adminCookie, fields = {}) => {
    const r = await call('POST', '/api/admin/rfqs', adminCookie, { title: `ZZ SH Safety boot ${t}`, quantity: 1200, unit: 'pair', closes_at: new Date(Date.now() + 3600_000).toISOString(), ...fields });
    if (r.status !== 201) throw new Error(`rfq create failed: ${r.status} ${r.text.slice(0, 200)}`);
    ids.rfqs.push(r.j.rfq.id); return r.j.rfq;
  };
  /** Draft → checked → suppliers invited → open. */
  const openRfq = async (adminCookie, id, supplierIds) => {
    const inv = await call('POST', `/api/admin/rfqs/${id}/invitations`, adminCookie, { supplier_ids: supplierIds });
    const chk = await call('POST', `/api/admin/rfqs/${id}/actions`, adminCookie, { action: 'text_check', acknowledge_warnings: true });
    const op = await call('POST', `/api/admin/rfqs/${id}/actions`, adminCookie, { action: 'open' });
    if (op.status !== 200) throw new Error(`open failed: ${inv.status}/${chk.status}/${op.status} ${op.text.slice(0, 200)}`);
  };
  /** Upload through the two-step route (upload link, then record). */
  const uploadVia = async (bucket, urlStart, urlFinish, cookie, bytes, extra = {}, contentType = 'application/pdf') => {
    const u = await call('POST', urlStart, cookie, { size: extra.size ?? bytes.length });
    if (u.status !== 200) return u;
    const up = await anon.storage.from(bucket).uploadToSignedUrl(u.j.path, u.j.token, bytes, { contentType });
    if (up.error) return { status: 0, j: { error: up.error.message }, text: up.error.message };
    return call('POST', urlFinish, cookie, { path: u.j.path, ...extra });
  };
  const bid = (cookie, rfqId, fields, who) => scall(who, 'POST', `/api/supplier/rfqs/${rfqId}/bid`, cookie, {
    unit_price: '5.00', currency: 'USD', price_unit: 'pair', incoterm: 'FOB', named_place: 'Ningbo', production_lead_days: 30,
    valid_until: new Date(Date.now() + 60 * 86_400_000).toISOString().slice(0, 10), ...fields });
  const auditRows = async (action, recordId) => {
    let q = a.from('audit_log').select('id, action, record_id, actor_user_id, actor_role, actor_email, before, after, note, route').eq('action', action).gte('at', started);
    if (recordId) q = q.eq('record_id', String(recordId));
    return (await q).data ?? [];
  };
  const saveSettings = async () => { settingsBefore = (await a.from('sourcing_settings').select('award_second_approval_above_cad').eq('id', 1).maybeSingle()).data?.award_second_approval_above_cad ?? null; };

  // ---- Cleanup -------------------------------------------------------------------------------------------------------
  const cleanup = async () => {
    const problems = [];
    if (settingsBefore !== undefined) await a.from('sourcing_settings').update({ award_second_approval_above_cad: settingsBefore }).eq('id', 1);
    const { data: zzRfqs } = await a.from('rfqs').select('id').like('title', 'ZZ SH%');
    const rfqIds = [...new Set([...ids.rfqs, ...(zzRfqs ?? []).map((r) => r.id)])];
    const { data: zzSup } = await a.from('suppliers').select('id').like('name', 'ZZ SH%');
    const supIds = [...new Set([...ids.suppliers, ...(zzSup ?? []).map((s) => s.id)])];
    // Invited logins made by the invite flow (not in `users`): their emails are zz-sh<tag>-…-<t>@…
    const { data: list } = await a.auth.admin.listUsers({ perPage: 1000 });
    const invited = (list?.users ?? []).filter((u) => u.email?.startsWith(`zz-sh${tag}-`) && u.email.includes(String(t)) && !users.some((x) => x.id === u.id));
    const userIds = [...users.map((u) => u.id), ...invited.map((u) => u.id)];
    // Files first (the rows say where they are).
    const { data: rf } = rfqIds.length ? await a.from('rfq_files').select('file_path').in('rfq_id', rfqIds) : { data: [] };
    if (rf?.length) await a.storage.from('rfq-files').remove(rf.map((x) => x.file_path));
    const { data: bd } = supIds.length ? await a.from('bid_documents').select('file_path').in('supplier_id', supIds) : { data: [] };
    if (bd?.length) await a.storage.from('supplier-documents').remove(bd.map((x) => x.file_path));
    for (const b of ['rfq-files', 'supplier-documents']) for (const id of userIds) {
      const { data: p } = await a.storage.from(b).list(`pending/${id}`, { limit: 100 });
      if (p?.length) await a.storage.from(b).remove(p.map((x) => `pending/${id}/${x.name}`));
    }
    const fn = await a.rpc('delete_test_supplier_hub_data', { p_rfq_ids: rfqIds, p_supplier_ids: supIds, p_user_ids: userIds });
    if (fn.error) problems.push(`cleanup function: ${fn.error.message}`);
    // NDA versions this run published but nobody accepted were removed by the function; any left (accepted by a non-ZZ
    // login, which cannot happen here) would be reported below.
    const keys = [...[...ips].flatMap((ip) => ['invite', 'login'].map((k) => ipKey(k, ip))), ...[...emails].map(emailKey), ...users.map((u) => emailKey(u.email)), ...userIds.map((id) => sha(`invite-create:${id}`))];
    if (keys.length) await a.from('supplier_access_attempts').delete().in('key_hash', keys);
    for (const id of supIds) await a.from('suppliers').delete().eq('id', id); // one by one: a leftover from another run never blocks this run's
    if (ids.standards.length) await a.from('standards').delete().in('id', ids.standards);
    if (ids.catalogs?.length) await a.from('catalogs').delete().in('id', ids.catalogs);
    if (ids.requests.length) await a.from('order_requests').delete().in('id', ids.requests);
    if (ids.customers.length) await a.from('customers').delete().in('id', ids.customers);
    for (const r of ids.reps) { await a.from('rep_activity').delete().eq('rep_id', r); await a.from('reps').delete().eq('id', r); }
    if (userIds.length) { await a.from('notifications').delete().in('recipient_user_id', userIds); await a.from('user_preferences').delete().in('user_id', userIds); }
    for (const id of userIds) { const d = await a.auth.admin.deleteUser(id); if (d.error && !/not found/i.test(d.error.message)) problems.push(`delete login: ${d.error.message}`); }
    const left = await Promise.all([a.from('rfqs').select('id').like('title', 'ZZ SH%'), a.from('suppliers').select('id').like('name', 'ZZ SH%'), a.from('nda_versions').select('id').like('title', 'ZZ SH%'), a.from('standards').select('id').like('designation', 'ZZ SH%')]);
    const n = left.reduce((s, x) => s + (x.data?.length ?? 0), 0);
    ok('cleaned up: no ZZ SH RFQ, supplier, NDA version or standard left (audit rows stay, by design)', n === 0 && !problems.length, `${n} left ${problems.join('; ')}`);
  };

  return { a, anon, U, AK, pw, t, started, users, ids, emails, email, mk, signIn, supplierSignIn, call, scall, sdownload, record, leaks, badKeys, seen,
    supplier, supplierLogin, publishNda, acceptNda, customer, repRow, standard, rfq, openRfq, uploadVia, bid, auditRows, saveSettings, cleanup, jarClient, cookieOf };
}
