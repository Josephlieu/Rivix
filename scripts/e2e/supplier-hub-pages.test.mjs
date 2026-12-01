// Supplier Hub Phase 1: cross-role locks, the supplier pages and the admin Sourcing pages (2026-11-28, approved). Proves:
//   - cross-role locks, every direction: suppliers are sent away from every customer, rep and admin page; customers, reps,
//     admins and visitors from every supplier page; a password-only supplier goes to the two-step page; EVERY API route
//     outside /api/supplier refuses a supplier login (a sweep of all route files and methods: a supplier never gets more
//     than a signed-out visitor), including the catalogue file with a real catalogue id; a supplier's own session reads
//     no row of the customer, order, catalogue, product or staff tables;
//   - the supplier pages in English and Chinese (saved choice, and location China), and the two-step page naming
//     Microsoft Authenticator and Authy (Google Authenticator may not be installable in China);
//   - in headless Chrome: the invite page reads the code from after "#", sends it only in a request BODY, never in any URL,
//     and clears it from the address bar; a new login is created through the page; the NDA gate, the RFQ list in Chinese,
//     and a bid submitted through the RFQ page; the admin Sourcing pages open without errors.
// Needs the server on port 10001. ZZ SH data only, removed at the end.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { setTimeout as sleep } from 'timers/promises';
import { hub, ok, BASE } from './supplier-hub-lib.mjs';

const h = hub('c');
const { a, call } = h;
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DB_HOST = new URL(h.U).host;
const ALLOWED = new Set([new URL(BASE).host, DB_HOST]);
const Z = '00000000-0000-4000-8000-000000000000';
const where = async (url, cookie, headers = {}) => { const r = await fetch(BASE + url, { headers: { ...(cookie ? { Cookie: cookie } : {}), ...headers }, redirect: 'manual' }); const loc = r.headers.get('location'); return { status: r.status, to: loc ? new URL(loc, BASE).pathname : null, html: r.status === 200 ? await r.text() : '' }; };

