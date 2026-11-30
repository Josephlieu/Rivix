// e2e-time-limit: 10 min
// "Reset two-step" for a supplier login (2026-11-30, approved). Proves:
//   - offline: the notice email in English and Chinese (saved language; anything else is English) is a NOTICE only: no
//     link, no button, no code; the new keys exist in both languages with the same placeholders and are "needs review";
//     the email wording is server-only (never sent to a browser);
//   - live on the TEST project: refused without a valid reason, for a visitor, a rep, a customer, a password-only admin,
//     a supplier (on another login and on their own), an admin on their own login, a staff login and an unknown id, and
//     nothing changes; a reset removes the authenticator, ends the supplier's session, writes ONE audit row (who, which
//     login, when, the reason), alerts every admin, and forces the supplier to set up two-step again (password sign-in
//     only reaches "two-step required"; /supplier-mfa shows the set-up and the reset notice, in English and Chinese);
//     setting up a new authenticator lets them in again; a login with nothing to reset gets 409; the rate limits
//     (5 per admin per hour, 3 per login per 24 hours) refuse with 429;
//   - in headless Chrome: the admin's dialog shows the identity reminder, needs a reason, and resets.
// Test project only (zz-shm logins, removed at the end; audit rows stay, by design). Needs the server on port 10001.
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { setTimeout as sleep } from 'timers/promises';
import { hub, ok, BASE } from './supplier-hub-lib.mjs';

const EM = await import('../../src/lib/supplier-hub/emails.ts');
const D = await import('../../src/i18n/dictionaries.ts');
const RV = await import('../../src/i18n/review.ts');
const LIMITS = (await import('../../src/lib/supplier-hub/constants.ts')).RATE_LIMITS;
const read = (f) => fs.readFileSync(f, 'utf8');
const flat = (d, p = '', o = {}) => { for (const [k, v] of Object.entries(d)) { if (typeof v === 'string') o[p + k] = v; else flat(v, `${p}${k}.`, o); } return o; };

