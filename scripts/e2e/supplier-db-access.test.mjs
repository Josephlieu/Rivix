// A supplier login straight against the database (2026-11-29, approved). Live on the TEST project; proves that a real
// supplier session, used from a browser-side client (the publishable key plus the supplier's own access token, exactly
// what a browser could do), reads NOTHING: no row of any of the 78 public tables (including the supplier's own Supplier
// Hub rows, which exist for this test: login link, NDA acceptance, invitation, RFQ, bid, revision), no bucket, no file
// listing, no download and no signed link in any of the buckets (each holds a ZZ file for this test), and the two
// helper functions a signed-in user may call answer "no". Phase 1 deliberately gives suppliers nothing in the database:
// every supplier read goes through the server routes. Older rules that let in "any signed-in user" were reviewed in
// 106-catalogs-not-for-suppliers.sql (catalogs fixed there; notifications shows only the person's own rows, none exist).
// Needs the server on port 10001 (the setup uses the routes). ZZ SH data only, removed at the end.
import { createClient } from '@supabase/supabase-js';
import { hub, ok, PDF, PNG } from './supplier-hub-lib.mjs';
import { env } from './env.mjs';

const h = hub('d');
const { a, U, AK } = h;
const zzFiles = []; // [bucket, path] uploaded for this test
try {
  // ---- Setup: a supplier with real Supplier Hub rows of its own --------------------------------------------------------------
  const adm = await h.mk('admin', { role: 'admin' });
  const A = await h.signIn(adm.email);
  const sup = await h.supplier(A.cookie, 'DB Access');
  const u = await h.supplierLogin('s', sup, adm);
  const [S] = await Promise.all([h.supplierSignIn(u.email), h.publishNda(adm)]);
  const nda = await h.acceptNda(S.cookie, 's');
  const r = await h.rfq(A.cookie);
  await h.openRfq(A.cookie, r.id, [sup.id]);
  const b = await h.bid(S.cookie, r.id, {}, 's');
  ok('setup: the supplier has its own Supplier Hub rows (NDA accepted, invited to an open RFQ, bid sent)', nda.status === 201 && b.status === 201, `${nda.status}/${b.status} ${b.text?.slice(0, 120)}`);
  const { data: cat, error: catErr } = await a.from('catalogs').insert({ title: `ZZ SH Catalogue ${h.t}`, file_path: `zz-sh/${h.t}.pdf`, file_name: 'zz.pdf', file_size: 10, mime_type: 'application/pdf', uploaded_by: 'zz-staff@example.com' }).select('id').single();
  if (catErr) throw catErr;
  h.ids.catalogs = [cat.id];

  // The browser-side client: the publishable key and the supplier's own session (no cookies, no server in between).
  const { data: { session } } = await S.sb.auth.getSession();
  const B = createClient(U, AK, { auth: { persistSession: false, autoRefreshToken: false } });
  const set = await B.auth.setSession({ access_token: session.access_token, refresh_token: session.refresh_token });
  ok('browser-side client: signed in as the supplier, at the two-step level (aal2), with the supplier role', !set.error && set.data.session?.user?.app_metadata?.role === 'supplier' && JSON.parse(Buffer.from(session.access_token.split('.')[1], 'base64url').toString()).aal === 'aal2');

  // ---- Every public table ----------------------------------------------------------------------------------------------------
  // The list comes from the database itself (the API's description of every table the server key can reach), so a new
  // table is covered without editing this test.
  const spec = await (await fetch(`${U}/rest/v1/`, { headers: { apikey: env.SUPABASE_SECRET_KEY, Accept: 'application/openapi+json' } })).json();
  const tables = Object.keys(spec.definitions ?? {}).sort();
  // 2026-11-29 (approved): 61 -> 62 tables (family_translations, A2). 2026-12-01 (approved): 62 -> 71 (the 9 quote intake tables). 2026-12-02 (approved): 71 -> 78 (the 7 Deal Room tables).
  ok('tables: the list read from the database has the 78 public tables', tables.length === 78, `${tables.length}`);
  const withRows = [], readable = [], counted = [], reached = new Set();
  for (const tb of tables) {
    const all = await a.from(tb).select('*', { count: 'exact', head: true });
    if ((all.count ?? 0) > 0) withRows.push(tb);
    // "*" is refused outright where some column is not granted; "id" alone is granted on the tables signed-in users may
    // read (catalogs, customers, documents, notifications, orders...), so that second try reaches the row rules (RLS).
    for (const cols of ['*', 'id']) {
      const s = await B.from(tb).select(cols).limit(1000);
      if (!s.error && s.data?.length) readable.push(`${tb}[${cols}] (${s.data.length})`);
      if (!s.error) reached.add(tb);
      const c = await B.from(tb).select(cols, { count: 'exact', head: true });
      if (!c.error && (c.count ?? 0) > 0) counted.push(`${tb}[${cols}] (${c.count})`);
    }
  }
  ok(`tables: the supplier reads no row of any of the ${tables.length} tables (${withRows.length} of them hold rows; ${reached.size} let the query through to the row rules)`, readable.length === 0 && withRows.length >= 25, readable.join(' '));
  ok('tables: the queries reach the row rules where signed-in users have column rights (catalogs, customers, documents, notifications, orders...)', ['catalogs', 'customers', 'documents', 'notifications', 'orders'].every((x) => reached.has(x)), [...reached].join(' '));
  ok('tables: the supplier cannot even count rows in any table', counted.length === 0, counted.join(' '));
  for (const [tb, what] of [['supplier_users', 'its own login link'], ['nda_acceptances', 'its own NDA acceptance'], ['rfq_invitations', 'its own invitation'], ['rfqs', 'the RFQ it is invited to'], ['bids', 'its own bid'], ['bid_revisions', 'its own bid revision'], ['catalogs', 'a catalogue row'], ['notifications', 'anyone\'s notifications']]) {
    const own = await a.from(tb).select('*', { count: 'exact', head: true });
    const s = await B.from(tb).select('id').limit(10);
    ok(`tables: not even ${what} (${tb}: ${own.count ?? 0} row(s) exist, the server routes are the only way in)`, (own.count ?? 0) > 0 && (!!s.error || !s.data?.length), s.error ? s.error.code : `${s.data?.length} row(s)`);
  }

  // ---- Every bucket ----------------------------------------------------------------------------------------------------------
  const { data: buckets } = await a.storage.listBuckets();
  // 2026-12-01 (approved): 10 -> 11 buckets (pricing-documents, quote intake; private).
  ok('buckets: all 11 exist and every one is private', buckets?.length === 11 && buckets.every((x) => !x.public), (buckets ?? []).map((x) => `${x.id}:${x.public}`).join(' '));
  for (const bk of buckets ?? []) {
    // a ZZ file in each bucket, so the checks are about a real file (PDF, or PNG where the bucket takes images only)
    const p = `zz-sh-dbaccess/${h.t}/zz-file`;
    let up = await a.storage.from(bk.id).upload(`${p}.pdf`, PDF('d'), { contentType: 'application/pdf' }), path = `${p}.pdf`;
    if (up.error) { up = await a.storage.from(bk.id).upload(`${p}.png`, PNG, { contentType: 'image/png' }); path = `${p}.png`; }
    if (!up.error) zzFiles.push([bk.id, path]);
  }
  ok('buckets: a ZZ file was placed in every bucket for the checks', zzFiles.length === (buckets ?? []).length, zzFiles.map((x) => x[0]).join(' '));
  const lb = await B.storage.listBuckets();
  ok('buckets: the supplier sees no bucket in the list', !!lb.error || !lb.data?.length, lb.error?.message ?? `${lb.data?.length}`);
  const leaks = [];
  for (const [bk, path] of zzFiles) {
    const g = await B.storage.getBucket(bk); if (!g.error && g.data) leaks.push(`${bk}: bucket details`);
    for (const dir of ['', 'zz-sh-dbaccess', `zz-sh-dbaccess/${h.t}`]) { const l = await B.storage.from(bk).list(dir, { limit: 100 }); if (!l.error && l.data?.length) leaks.push(`${bk}: list "${dir}" (${l.data.length})`); }
    const d = await B.storage.from(bk).download(path); if (!d.error && d.data) leaks.push(`${bk}: download`);
    const su = await B.storage.from(bk).createSignedUrl(path, 60); if (!su.error && su.data?.signedUrl) leaks.push(`${bk}: signed link`);
    const pub = await fetch(B.storage.from(bk).getPublicUrl(path).data.publicUrl); if (pub.ok) leaks.push(`${bk}: public link ${pub.status}`);
    const auth = await fetch(`${U}/storage/v1/object/authenticated/${bk}/${path}`, { headers: { apikey: AK, Authorization: `Bearer ${session.access_token}` } }); if (auth.ok) leaks.push(`${bk}: direct read ${auth.status}`);
    const info = await B.storage.from(bk).exists?.(path); if (info?.data === true) leaks.push(`${bk}: exists`);
  }
  ok(`buckets: in all ${zzFiles.length} buckets the supplier gets no details, no listing, no download, no signed, public or direct link`, leaks.length === 0, leaks.slice(0, 6).join(' | '));
  const upl = [];
  for (const [bk] of zzFiles) { const w = await B.storage.from(bk).upload(`pending/${u.id}/zz-direct.pdf`, PDF('d2'), { contentType: 'application/pdf' }); if (!w.error) { upl.push(bk); zzFiles.push([bk, `pending/${u.id}/zz-direct.pdf`]); } }
  ok('buckets: the supplier cannot upload straight to any bucket (uploads go through the routes\' one-time links)', upl.length === 0, upl.join(' '));

  // ---- Functions a signed-in user may call ----------------------------------------------------------------------------------
  const { data: anyCust } = await a.from('customers').select('id').limit(1);
  const f1 = await B.rpc('is_admin_or_active_rep');
  const f2 = anyCust?.length ? await B.rpc('is_my_rep_customer', { p_customer_id: anyCust[0].id }) : { data: false };
  ok('functions: "is admin or active rep" and "is my rep\'s customer" both answer no for the supplier', f1.data === false && f2.data === false, `${JSON.stringify(f1)} ${JSON.stringify(f2)}`);
  const f3 = await B.rpc('delete_test_supplier_hub_data', { p_rfq_ids: [], p_supplier_ids: [], p_user_ids: [] });
  ok('functions: the test-only cleanup function is refused to the supplier', !!f3.error, f3.error?.code);
} catch (e) {
  ok(`ran without an error: ${e?.message ?? e}`, false);
} finally {
  for (const [bk, path] of zzFiles) await a.storage.from(bk).remove([path]);
  const leftFiles = [];
  for (const [bk] of zzFiles) { const l = await a.storage.from(bk).list(`zz-sh-dbaccess/${h.t}`, { limit: 10 }); if (l.data?.length) leftFiles.push(bk); }
  ok('cleaned up: the ZZ files are gone from every bucket', leftFiles.length === 0, leftFiles.join(' '));
  await h.cleanup();
}