class CDP {
  constructor(url) { this.ws = new WebSocket(url); this.n = 0; this.wait = new Map(); this.on = []; this.ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.id) { const w = this.wait.get(m.id); this.wait.delete(m.id); if (w) (m.error ? w.no(new Error(m.error.message)) : w.yes(m.result)); } else this.on.forEach((f) => f(m)); }; }
  open() { return new Promise((yes, no) => { this.ws.onopen = yes; this.ws.onerror = no; }); }
  send(method, params = {}) { const id = ++this.n; this.ws.send(JSON.stringify({ id, method, params })); return new Promise((yes, no) => this.wait.set(id, { yes, no })); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.value; }
}
let chrome = null, profile = null;
try {
  const adm = await h.mk('admin', { role: 'admin' });
  const A1 = await h.signIn(adm.email);
  const ru = await h.mk('rep', { role: 'rep' }); const rep = await h.repRow(ru);
  const cust = await h.customer(rep);
  const Rp = await h.signIn(ru.email), Cu = await h.signIn(cust.user.email);
  const sup = await h.supplier(A1.cookie, 'Factory One');
  const su = await h.supplierLogin('s1', sup, adm);
  const S = await h.supplierSignIn(su.email), Spw = await h.supplierSignIn(su.email, { two: false });

  // ---- Pages: every direction -----------------------------------------------------------------------------------------------
  const pageChecks = [
    ['supplier', S.cookie, ['/portal', '/portal/orders', '/portal/browse'], '/supplier'],
    ['supplier', S.cookie, ['/rep', '/rep/requests'], '/login'],
    ['supplier', S.cookie, ['/admin', '/admin/sourcing/rfqs', '/admin/sourcing/supplier-access'], '/admin-login'],
    ['password-only supplier', Spw.cookie, ['/supplier', '/supplier/nda', `/supplier/rfqs/${Z}`], '/supplier-mfa'],
    ['customer', Cu.cookie, ['/supplier', '/supplier/nda', `/supplier/rfqs/${Z}`, '/supplier/account'], '/portal'],
    ['rep', Rp.cookie, ['/supplier', `/supplier/rfqs/${Z}`], '/rep'],
    ['admin', A1.cookie, ['/supplier', `/supplier/rfqs/${Z}`], '/admin'],
    ['signed-out visitor', null, ['/supplier', '/supplier/account', `/supplier/rfqs/${Z}`], '/supplier-login'],
  ];
  for (const [who, ck, urls, to] of pageChecks) {
    const r = await Promise.all(urls.map((u) => where(u, ck)));
    ok(`pages: a ${who} opening ${urls.join(', ')} is sent to ${to}`, r.every((x) => x.status >= 300 && x.status < 400 && x.to === to), r.map((x) => `${x.status}→${x.to}`).join(' '));
  }
  ok('pages: a supplier after the two-step sign-in reaches /supplier', (await where('/supplier', S.cookie)).status === 200);

  // ---- API sweep: no route outside /api/supplier gives a supplier anything a visitor would not get ----------------------------
  const routes = [];
  const walk = (d) => { for (const f of fs.readdirSync(d)) { const p = path.join(d, f); if (fs.statSync(p).isDirectory()) walk(p); else if (f === 'route.ts') routes.push(p); } };
  walk('src/app/api');
  const offenders = []; let calls = 0;
  for (const file of routes) {
    const url = file.replace(/^src\/app/, '').replace(/\/route\.ts$/, '').replace(/\[[^\]]+\]/g, (m) => (/token|key/.test(m) ? 'zz' : /seq/.test(m) ? '1' : Z));
    if (url.startsWith('/api/supplier/')) continue;
    const src = fs.readFileSync(file, 'utf8');
    for (const m of ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].filter((x) => new RegExp(`export (async )?function ${x}\\b|export const ${x}\\b`).test(src))) {
      const body = m === 'GET' || m === 'DELETE' ? undefined : {};
      const s = await call(m, url, S.cookie, body), v = await call(m, url, null, body); calls++;
      if (s.status < 400 && !(v.status === s.status)) offenders.push(`${m} ${url} → ${s.status} (visitor ${v.status})`);
    }
  }
  ok(`API sweep: none of the ${calls} customer, rep, admin and shared route calls gives a supplier more than a signed-out visitor`, calls > 150 && offenders.length === 0, offenders.slice(0, 4).join(' | '));
  // A ZZ catalogue row (no file needed: the route refuses a supplier before it signs a link), so these checks mean something.
  const { data: cat, error: catErr } = await a.from('catalogs').insert({ title: `ZZ SH Catalogue ${h.t}`, file_path: `zz-sh/${h.t}.pdf`, file_name: 'zz.pdf', file_size: 10, mime_type: 'application/pdf', uploaded_by: 'zz-staff@example.com' }).select('id').single();
  if (catErr) throw catErr;
  h.ids.catalogs = [cat.id];
  ok('API: the catalogue file route refuses a supplier with a REAL catalogue id (a customer still gets past the check)', (await call('GET', `/api/catalogs/${cat.id}/file`, S.cookie)).status === 403 && (await call('GET', `/api/catalogs/${cat.id}/file`, Cu.cookie)).status !== 403);
  const tables = ['customers', 'orders', 'order_items', 'order_events', 'order_requests', 'documents', 'document_requests', 'product_specs', 'reps', 'account_change_requests', 'templates', 'template_versions', 'suppliers', 'products', 'standards', 'certificates', 'notifications', 'audit_log'];
  const readable = [];
  for (const tb of tables) { const r = await S.sb.from(tb).select('*').limit(1); if (!r.error && r.data?.length) readable.push(tb); }
  ok(`database: a supplier's own session reads no row of ${tables.length} customer, order, product and staff tables`, readable.length === 0, readable.join(' '));
  const catRows = await S.sb.from('catalogs').select('id').eq('id', cat.id);
  ok('database: a supplier\'s own session reads no catalogue row (106-catalogs-not-for-suppliers.sql: the policy excludes supplier logins)', !!catRows.error || !catRows.data?.length, catRows.error ? catRows.error.code : `${catRows.data.length} row(s) readable`);

  // ---- Supplier pages: language -------------------------------------------------------------------------------------------------
  const en = await where('/supplier-login', null), zh = await where('/supplier-login', null, { Cookie: 'rivix_locale=zh-CN' }), cn = await where('/supplier-login', null, { 'x-rivix-test-geo': 'CN' });
  ok('supplier sign-in: English by default', en.status === 200 && en.html.includes('Supplier sign-in') && en.html.includes('lang="en-CA"'));
  ok('supplier sign-in: Chinese when chosen (lang zh-CN)', zh.html.includes('供应商登录') && zh.html.includes('lang="zh-CN"'));
  ok('supplier sign-in: Chinese from a location in China (no choice saved)', cn.html.includes('供应商登录'));
  const fr = await where('/supplier-login', null, { Cookie: 'rivix_locale=fr-CA' });
  ok('supplier sign-in: a French choice falls back to English (the supplier side offers English and Chinese)', fr.html.includes('Supplier sign-in'));
  const join = await where('/supplier-join', null);
  ok('invite page: opens, and its HTML holds no code (the code lives after "#", which the server never receives)', join.status === 200 && join.html.includes('Create your supplier login'));

  // ---- Headless Chrome ------------------------------------------------------------------------------------------------------------
  if (!fs.existsSync(CHROME)) { ok('Google Chrome is installed (set CHROME_PATH otherwise)', false, CHROME); throw new Error('no Chrome'); }
  profile = fs.mkdtempSync(path.join(process.env.CHROME_PROFILE_ROOT || os.tmpdir(), 'zz-chrome-profile-'));
  chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic',
    '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--disable-domain-reliability', '--no-pings', '--lang=en-CA',
    '--proxy-server=http://127.0.0.1:9', `--proxy-bypass-list=localhost;127.0.0.1;${DB_HOST}`, 'about:blank'], { stdio: 'ignore' });
  let port = null;
  for (let i = 0; i < 150 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* not yet */ } }
  ok('headless Chrome started with a throwaway profile', !!port);
  const cdp = new CDP((await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((p) => p.type === 'page').webSocketDebuggerUrl);
  await cdp.open();
  let errors = [], refused = [], outside = [], requests = [];
  cdp.on.push((m) => {
    if (m.method === 'Network.requestWillBeSent') { requests.push({ url: m.params.request.url, method: m.params.request.method, body: m.params.request.postData ?? '' }); if (/^https?:/.test(m.params.request.url) && !ALLOWED.has(new URL(m.params.request.url).host)) outside.push(m.params.request.url); }
    if (m.method === 'Network.responseReceived' && /\/api\//.test(m.params.response.url) && m.params.response.status >= 400) refused.push(`${m.params.response.status} ${m.params.response.url}`);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description?.split('\n')[0] ?? m.params.exceptionDetails?.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(`console: ${(m.params.args ?? []).map((x) => x.value ?? x.description ?? '').join(' ').slice(0, 160)}`);
  });
  await cdp.send('Network.enable'); await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  const waitFor = async (expr, ms = 10000) => { for (let i = 0; i < ms / 250; i++) { if (await cdp.eval(expr)) return true; await sleep(250); } return false; };
  const visit = async (url, jar = null, locale = null, wait = 3000) => {
    await cdp.send('Page.navigate', { url: 'about:blank' }); await sleep(250);
    await cdp.send('Network.clearBrowserCookies');
    for (const [k, v] of jar ?? []) await cdp.send('Network.setCookie', { name: k, value: v, domain: 'localhost', path: '/' });
    if (locale) await cdp.send('Network.setCookie', { name: 'rivix_locale', value: locale, domain: 'localhost', path: '/' });
    errors = []; refused = []; outside = []; requests = [];
    await cdp.send('Page.navigate', { url: BASE + url });
    await sleep(Math.min(wait, 1500));
    await waitFor(`!/Loading…|加载中…|Checking your invitation|正在核对/.test(document.body.innerText)`, 12000); // the remote test database takes ~1–2 s a call
    await sleep(500);
    return cdp.eval(`({ href: location.href, path: location.pathname, lang: document.querySelector('div[lang]')?.getAttribute('lang') ?? document.documentElement.lang, text: document.body.innerText })`);
  };
  const clean = (name) => ok(`${name}: no page or console error, no refused or outside request`, !errors.length && !refused.length && !outside.length, [...errors, ...refused, ...outside].slice(0, 3).join(' | '));
  const setVal = (sel, v) => cdp.eval(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; const p = e.tagName === 'SELECT' ? HTMLSelectElement.prototype : e.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(p, 'value').set.call(e, ${JSON.stringify(v)}); e.dispatchEvent(new Event(e.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
  const click = (text) => cdp.eval(`(() => { const b = [...document.querySelectorAll('button')].find((x) => x.innerText.trim() === ${JSON.stringify(text)}); if (!b) return false; b.click(); return true; })()`);

  // The invite page.
  const invEmail = h.email('inv');
  const inv = await call('POST', '/api/admin/supplier-invites', A1.cookie, { supplier_id: sup.id, email: invEmail });
  const token = new URL(inv.j.link).hash.slice(1);
  let d = await visit(`/supplier-join#${token}`);
  const inUrls = requests.filter((r) => r.url.includes(token));
  const inBody = requests.filter((r) => r.method === 'POST' && r.url.endsWith('/api/supplier/invite') && r.body.includes(token));
  ok('invite page (Chrome): the code is sent only in a POST body, never in any request URL', inUrls.length === 0 && inBody.length === 1, `${inUrls.length} in URLs, ${inBody.length} in bodies`);
  ok('invite page (Chrome): the code is cleared from the address bar, and the invitation shows its email', !d.href.includes(token) && !d.href.includes('#') && (await cdp.eval(`document.querySelector('input[readonly]')?.value`)) === invEmail, `${d.href} ${d.text.replace(/\s+/g, ' ').slice(0, 220)}`);
  await setVal('input[type="password"]', 'Zz-sh-page-pass-123');
  await click('Create my login'); await waitFor(`document.body.innerText.includes('RIVIX will approve it')`);
  d = await cdp.eval(`({ text: document.body.innerText })`);
  const { data: { users: all } } = await a.auth.admin.listUsers({ perPage: 1000 });
  const joined = all.find((u) => u.email === invEmail);
  ok('invite page (Chrome): the login is created through the page, pending approval', d.text.includes('RIVIX will approve it') && (await a.from('supplier_users').select('status').eq('user_id', joined?.id).maybeSingle()).data?.status === 'pending');
  clean('invite page');

  // The two-step page for a supplier without an authenticator.
  const fresh = await h.supplierLogin('fresh', sup, adm);
  const Fpw = await h.supplierSignIn(fresh.email, { two: false });
  d = await visit('/supplier-mfa', Fpw.jar, null, 4000);
  ok('two-step page (Chrome): set-up names Microsoft Authenticator, Authy or any TOTP app, and the Google Authenticator note', d.text.includes('Microsoft Authenticator') && d.text.includes('Authy') && d.text.includes('TOTP') && d.text.includes('Google Authenticator may not be available in China'));
  d = await visit('/supplier-mfa', Fpw.jar, 'zh-CN', 4000);
  ok('two-step page (Chrome): the same in Chinese', d.text.includes('设置两步登录') && d.text.includes('Microsoft Authenticator') && d.lang === 'zh-CN');

  // The NDA gate, then the RFQ list in Chinese, then a bid through the RFQ page.
  await h.publishNda(adm);
  d = await visit('/supplier', S.jar);
  ok('supplier home (Chrome): before the NDA is accepted, only the gate shows', d.text.includes('Before you can see any RFQ') && !d.text.includes('Requests for quotation'));
  clean('supplier home with the NDA gate');
  d = await visit('/supplier/nda', S.jar);
  // 2026-11-30: the full acceptance form (both names, both ticks, then "I Accept").
  await setVal('[data-testid="nda-company"]', 'ZZ SH Test Supplier'); await setVal('[data-testid="nda-representative"]', 'ZZ Test Representative');
  await cdp.eval(`(() => { document.querySelector('[data-testid="nda-agree"]').click(); document.querySelector('[data-testid="nda-authority"]').click(); return true; })()`); await sleep(300);
  await click('I Accept'); await waitFor(`location.pathname === '/supplier' && !/Loading…/.test(document.body.innerText)`);
  const { data: accRows } = await a.from('nda_acceptances').select('language_shown').eq('user_id', su.id);
  ok('NDA page (Chrome): accepted through the page, the language shown recorded', accRows?.length === 1 && accRows[0].language_shown === 'en-CA');
  const r = await h.rfq(A1.cookie, { title: `ZZ SH Work glove ${h.t}`, quantity: 500, unit: 'pair' });
  await h.openRfq(A1.cookie, r.id, [sup.id]);
  d = await visit('/supplier', S.jar, 'zh-CN');
  ok('supplier home (Chrome): the RFQ list in Chinese, with the neutral number and "open for bids"', d.lang === 'zh-CN' && d.text.includes(r.number) && d.text.includes('接受报价中') && d.text.includes('询价单'), `${d.lang} ${d.text.replace(/\s+/g, ' ').slice(0, 220)}`);
  clean('supplier home in Chinese');
  d = await visit(`/supplier/rfqs/${r.id}`, S.jar);
  ok('RFQ page (Chrome): the bid form, with the note that RIVIX calculates landed cost', d.text.includes('Your bid') && d.text.includes('RIVIX calculates landed cost'), d.text.replace(/\s+/g, ' ').slice(0, 220));
  await setVal('input[name="unit_price"]', '4.85'); await setVal('input[name="named_place"]', 'Qingdao'); await setVal('input[name="production_lead_days"]', '25');
  await setVal('input[name="valid_until"]', new Date(Date.now() + 30 * 86_400_000).toISOString().slice(0, 10));
  await click('Submit bid'); await waitFor(`document.body.innerText.includes('Bid submitted')`);
  d = await cdp.eval(`({ text: document.body.innerText })`);
  const { data: revs } = await a.from('bid_revisions').select('unit_price, named_place, bid:bids!inner(rfq_id)').eq('bid.rfq_id', r.id);
  ok('RFQ page (Chrome): a bid submitted through the page is revision 1', d.text.includes('Bid submitted (revision 1)') && revs?.length === 1 && Number(revs[0].unit_price) === 4.85);
  clean('RFQ page and bid');

  // The admin Sourcing pages.
  for (const [url, text] of [['/admin/sourcing/rfqs', 'New RFQ'], [`/admin/sourcing/rfqs/${r.id}`, r.number], ['/admin/sourcing/supplier-access', 'Invite a supplier login'], ['/admin/sourcing/nda', 'New NDA text'], ['/admin/sourcing/sourcing-settings', 'Second approval for awards']]) {
    d = await visit(url, A1.jar, null, 3500);
    ok(`admin page (Chrome) ${url}: opens and shows "${text}"`, d.path === url && d.text.includes(text), d.path);
    clean(`admin page ${url}`);
  }
  const { data: req } = await a.from('order_requests').insert({ customer_id: cust.row.id, kind: 'quote', items: [{ product_name: `ZZ SH Rain jacket ${h.t}`, sizes: [{ size: 'L', qty: 30 }], branding: null }], note: 'ZZ SH', created_by: cust.user.id }).select('id').single();
  h.ids.requests.push(req.id);
  d = await visit('/admin/requests', A1.jar, null, 3500);
  const btn = await cdp.eval(`(() => { const card = document.getElementById(${JSON.stringify(req.id)}); const b = card?.querySelector('[data-testid="create-rfq"]'); if (!b) return false; b.click(); return true; })()`);
  await waitFor(`/^\\/admin\\/sourcing\\/rfqs\\/[0-9a-f-]{36}$/.test(location.pathname) && document.body.innerText.includes('Request (draft')`, 15000);
  d = await cdp.eval(`({ path: location.pathname, text: document.body.innerText })`);
  const made = d.path.split('/').pop();
  if (/^[0-9a-f-]{36}$/.test(made)) h.ids.rfqs.push(made);
  ok('admin requests board (Chrome): "Create RFQ" on a request item opens the new draft RFQ', btn && /^\/admin\/sourcing\/rfqs\/[0-9a-f-]{36}$/.test(d.path) && d.text.includes(`ZZ SH Rain jacket ${h.t}`) && d.text.includes('draft'), `${d.path} ${d.text.replace(/\s+/g, ' ').slice(0, 160)}`);
  ok('admin requests board: reps do not get the button (admin only)', !(await where('/rep/requests', Rp.cookie)).html.includes('create-rfq'));
} catch (e) {
  ok('the supplier-hub-pages test ran to the end', false, e instanceof Error ? e.stack?.split('\n').slice(0, 3).join(' | ') : String(e));
} finally {
  try { if (chrome) chrome.kill('SIGKILL'); } catch { /* already gone */ }
  await sleep(500);
  if (profile) try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* Chrome still closing: the OS clears its temp folder */ }
  await h.cleanup();
}