// =====================================================================================================================
// Offline
// =====================================================================================================================
const at = new Date('2026-11-30T18:05:00Z');
const mails = Object.fromEntries(['en-CA', 'zh-CN', 'fr-CA', null].map((l) => [String(l), EM.supplierMfaResetEmail({ to: 'zz-shm@example.com', locale: l, at })]));
ok('email: English for an English login (subject, text, lang="en")', mails['en-CA'].locale === 'en-CA' && /two-step sign-in was reset/.test(mails['en-CA'].subject) && mails['en-CA'].text.includes('You have been signed out everywhere') && mails['en-CA'].html.includes('lang="en"'));
ok('email: Chinese for a login that saved 简体中文 (subject, text, lang="zh")', mails['zh-CN'].locale === 'zh-CN' && mails['zh-CN'].subject.includes('两步登录已被重置') && mails['zh-CN'].text.includes('重新设置身份验证器应用') && mails['zh-CN'].html.includes('lang="zh"'));
ok('email: any other saved language (French) or none gets English (the supplier side offers English and Chinese)', mails['fr-CA'].locale === 'en-CA' && mails['null'].locale === 'en-CA' && mails['fr-CA'].subject === mails['en-CA'].subject);
ok('email: the reset date is in the text', mails['en-CA'].text.includes('2026') && mails['zh-CN'].text.includes('2026'));
const actionable = Object.values(mails).flatMap((m) => [
  ...(/https?:\/\/|www\./i.test(m.text + m.html) ? ['a web address'] : []),
  ...(/<a\s/i.test(m.html) ? ['a link'] : []),
  ...(/\b\d{6}\b/.test(m.text + m.html.replace(/#[0-9a-f]{6}\b/gi, '')) ? ['a 6-digit code'] : []),
  ...(/otpauth|token|secret/i.test(m.text + m.html) ? ['a secret'] : []),
]);
ok('email: a notice only, in both languages: no web address, no link or button, no code, no secret', actionable.length === 0, actionable.join(', '));
ok('email: it says it is a notice with nothing to click or reply to, and warns that RIVIX never asks for a code', mails['en-CA'].text.includes('There is nothing to click') && mails['en-CA'].text.includes('never ask you for a code') && mails['zh-CN'].text.includes('无需点击'));

const en = flat(JSON.parse(read('src/i18n/messages/en-CA.json'))), zh = flat(JSON.parse(read('src/i18n/messages/zh-CN.json')));
const zhRev = JSON.parse(read('src/i18n/messages/zh-CN.review.json')).keys;
const NEW = ['supplier.mfa.resetNotice', ...Object.keys(en).filter((k) => k.startsWith('supplierEmail.mfaReset.'))];
const ph = (s) => [...s.matchAll(/\{(\w+)(?:,\s*plural)?/g)].map((m) => m[1]).sort().join(',');
ok(`i18n: the ${NEW.length} new keys exist in English and Chinese with the same placeholders`, NEW.length === 7 && NEW.every((k) => en[k] && zh[k] && ph(en[k]) === ph(zh[k])));
ok('i18n: the Chinese ones are AI drafts marked "needs review"', NEW.every((k) => zhRev[k]?.status === 'needs_review' && /AI draft/.test(zhRev[k]?.by)));
const zhCheck = RV.checkLocale('zh-CN', { keys: zhRev });
ok('i18n: Chinese is complete for the supplier side (supplierEmail is required; nothing missing, no placeholder mismatch)', RV.REQUIRED_NAMESPACES['zh-CN'].includes('supplierEmail') && !zhCheck.missing.length && !zhCheck.placeholderMismatch.length && !zhCheck.noReview.length);
const browserZh = D.clientMessagesFor('zh-CN'), browserEn = D.clientMessagesFor('en-CA');
ok('i18n: the email wording is server-only (never in what a page sends to the browser); the page notice is', !Object.keys(browserZh).some((k) => k.startsWith('supplierEmail.')) && !Object.keys(browserEn).some((k) => k.startsWith('supplierEmail.')) && !!browserZh['supplier.mfa.resetNotice']);
const routeSrc = read('src/app/api/admin/supplier-users/[userId]/reset-mfa/route.ts');
ok('route: limits are the approved ones (5 per admin per hour, 3 per login per 24 hours), counted from the audit log', LIMITS.mfaResetAdmin.count === 5 && LIMITS.mfaResetAdmin.minutes === 60 && LIMITS.mfaResetLogin.count === 3 && LIMITS.mfaResetLogin.minutes === 1440 && /from\('audit_log'\)/.test(routeSrc) && /supplier_user\.mfa_reset/.test(routeSrc));

// =====================================================================================================================
// Live, on the test project
// =====================================================================================================================
const h = hub('m');
const { a, call } = h;
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const DB_HOST = new URL(h.U).host;
const ALLOWED = new Set([new URL(BASE).host, DB_HOST]);
const Z = '00000000-0000-4000-8000-000000000000';
const REASON = 'Lost phone; confirmed by a call to the known contact number.';
const factorsOf = async (id) => ((await a.auth.admin.mfa.listFactors({ userId: id })).data?.factors ?? []).length;
const resetRows = async (id) => (await h.auditRows('supplier_user.mfa_reset', id));
/** reason: the text sent; NO_REASON sends a body without one. */
const NO_REASON = Symbol('no reason');
const reset = (cookie, id, reason = REASON) => call('POST', `/api/admin/supplier-users/${id}/reset-mfa`, cookie, reason === NO_REASON ? {} : { reason });
const me = (cookie) => call('GET', '/api/supplier/me', cookie);

class CDP {
  constructor(url) { this.ws = new WebSocket(url); this.n = 0; this.wait = new Map(); this.on = []; this.ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.id) { const w = this.wait.get(m.id); this.wait.delete(m.id); if (w) (m.error ? w.no(new Error(m.error.message)) : w.yes(m.result)); } else this.on.forEach((f) => f(m)); }; }
  open() { return new Promise((yes, no) => { this.ws.onopen = yes; this.ws.onerror = no; }); }
  send(method, params = {}) { const id = ++this.n; this.ws.send(JSON.stringify({ id, method, params })); return new Promise((yes, no) => this.wait.set(id, { yes, no })); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.value; }
}
let chrome = null, profile = null;
try {
  const admA = await h.mk('adminA', { role: 'admin' }), admB = await h.mk('adminB', { role: 'admin' }), admC = await h.mk('adminC', { role: 'admin' });
  const A = await h.signIn(admA.email), B = await h.signIn(admB.email);
  await h.signIn(admC.email); const Cpw = await h.signIn(admC.email, { two: false }); // C has an authenticator, this session only a password
  const ru = await h.mk('rep', { role: 'rep' }); await h.repRow(ru);
  const cust = await h.customer(null);
  const Rp = await h.signIn(ru.email, { two: false }), Cu = await h.signIn(cust.user.email, { two: false });
  const sup = await h.supplier(A.cookie, 'Reset Works');
  const l1 = await h.supplierLogin('s1', sup, admA), l2 = await h.supplierLogin('s2', sup, admA), l3 = await h.supplierLogin('s3', sup, admA);
  const S1 = await h.supplierSignIn(l1.email), S3 = await h.supplierSignIn(l3.email);
  await h.supplierSignIn(l2.email);
  await a.from('user_preferences').upsert({ user_id: l2.id, locale: 'zh-CN' }); // l2 saved 简体中文
  ok('setup: the supplier is in (aal2) and has one authenticator', (await me(S1.cookie)).status === 200 && (await factorsOf(l1.id)) === 1);

  // ---- Refusals: nothing changes ------------------------------------------------------------------------------------
  const noReason = await reset(A.cookie, l1.id, NO_REASON), short = await reset(A.cookie, l1.id, 'lost it  '), long = await reset(A.cookie, l1.id, 'x'.repeat(501)), ctrl = await reset(A.cookie, l1.id, 'Lost phone\u0007 confirmed by call');
  ok('reason required: none, under 10 characters, over 500 and control characters are refused (400)', [noReason, short, long, ctrl].every((r) => r.status === 400), [noReason, short, long, ctrl].map((r) => r.status).join(' '));
  ok('reason required: the message asks for how the person was confirmed', /at least 10 characters/.test(noReason.j.error ?? ''));
  const who = [['a signed-out visitor', null], ['a rep', Rp.cookie], ['a customer', Cu.cookie], ['a supplier (another login)', S3.cookie], ['the supplier themselves', S1.cookie]];
  const asOthers = await Promise.all(who.map(([, ck]) => reset(ck, l1.id)));
  ok(`refused (401/403) for ${who.map((w) => w[0]).join(', ')}`, asOthers.every((r) => r.status === 401 || r.status === 403), asOthers.map((r) => r.status).join(' '));
  const pwOnly = await reset(Cpw.cookie, l1.id);
  ok('refused for an admin signed in with a password only (two-step required)', pwOnly.status === 401 && pwOnly.j.code === 'mfa_required', `${pwOnly.status} ${pwOnly.j.code}`);
  const own = await reset(A.cookie, admA.id);
  ok('an admin cannot reset their own login', own.status === 400 && /your own/.test(own.j.error ?? ''), `${own.status}`);
  const staff = await reset(A.cookie, admB.id), unknown = await reset(A.cookie, Z), badId = await reset(A.cookie, 'not-an-id');
  ok('a staff login (another admin), an unknown id and a bad id are "Login not found." (404)', [staff, unknown, badId].every((r) => r.status === 404), [staff, unknown, badId].map((r) => r.status).join(' '));
  ok('after every refusal: the supplier still has the authenticator, is still signed in, the other admin\'s authenticator is untouched, and no audit row', (await factorsOf(l1.id)) === 1 && (await me(S1.cookie)).status === 200 && (await factorsOf(admB.id)) >= 1 && (await resetRows(l1.id)).length === 0);

  // ---- The reset ----------------------------------------------------------------------------------------------------
  const before = Date.now();
  const r1 = await reset(A.cookie, l1.id);
  ok('reset: 200, one authenticator removed, signed out, notice email (dry run), in English', r1.status === 200 && r1.j.removed === 1 && r1.j.signedOut === true && r1.j.email === 'dry_run' && r1.j.emailLanguage === 'en-CA' && !r1.j.auditWarning, `${r1.status} ${r1.text.slice(0, 160)}`);
  ok('reset: the login has no authenticator left', (await factorsOf(l1.id)) === 0);
  const old = await me(S1.cookie);
  ok('reset: the supplier\'s existing session is refused (signed out everywhere)', old.status === 401, `${old.status} ${old.j.code}`);
  const rows = await resetRows(l1.id);
  const row = rows[0] ?? {};
  ok('audit: exactly one supplier_user.mfa_reset row for that login', rows.length === 1, `${rows.length}`);
  ok('audit: who (admin A: id, role, email), which login (id, email, supplier code), the reason in the note, the outcome', row.actor_user_id === admA.id && row.actor_role === 'admin' && row.actor_email === admA.email && row.record_id === l1.id && row.before?.login_email === l1.email && row.before?.supplier_code === sup.code && row.before?.authenticators === 1 && row.after?.authenticators === 0 && row.after?.signed_out === true && row.note === REASON && row.route === 'POST /api/admin/supplier-users/[userId]/reset-mfa');
  const { data: whenRow } = await a.from('audit_log').select('at').eq('action', 'supplier_user.mfa_reset').eq('record_id', l1.id).single();
  ok('audit: when (the database\'s time, during the request)', Math.abs(Date.parse(whenRow.at) - before) < 120_000);
  const meta = (await a.auth.admin.getUserById(l1.id)).data.user.app_metadata;
  ok('reset: the reset time is kept for the two-step page; the login is still a supplier', meta.role === 'supplier' && Math.abs(Date.parse(meta.mfa_reset_at) - before) < 120_000);
  const { data: alerts } = await a.from('notifications').select('recipient_user_id, title, body, link').eq('kind', 'supplier_mfa_reset').in('recipient_user_id', [admA.id, admB.id]);
  ok('reset: every admin gets an in-app alert naming the login, who did it and the reason (in English)', [admA.id, admB.id].every((id) => alerts?.some((n) => n.recipient_user_id === id && n.title.includes(l1.email) && n.body.includes(admA.email) && n.body.includes(REASON))));
  const S1pw = await h.supplierSignIn(l1.email, { two: false });
  const again = await me(S1pw.cookie);
  const { data: lvl } = await S1pw.sb.auth.mfa.getAuthenticatorAssuranceLevel();
  ok('forced to set up again: a password sign-in reaches only "two-step required" (no authenticator to use)', again.status === 401 && again.j.code === 'two_step_required' && lvl?.currentLevel === 'aal1' && lvl?.nextLevel === 'aal1', `${again.status} ${again.j.code} ${lvl?.currentLevel}/${lvl?.nextLevel}`);
  const page = await fetch(BASE + '/supplier', { headers: { Cookie: S1pw.cookie }, redirect: 'manual' });
  ok('forced to set up again: the supplier pages send them to /supplier-mfa', page.status >= 300 && page.status < 400 && new URL(page.headers.get('location'), BASE).pathname === '/supplier-mfa');
  const nothing = await reset(A.cookie, l1.id);
  ok('a login with nothing to reset gets 409, and no second audit row', nothing.status === 409 && (await resetRows(l1.id)).length === 1, `${nothing.status}`);

  // ---- Headless Chrome: the supplier's set-up page, then the admin's dialog -----------------------------------------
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
  let errors = [], outside = [];
  cdp.on.push((m) => {
    if (m.method === 'Network.requestWillBeSent' && /^https?:/.test(m.params.request.url) && !ALLOWED.has(new URL(m.params.request.url).host)) outside.push(m.params.request.url);
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description?.split('\n')[0] ?? m.params.exceptionDetails?.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(`console: ${(m.params.args ?? []).map((x) => x.value ?? x.description ?? '').join(' ').slice(0, 160)}`);
  });
  await cdp.send('Network.enable'); await cdp.send('Runtime.enable'); await cdp.send('Page.enable');
  const waitFor = async (expr, ms = 12000) => { for (let i = 0; i < ms / 250; i++) { if (await cdp.eval(expr)) return true; await sleep(250); } return false; };
  const visit = async (url, jar, locale = null) => {
    await cdp.send('Page.navigate', { url: 'about:blank' }); await sleep(250);
    await cdp.send('Network.clearBrowserCookies');
    for (const [k, v] of jar ?? []) await cdp.send('Network.setCookie', { name: k, value: v, domain: 'localhost', path: '/' });
    if (locale) await cdp.send('Network.setCookie', { name: 'rivix_locale', value: locale, domain: 'localhost', path: '/' });
    errors = []; outside = [];
    await cdp.send('Page.navigate', { url: BASE + url });
    await sleep(1500);
    await waitFor(`!/Loading…|加载中…/.test(document.body.innerText)`);
    await sleep(500);
    return cdp.eval(`({ path: location.pathname, text: document.body.innerText, notice: document.querySelector('[data-testid=mfa-reset-notice]')?.innerText ?? null })`);
  };
  const clean = (name) => ok(`${name}: no page or console error, no outside request`, !errors.length && !outside.length, [...errors, ...outside].slice(0, 3).join(' | '));

  let d = await visit('/supplier-mfa', S1pw.jar);
  ok('supplier page: /supplier-mfa shows the set-up (a new authenticator) and the reset notice, in English', d.path === '/supplier-mfa' && /Set up two-step sign-in/.test(d.text) && /RIVIX reset your two-step sign-in on .*2026/.test(d.notice ?? ''), (d.notice ?? d.text).slice(0, 160));
  clean('supplier page (English)');
  d = await visit('/supplier-mfa', S1pw.jar, 'zh-CN');
  ok('supplier page: the same in Chinese (设置两步登录 and the reset notice)', /RIVIX 已于 .*重置您的两步登录/.test(d.notice ?? ''), (d.notice ?? d.text).slice(0, 160));
  clean('supplier page (Chinese)');
  // The page above started a new (unverified) authenticator, as the app would; a never-reset login shows no notice.
  const S3pw = await h.supplierSignIn(l3.email, { two: false });
  await a.auth.admin.mfa.deleteFactor({ id: (await a.auth.admin.mfa.listFactors({ userId: l3.id })).data.factors[0].id, userId: l3.id }); // l3 never reset: no reset time
  d = await visit('/supplier-mfa', S3pw.jar);
  ok('supplier page: a login that was never reset sees the set-up without the reset notice', /Set up two-step sign-in/.test(d.text) && d.notice === null);
  const S1new = await h.supplierSignIn(l1.email);
  ok('set up again: with a new authenticator the supplier is back in (aal2)', (await me(S1new.cookie)).status === 200);

  // The admin's dialog: the identity reminder, the reason, the reset (of l2, which saved 简体中文).
  d = await visit('/admin/sourcing/supplier-access', A.jar);
  await waitFor(`document.querySelectorAll('[data-testid=supplier-user-row]').length > 0`);
  const opened = await cdp.eval(`(() => { const row = [...document.querySelectorAll('[data-testid=supplier-user-row]')].find((r) => r.innerText.includes(${JSON.stringify(l2.email)})); const b = row && [...row.querySelectorAll('button')].find((x) => x.innerText.trim() === 'Reset two-step'); if (!b) return false; b.click(); return true; })()`);
  await waitFor(`!!document.querySelector('[data-testid=reset-two-step]')`);
  const dlg = await cdp.eval(`(() => { const d = document.querySelector('[data-testid=reset-two-step]'); const go = [...d.querySelectorAll('button')].find((x) => x.innerText.trim() === 'Reset two-step'); return { text: d.innerText, reminder: d.querySelector('[data-testid=reset-identity-reminder]')?.innerText ?? '', disabled: go.disabled }; })()`);
  ok('admin page: "Reset two-step" opens a dialog naming the login, with the reminder to confirm identity outside the portal (call or WhatsApp the known contact)', opened && dlg.text.includes(l2.email) && /outside the portal/.test(dlg.reminder) && /call or WhatsApp the contact you already know/.test(dlg.reminder), dlg.reminder.slice(0, 120));
  ok('admin page: the reset button stays off until a reason is given', dlg.disabled === true);
  await cdp.eval(`(() => { const e = document.querySelector('[data-testid=reset-reason]'); Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value').set.call(e, ${JSON.stringify(REASON)}); e.dispatchEvent(new Event('input', { bubbles: true })); return true; })()`);
  await sleep(300);
  await cdp.eval(`[...document.querySelector('[data-testid=reset-two-step]').querySelectorAll('button')].find((x) => x.innerText.trim() === 'Reset two-step').click()`);
  const done = await waitFor(`!!document.querySelector('[data-testid=reset-notice]')`);
  const shown = await cdp.eval(`document.querySelector('[data-testid=reset-notice]')?.innerText ?? ''`);
  ok('admin page: after the reason, the reset is done and the page says they must set it up again', done && shown.includes(l2.email) && /set it up again at their next sign-in/.test(shown), shown.slice(0, 160));
  clean('admin page');
  const l2rows = await resetRows(l2.id);
  ok('admin page: the reset of l2 wrote one audit row with the reason; l2 has no authenticator left', l2rows.length === 1 && l2rows[0].note === REASON && (await factorsOf(l2.id)) === 0);
  const { data: l2alert } = await a.from('notifications').select('id').eq('kind', 'supplier_mfa_reset').eq('recipient_user_id', admB.id).ilike('title', `%${l2.email}%`);
  ok('admin page: that reset alerted the other admin too', (l2alert?.length ?? 0) === 1);

  // ---- Rate limits (counted from the audit log): admin A has 2 resets so far, l1 has 1, l2 has 1 --------------------
  for (let i = 0; i < 2; i++) { await h.supplierSignIn(l1.email); const r = await reset(A.cookie, l1.id); if (r.status !== 200) throw new Error(`reset l1 #${i + 2}: ${r.status} ${r.text}`); }
  await h.supplierSignIn(l1.email);
  const perLogin = await reset(B.cookie, l1.id);
  ok('rate limit: a 4th reset of the same login within 24 hours is refused (429), even by another admin; nothing changes', perLogin.status === 429 && /3 times in the last 24 hours/.test(perLogin.j.error ?? '') && (await factorsOf(l1.id)) === 1 && (await resetRows(l1.id)).length === 3, `${perLogin.status} ${perLogin.j.error}`);
  await h.supplierSignIn(l2.email);
  const r2 = await reset(A.cookie, l2.id); // admin A's 5th
  ok('the language of the notice email follows the login\'s saved language (l2 saved 简体中文)', r2.status === 200 && r2.j.emailLanguage === 'zh-CN', `${r2.status} ${r2.j.emailLanguage}`);
  await h.supplierSignIn(l2.email);
  const perAdmin = await reset(A.cookie, l2.id);
  ok('rate limit: an admin\'s 6th reset within the hour is refused (429); nothing changes', perAdmin.status === 429 && /5 per admin per hour/.test(perAdmin.j.error ?? '') && (await factorsOf(l2.id)) === 1 && (await resetRows(l2.id)).length === 2, `${perAdmin.status} ${perAdmin.j.error}`);
  const byB = await reset(B.cookie, l2.id);
  ok('rate limit: it is per admin: another admin can still reset that login (its 3rd)', byB.status === 200 && (await resetRows(l2.id)).length === 3, `${byB.status}`);
  ok('audit: one row per reset, never more (A: 5, B: 1)', (await h.auditRows('supplier_user.mfa_reset')).filter((x) => [l1.id, l2.id, l3.id].includes(x.record_id)).length === 6);
} catch (e) {
  ok('the test ran to the end', false, e?.message ?? String(e));
} finally {
  try { if (chrome) chrome.kill('SIGKILL'); } catch { /* already gone */ }
  await sleep(500);
  if (profile) try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch { /* Chrome still closing */ }
  await h.cleanup();
}
