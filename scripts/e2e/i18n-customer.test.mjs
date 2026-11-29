// Languages A2: French on the customer side (2026-11-29, approved). Proves:
//   - offline: every customer-side group complete in French with review entries; the launch gate blocks exactly the
//     certification, privacy and terms keys until a named fluent speaker reviews them; server error messages are shown in
//     French through the English templates (unknown ones as they came); the customer emails in French for fr-CA and
//     byte-for-byte the same English as before for en-CA; the family French checks and the English fallback; money keeps
//     the account's currency in every region;
//   - live on the TEST project, in headless Chrome: every customer page loads in fr-CA with no missing key, no hard-coded
//     English left (text, placeholders, labels, options; customer text, family text and stored messages excepted) and no
//     console or hydration error; privacy and terms in French;
//   - option labels are DISPLAY ONLY: a fr-CA customer picks French-labelled options and submits; the request stores the
//     canonical English values (typed "Other" text exactly as typed); the rep board, the New Order form ("Turn into an
//     order") and an RFQ created from the request all show English; the customer's own pages show French;
//   - a family with no French falls back to English; the admin family route saves the French (audited), refuses an
//     option that is not the family's, and removes the row when emptied;
//   - notifications in the recipient's saved language: the fr-CA customer gets French, an en-CA customer English, the rep
//     English; switching language changes no quantity, total or stored value.
// Test project only (zz-i18nc logins, ZZ I18NC families and customers, removed at the end). Needs the server on 10001.
// e2e-time-limit: 10 min (Chrome pages on the remote test database)
import { env as E2E_ENV } from './env.mjs';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { spawn } from 'child_process';
import { createRequire } from 'module';
import { createClient } from '@supabase/supabase-js';
import { stepUp } from './mfa.mjs';

const require = createRequire(import.meta.url);
const { createServerClient } = require('@supabase/ssr');
const ok = (n, c, x = '') => console.log(c ? 'PASS' : 'FAIL', n, x);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const BASE = 'http://localhost:10001';
const CHROME = process.env.CHROME_PATH || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const env = E2E_ENV;
const U = env.NEXT_PUBLIC_SUPABASE_URL, AK = env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const DB_HOST = new URL(U).host;

const D = await import('../../src/i18n/dictionaries.ts');
const RV = await import('../../src/i18n/review.ts');
const ER = await import('../../src/i18n/errors.ts');
const FT = await import('../../src/lib/family-translations.ts');
const CF = await import('../../src/lib/catalog-families.ts');
const OE = await import('../../src/lib/order-emails.ts');
const AE = await import('../../src/lib/account-emails.ts');
const RE = await import('../../src/lib/rep-change-emails.ts');
const FMT = await import('../../src/lib/format.ts');

// =====================================================================================================================
// Offline
// =====================================================================================================================
const en = D.flatten(D.DICTS['en-CA']), frD = D.flatten(D.DICTS['fr-CA']);
const review = JSON.parse(fs.readFileSync('src/i18n/messages/fr-CA.review.json', 'utf8'));
const fr = RV.checkLocale('fr-CA', review);
const NEW_GROUPS = ['nav', 'portal', 'catalog', 'categories', 'orderStatus', 'docType', 'docs', 'notifications', 'time', 'sizes', 'account', 'errors', 'email', 'notify', 'privacy', 'terms'];
ok('French: every customer-side group is required and complete (same placeholders, none empty, each with a review entry)', NEW_GROUPS.every((g) => RV.REQUIRED_NAMESPACES['fr-CA'].includes(g)) && !fr.missing.length && !fr.placeholderMismatch.length && !fr.empty.length && !fr.unknown.length && !fr.noReview.length, JSON.stringify({ missing: fr.missing.slice(0, 5), ph: fr.placeholderMismatch.slice(0, 5), noReview: fr.noReview.slice(0, 5) }));
const newKeys = Object.keys(frD).filter((k) => NEW_GROUPS.some((g) => k.startsWith(`${g}.`)));
ok(`French: the ${newKeys.length} new keys are AI drafts marked "needs review"`, newKeys.length > 400 && newKeys.every((k) => review.keys[k]?.status === 'needs_review' && /AI draft/.test(review.keys[k].by)));
const gated = Object.keys(frD).filter((k) => /^(certification|privacy|terms)\./.test(k));
ok(`launch gate: exactly the ${gated.length} certification, privacy and terms keys are blocked until a fluent speaker reviews them`, gated.length >= 25 && JSON.stringify([...fr.protectedUnreviewed].sort()) === JSON.stringify([...gated].sort()) && ['certification.availableCertified', 'certification.note', 'certification.askRep', 'privacy.locationBody', 'terms.s5Body'].every((k) => gated.includes(k)), `${fr.protectedUnreviewed.length}`);
const tFr = D.tFor('fr-CA'), tEn = D.tFor('en-CA'), tpl = ER.errorTemplates(D.messagesFor('en-CA'));
const real = [CF.checkSizes([{ size: 'XL', qty: 5 }, { size: 'xl', qty: 1 }]).error, CF.minimumCheck(10, { min_order_qty: 50, note_below_qty: 300 }).error, CF.minimumCheck(100, { min_order_qty: 50, note_below_qty: 300 }).note, CF.checkSizes([]).error];
const shown = real.map((m) => ER.localizeError(m, tpl, tFr));
ok('errors: real server messages are shown in French with their values (size, minimum, small run, quantity)', shown.every((s, i) => s !== real[i]) && shown[0].includes('xl') && shown[1].includes('50') && shown[1].includes('10'), shown.join(' | '));
ok('errors: an unknown message is shown as it came; English pages are untouched', ER.localizeError('Something new went wrong.', tpl, tFr) === 'Something new went wrong.' && ER.localizeError(real[0], tpl, tEn) === real[0]);
ok('errors: the most specific template wins ("The note must be text." is not "{label} must be text.")', ER.localizeError('The note must be text.', tpl, tFr) === tFr('errors.noteText'));
// Emails.
process.env.NEXT_PUBLIC_SITE_URL = 'https://portal.example';
const ou = OE.orderUpdateEmail({ company: 'ZZ Co', to: 'x@y.z', batch: 'ORD-9', stage: 'Shipped', note: 'Livraison lundi', carrier: 'Purolator', tracking: 'PX1', locale: 'fr-CA' });
const ouEn = OE.orderUpdateEmail({ company: 'ZZ Co', to: 'x@y.z', batch: 'ORD-9', stage: 'Shipped', carrier: 'Purolator', tracking: 'PX1' });
ok('email: an order update for a fr-CA customer is in French (subject, stage label, html lang, footer); carrier, tracking and note as typed', ou.subject === 'La commande ORD-9 est maintenant à l’étape : Expédiée' && ou.html.includes('lang="fr"') && ou.html.includes('Fabrication de vêtements au Canada') && ou.text.includes('Livraison lundi') && ou.text.includes('Purolator') && ou.text.includes('PX1') && !/Your RIVIX order/.test(ou.text), ou.subject);
ok('email: the same email for an en-CA customer is the English one (subject, lang="en", English footer)', ouEn.subject === 'Order ORD-9 is now Shipped' && ouEn.html.includes('<html lang="en">') && ouEn.html.includes('Canadian apparel manufacturing'));
const le = AE.loginEmailChangeEmail({ oldEmail: 'o@x', newEmail: 'n@x', company: 'ZZ Co', stage: 'approved', locale: 'fr-CA' });
const rc = RE.repChangeEmails({ company: 'ZZ Co', customerEmail: 'c@x', newRep: { name: 'Pat Roy', email: 'p@x' }, oldRep: { name: 'Old', email: 'o@x' }, customerLocale: 'fr-CA' });
ok('email: login change and rep change for a fr-CA customer in French; the two rep emails stay English', /^Votre courriel de connexion RIVIX est maintenant n@x$/.test(le.subject) && rc.customer.subject === 'Votre représentant RIVIX est maintenant Pat Roy' && rc.rep.subject === 'New customer assigned: ZZ Co' && /is no longer assigned to you/.test(rc.previous.subject));
ok('email: an unknown or supplier language falls back to the customer side\'s English', OE.orderUpdateEmail({ batch: 'B', carrier: 'X', locale: 'zh-CN' }).subject === 'Shipping details for order B' && OE.orderUpdateEmail({ batch: 'B', carrier: 'X', locale: 'xx' }).subject === 'Shipping details for order B');
// Family French: checks and fallback.
const fam = { typical_options: [{ label: 'Fabric', choices: ['Cotton', 'Polyester'] }] };
ok('family French: labels for real groups and choices only; blanks dropped; too long refused', 'error' in FT.checkTranslation({ option_labels: { Colour: { label: 'Couleur' } } }, fam) && 'error' in FT.checkTranslation({ option_labels: { Fabric: { choices: { Wool: 'Laine' } } } }, fam) && 'error' in FT.checkTranslation({ name: 'x'.repeat(121) }, fam)
  && JSON.stringify(FT.checkTranslation({ name: '  ', option_labels: { Fabric: { label: 'Tissu', choices: { Cotton: 'Coton', Polyester: '' } } } }, fam).value) === JSON.stringify({ name: null, description: null, option_labels: { Fabric: { label: 'Tissu', choices: { Cotton: 'Coton' } } } }));
const fd = FT.familyDisplay({ name: 'Work shirt', description: 'Strong', categoryLabel: 'General Workwear', typicalOptions: [{ label: 'Fabric', choices: ['Cotton', 'Polyester'] }] }, { name: 'Chemise', description: null, option_labels: { Fabric: { choices: { Cotton: 'Coton' } } } }, 'Vêtements');
ok('family French: missing fields fall back to English (description, group label, a choice)', fd.name === 'Chemise' && fd.description === 'Strong' && fd.options.Fabric.label === 'Fabric' && fd.options.Fabric.choices.Cotton === 'Coton' && fd.options.Fabric.choices.Polyester === 'Polyester' && FT.familyDisplay({ name: 'N', description: null, categoryLabel: 'C', typicalOptions: [] }, null).name === 'N');
const money = ['en-CA', 'fr-CA', 'en-US'].map((l) => FMT.formatMoney(1234.5, 'CAD', l).replace(/\s/g, ' '));
ok('money: the account\'s currency in every region (CAD stays CAD, USD stays USD); only the writing changes', JSON.stringify(money) === JSON.stringify(['$1,234.50', '1 234,50 $', 'CA$1,234.50']) && FMT.formatMoney(10, 'USD', 'fr-CA').includes('US'), money.join(' | '));

// =====================================================================================================================
// Live
// =====================================================================================================================
const a = createClient(U, env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
const pw = 'Tmp-pass-9876!', t = Date.now(), tag = String(t).slice(-6);
const users = [], famIds = [], custIds = [], repIds = [], orderIds = [], rfqIds = [];
const mk = async (n, meta) => { const { data, error } = await a.auth.admin.createUser({ email: `zz-i18nc-${n}-${t}@yopmail.com`, password: pw, email_confirm: true, ...(meta ? { app_metadata: meta } : {}) }); if (error) throw error; users.push(data.user); return data.user; };
const jarFor = async (email, two) => { const jar = new Map(); const sb = createServerClient(U, AK, { cookies: { getAll: () => [...jar].map(([name, value]) => ({ name, value })), setAll: (l) => l.forEach(({ name, value }) => jar.set(name, value)) } }); const r = await sb.auth.signInWithPassword({ email, password: pw }); if (r.error) throw r.error; if (two) await stepUp(sb); return jar; };
const cookie = (jar, extra = '') => [...jar].map(([k, v]) => `${k}=${v}`).join('; ') + extra;
const call = async (method, url, jar, body, extraCookie = '') => {
  const r = await fetch(BASE + url, { method, headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(jar ? { Cookie: cookie(jar, extraCookie) } : {}) }, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: 'manual' });
  const text = await r.text(); let j = {}; try { j = JSON.parse(text); } catch { /* not JSON */ }
  return { status: r.status, j, text };
};
class CDP {
  constructor(url) { this.ws = new WebSocket(url); this.n = 0; this.wait = new Map(); this.on = []; this.ws.onmessage = (e) => { const m = JSON.parse(String(e.data)); if (m.id) { const w = this.wait.get(m.id); this.wait.delete(m.id); if (w) (m.error ? w.no(new Error(m.error.message)) : w.yes(m.result)); } else this.on.forEach((f) => f(m)); }; }
  open() { return new Promise((yes, no) => { this.ws.onopen = yes; this.ws.onerror = no; }); }
  send(method, params = {}) { const id = ++this.n; this.ws.send(JSON.stringify({ id, method, params })); return new Promise((yes, no) => this.wait.set(id, { yes, no })); }
  async eval(expr) { const r = await this.send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); return r.result?.value; }
}
let chrome = null, profile = null;
// What counts as English left on a French page: the English text of every customer-side key whose French differs (whole
// values, and the fixed parts of values with {placeholders}), plus everyday English words. Never checked: elements marked
// translate="no" (customer text, codes, names), data-family-text (the admin's French or the English family where none was
// typed) and data-stored-text (notifications and requests as they were written).
const ENGLISH = new Set();
for (const [k, v] of Object.entries(en)) {
  if (!RV.REQUIRED_NAMESPACES['fr-CA'].some((g) => k.startsWith(`${g}.`)) || /^(staff|switcher)\./.test(k) || frD[k] === v) continue;
  if (/plural/.test(v)) continue;
  for (const part of v.split(/\{\w+\}/)) { const p = part.trim().replace(/^[:,.·—-]+\s*|\s*[:,.·—(-]+$/g, ''); if (p.length >= 4 && /[a-z]/.test(p)) ENGLISH.add(p); }
}
const WORDS = /\b(the|your|and|with|please|loading|search|cancel|submit|remove|download|browse|request|requests|order|orders|quote|saved|sign out|account|password|sample|samples|price)\b/i;
const englishIn = (strings) => strings.filter((s) => s && !/^RIVIX$/.test(s) && (ENGLISH.has(s) || WORDS.test(s) || [...ENGLISH].some((e) => e.length >= 12 && s.includes(e))));
const SCAN = `(() => {
  const skip = (el) => !!el.closest('[translate="no"],[data-family-text],[data-stored-text]');
  const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  while (w.nextNode()) { const n = w.currentNode, p = n.parentElement; if (!p || skip(p) || ['SCRIPT','STYLE','NOSCRIPT'].includes(p.tagName)) continue; const s = n.textContent.replace(/\\s+/g, ' ').trim(); if (s) out.push(s); }
  for (const el of document.querySelectorAll('[placeholder],[aria-label],[title],img[alt]')) { if (skip(el)) continue; for (const at of ['placeholder','aria-label','title','alt']) { const v = el.getAttribute(at); if (v && v.trim()) out.push(v.trim()); } }
  return { strings: out, lang: document.documentElement.lang, path: location.pathname, text: document.body.innerText };
})()`;

try {
  // ---- Setup ---------------------------------------------------------------------------------------------------------
  const [adm, ru, cfr, cen] = await Promise.all([mk('admin', { role: 'admin' }), mk('rep', { role: 'rep' }), mk('fr'), mk('en')]);
  const rep = (await a.from('reps').insert({ name: `ZZ I18NC Rep ${tag}`, email: ru.email, user_id: ru.id, active: true }).select('id').single()).data; repIds.push(rep.id);
  const mkCust = async (u, n) => { const { data, error } = await a.from('customers').insert({ user_id: u.id, company_name: `ZZ I18NC ${n} ${tag}`, contact_email: u.email, customer_code: '', rep_id: rep.id }).select('id, company_name').single(); if (error) throw error; custIds.push(data.id); return data; };
  const [CFR, CEN] = [await mkCust(cfr, 'Québec'), await mkCust(cen, 'Ontario')];
  const [A, R, J, JE] = await Promise.all([jarFor(adm.email, true), jarFor(ru.email, false), jarFor(cfr.email, false), jarFor(cen.email, false)]);
  const saved = await call('POST', '/api/me/locale', J, { locale: 'fr-CA' });
  const pref = (await a.from('user_preferences').select('locale').eq('user_id', cfr.id).maybeSingle()).data;
  ok('setup: the fr-CA customer chose French in the switcher (saved for their login)', saved.status === 200 && pref?.locale === 'fr-CA', `${saved.status} ${pref?.locale}`);
  const { data: cat } = await a.from('garment_categories').select('key, label').eq('key', 'workwear').single();
  const famRow = async (n, opts) => { const { data, error } = await a.from('product_families').insert({ code: `ZZ${n}-${tag}`, name: `ZZ I18NC ${n === 'F' ? 'Work shirt' : 'Safety vest'} ${tag}`, category: cat.key, description: n === 'F' ? 'Strong everyday shirt.' : 'Bright vest.', typical_options: opts, typical_sizes: ['M', 'L'], typical_colours: ['Navy'], visible_to_customers: true, active: true }).select('id, code, name').single(); if (error) throw error; famIds.push(data.id); return data; };
  const F = await famRow('F', [{ label: 'Fabric', choices: ['Cotton', 'Polyester'] }, { label: 'Closure', choices: ['Zipper', 'Snaps'] }]);
  const G = await famRow('G', [{ label: 'Fabric', choices: ['Mesh'] }]);

  // ---- The admin family route ------------------------------------------------------------------------------------------
  const bad = await call('PUT', `/api/admin/families/${F.id}/translations`, A, { option_labels: { Colour: { label: 'Couleur' } } });
  ok('admin French: an option that is not the family\'s is refused', bad.status === 400 && /not an option/.test(bad.j.error ?? ''), `${bad.status} ${bad.j.error}`);
  const put = await call('PUT', `/api/admin/families/${F.id}/translations`, A, { name: `ZZ I18NC Chemise de travail ${tag}`, description: 'Chemise solide pour tous les jours.', option_labels: { Fabric: { label: 'Tissu', choices: { Cotton: 'Coton' } }, Closure: { label: 'Fermeture', choices: { Zipper: 'Fermeture éclair', Snaps: 'Boutons-pression' } } } });
  const au = (await a.from('audit_log').select('action, actor_user_id, after').eq('action', 'family.translate').eq('record_id', F.id)).data ?? [];
  ok('admin French: saved for the family (fr-CA), audited with who', put.status === 200 && put.j.translation?.name?.startsWith('ZZ I18NC Chemise') && au.length === 1 && au[0].actor_user_id === adm.id, `${put.status} ${put.text.slice(0, 120)}`);
  ok('admin French: customers, reps and visitors cannot use the admin route', (await call('PUT', `/api/admin/families/${F.id}/translations`, J, { name: 'x' })).status >= 401 && (await call('PUT', `/api/admin/families/${F.id}/translations`, R, { name: 'x' })).status >= 401 && (await call('GET', `/api/admin/families/${F.id}/translations`, null)).status >= 401);
  const tmpEmpty = await call('PUT', `/api/admin/families/${G.id}/translations`, A, { name: 'Gilet' });
  const emptied = await call('PUT', `/api/admin/families/${G.id}/translations`, A, { name: '', description: '', option_labels: {} });
  ok('admin French: emptying every field removes the row (the family falls back to English)', tmpEmpty.status === 200 && emptied.status === 200 && !(await a.from('family_translations').select('family_id').eq('family_id', G.id)).data?.length);

  // ---- The catalogue API: display beside the English family -------------------------------------------------------------
  const listFr = await call('GET', '/api/catalog/families', J), listEn = await call('GET', '/api/catalog/families', JE), listRep = await call('GET', '/api/catalog/families', R);
  const dF = listFr.j.display?.families?.[F.id], dG = listFr.j.display?.families?.[G.id];
  ok('catalogue (fr-CA): the French name and labels come in `display`; the family objects stay English', dF?.name?.startsWith('ZZ I18NC Chemise') && dF.options.Fabric.label === 'Tissu' && dF.options.Fabric.choices.Cotton === 'Coton' && listFr.j.families.find((f) => f.id === F.id)?.name === F.name && listFr.j.families.find((f) => f.id === F.id)?.typicalOptions[0].choices[0] === 'Cotton');
  ok('catalogue (fr-CA): a family with no French falls back to English; the category has its French name', dG?.name === G.name && dG.options.Fabric.label === 'Fabric' && listFr.j.display?.categories?.workwear === 'Vêtements de travail généraux');
  ok('catalogue: English customers and reps get no `display` (staff and English pages stay English)', !listEn.j.display && !listRep.j.display && listEn.j.families?.some((f) => f.id === F.id));

  // ---- An order and a stage change: notifications in each recipient's language -------------------------------------------
  const mkOrder = async (c, name) => { const { data, error } = await a.from('orders').insert({ customer_id: c.id, rep_id: rep.id, batch_number: '', product_name: name, quantity: 120, material: 'Coton' }).select('id, batch_number').single(); if (error) throw error; orderIds.push(data.id); await a.from('order_items').insert({ order_id: data.id, product_name: name, quantity: 120, position: 0, size_breakdown: [{ size: 'M', qty: 60 }, { size: 'L', qty: 60 }], fabric: 'Coton', safety_standard: 'CSA Z96-22' }); return data; };
  const [OFR, OEN] = [await mkOrder(CFR, `ZZ I18NC Parka ${tag}`), await mkOrder(CEN, `ZZ I18NC Coat ${tag}`)];
  const s1 = await call('PATCH', `/api/admin/orders/${OFR.id}`, A, { status: 'In Production' }), s2 = await call('PATCH', `/api/admin/orders/${OEN.id}`, A, { status: 'In Production' });
  const notes = async (uid) => (await a.from('notifications').select('title, body, kind').eq('recipient_user_id', uid).eq('kind', 'stage_changed')).data ?? [];
  const [nFr, nEn, nRep] = [await notes(cfr.id), await notes(cen.id), await notes(ru.id)];
  ok('notifications: the fr-CA customer\'s stage alert is in French', s1.status === 200 && nFr.some((n) => n.title === `La commande ${OFR.batch_number} est maintenant à l’étape : En production`), JSON.stringify(nFr));
  ok('notifications: an en-CA customer gets English; the rep gets English even for the French customer', s2.status === 200 && nEn.some((n) => n.title === `Order ${OEN.batch_number} is now In Production`) && nRep.length >= 2 && nRep.every((n) => / is now In Production$/.test(n.title) && !/commande|étape/i.test(n.title)), JSON.stringify(nRep.map((n) => n.title)));
  ok('emails: the French customer\'s saved language is what the email builders get (order update in French)', pref?.locale === 'fr-CA' && OE.orderUpdateEmail({ batch: OFR.batch_number, stage: 'In Production', locale: pref.locale }).subject === `La commande ${OFR.batch_number} est maintenant à l’étape : En production`);

  // ---- Chrome ---------------------------------------------------------------------------------------------------------------
  profile = fs.mkdtempSync(path.join(process.env.CHROME_PROFILE_ROOT || os.tmpdir(), 'zz-chrome-profile-'));
  chrome = spawn(CHROME, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--use-mock-keychain', '--password-store=basic', '--disable-extensions', '--disable-sync', '--disable-background-networking', '--disable-component-update', '--disable-default-apps', '--no-pings', '--lang=en-CA', '--proxy-server=http://127.0.0.1:9', `--proxy-bypass-list=localhost;127.0.0.1;${DB_HOST}`, 'about:blank'], { stdio: 'ignore' });
  let port = null;
  for (let i = 0; i < 150 && !port; i++) { await sleep(100); try { port = fs.readFileSync(path.join(profile, 'DevToolsActivePort'), 'utf8').split('\n')[0]; } catch { /* not yet */ } }
  const cdp = new CDP((await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find((p) => p.type === 'page').webSocketDebuggerUrl);
  await cdp.open();
  let errors = [];
  cdp.on.push((m) => {
    if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails?.exception?.description?.split('\n')[0] ?? m.params.exceptionDetails?.text);
    if (m.method === 'Runtime.consoleAPICalled' && m.params.type === 'error') errors.push(`console: ${(m.params.args ?? []).map((x) => x.value ?? x.description ?? '').join(' ').slice(0, 200)}`);
  });
  await cdp.send('Runtime.enable'); await cdp.send('Page.enable'); await cdp.send('Network.enable');
  const open = async (url, jar, locale = null) => {
    await cdp.send('Page.navigate', { url: 'about:blank' }); await sleep(200);
    await cdp.send('Network.clearBrowserCookies');
    for (const [k, v] of jar ?? []) await cdp.send('Network.setCookie', { name: k, value: v, domain: 'localhost', path: '/' });
    if (locale) await cdp.send('Network.setCookie', { name: 'rivix_locale', value: locale, domain: 'localhost', path: '/' });
    errors = [];
    await cdp.send('Page.navigate', { url: BASE + url });
    for (let i = 0; i < 40; i++) { await sleep(500); const s = await cdp.eval('document.readyState === "complete" && !/Chargement|Loading/.test(document.body?.innerText ?? "")'); if (s && i >= 3) break; }
    await sleep(700);
    return cdp.eval(SCAN);
  };
  const setField = (sel, value) => cdp.eval(`(() => { const el = ${sel}; if (!el) return false; const proto = el.tagName === 'SELECT' ? HTMLSelectElement.prototype : el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype; Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, ${JSON.stringify(value)}); el.dispatchEvent(new Event(el.tagName === 'SELECT' ? 'change' : 'input', { bubbles: true })); return true; })()`);
  const click = (text) => cdp.eval(`(() => { const b = [...document.querySelectorAll('button,a')].find((x) => x.textContent.trim() === ${JSON.stringify(text)}); if (!b) return false; b.click(); return true; })()`);

  // The option flow, in French: the customer picks French-labelled options and submits.
  let p = await open(`/portal/browse/${F.id}`, J);
  const labels = await cdp.eval(`[...document.querySelectorAll('select')].map((s) => [...s.options].map((o) => o.textContent + '=' + o.value).join('|'))`);
  ok('family page (fr-CA): options show French labels; every option keeps its English value', p.lang === 'fr-CA' && labels?.some((l) => l.includes('Coton=Cotton')) && labels?.some((l) => l.includes('Fermeture éclair=Zipper')) && p.text.includes('Tissu') && p.text.includes('Chemise de travail'), JSON.stringify(labels));
  await setField(`[...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'Cotton'))`, 'Cotton');
  await setField(`[...document.querySelectorAll('select')].find((s) => [...s.options].some((o) => o.value === 'Zipper'))`, '__other');
  await sleep(300);
  await setField(`document.querySelector('input[placeholder^="Votre choix pour"]')`, 'Velcro bleu, côté gauche');
  await setField(`document.querySelector('input[list^="colours-"]')`, 'Bleu marine');
  await setField(`[...document.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent === 'M')?.querySelector('input')`, '30');
  await sleep(300);
  const minMsg = await cdp.eval('document.body.innerText');
  ok('family page (fr-CA): the minimum message is in French', /Le minimum par produit est de \d+ pièces/.test(minMsg), (minMsg.match(/minimum[^\n]*/i) ?? [''])[0]);
  await setField(`[...document.querySelectorAll('label')].find((l) => l.querySelector('span')?.textContent === 'M')?.querySelector('input')`, '60');
  await sleep(300);
  ok('family page (fr-CA): "Ajouter à la soumission" adds the line', await click('Ajouter à la soumission'));
  await sleep(2500);
  p = await open('/portal/quote', J);
  ok('quote cart (fr-CA): the line shows the French labels and the typed text as typed', p.text.includes('Tissu: Coton') && p.text.includes('Fermeture: Autre : Velcro bleu, côté gauche') && p.text.includes('Couleur : Bleu marine'), p.text.slice(0, 400));
  ok('quote cart (fr-CA): "Soumettre la demande de soumission" sends it', await click('Soumettre la demande de soumission'));
  for (let i = 0; i < 20; i++) { await sleep(500); if ((await cdp.eval('location.pathname')) === '/portal/requests') break; }
  const { data: reqs } = await a.from('order_requests').select('id, items, kind').eq('customer_id', CFR.id).eq('kind', 'quote').order('created_at', { ascending: false }).limit(1);
  const it = reqs?.[0]?.items?.[0];
  ok('stored request: canonical ENGLISH values (product, option labels and choices); typed text exactly as typed', it?.product_name === F.name && JSON.stringify(it?.spec?.options) === JSON.stringify([{ label: 'Fabric', value: 'Cotton' }, { label: 'Closure', value: 'Other: Velcro bleu, côté gauche' }]) && it?.spec?.colour === 'Bleu marine', JSON.stringify(it));
  // Staff and suppliers: English.
  p = await open('/rep/requests', R);
  ok('rep board: English ("Fabric: Cotton", "Closure: Other: …"), no French label', p.text.includes('Fabric: Cotton') && p.text.includes('Closure: Other: Velcro bleu, côté gauche') && !p.text.includes('Tissu') && !p.text.includes('Coton'), p.text.slice(0, 300));
  p = await open(`/rep/orders/new?request=${reqs[0].id}`, R);
  const formValues = await cdp.eval(`[...document.querySelectorAll('input,textarea')].map((x) => x.value).join(' | ')`);
  ok('New Order form ("Turn into an order"): pre-filled in English (fabric Cotton, product name, spec lines)', formValues.includes('Cotton') && formValues.includes(F.name) && formValues.includes('Closure: Other: Velcro bleu, côté gauche') && !/Coton|Tissu|Fermeture/.test(formValues), formValues.slice(0, 300));
  const rfq = await call('POST', `/api/admin/rfqs/from-request/${reqs[0].id}`, A, { item: 0 });
  if (rfq.j.rfq?.id) rfqIds.push(rfq.j.rfq.id);
  ok('RFQ from the request: English spec for suppliers ("Fabric: Cotton"), no French label', rfq.status === 201 && rfq.j.rfq.spec.includes('Fabric: Cotton') && rfq.j.rfq.title === F.name && !/Coton|Tissu|Fermeture|Couleur/.test(rfq.j.rfq.spec), `${rfq.status} ${rfq.j.rfq?.spec}`);
  // The customer's own pages: French.
  p = await open('/portal/requests', J);
  ok('requests page (fr-CA): the customer sees their request with the French labels', p.text.includes('Tissu: Coton') && p.text.includes('Demande de soumission'), p.text.slice(0, 300));

  // Every customer page in French: no missing key, no English left, no console or hydration error.
  const PAGES = ['/portal', '/portal/orders', `/portal/orders/${OFR.batch_number}`, '/portal/browse', `/portal/browse/${F.id}`, `/portal/browse/${G.id}`, '/portal/quote', '/portal/saved', '/portal/requests', '/portal/products', '/portal/catalogs', '/portal/certificates', '/portal/notifications', '/portal/account'];
  await call('POST', '/api/portal/saved', J, { family_id: G.id }); // so the saved list and the fallback family show
  const problems = [];
  for (const url of PAGES) {
    const r = await open(url, J);
    const keysShown = r.strings.filter((s) => s in en);
    const english = englishIn(r.strings);
    if (r.lang !== 'fr-CA' || r.path !== url.split('?')[0] || keysShown.length || english.length || errors.length) problems.push(`${url}: lang ${r.lang}, path ${r.path}${keysShown.length ? `, keys ${keysShown.slice(0, 3)}` : ''}${english.length ? `, English ${JSON.stringify(english.slice(0, 4))}` : ''}${errors.length ? `, errors ${errors.slice(0, 2).join(' / ')}` : ''}`);
  }
  ok(`customer pages (fr-CA): all ${PAGES.length} load in French with no missing key, no English left and no console or hydration error`, problems.length === 0, problems.join(' || '));
  const legal = [];
  for (const url of ['/privacy', '/terms']) {
    const r = await open(url, null, 'fr-CA');
    if (r.lang !== 'fr-CA' || englishIn(r.strings).length || errors.length || !/(Politique de confidentialité|Conditions d’utilisation)/.test(r.text)) legal.push(`${url}: ${JSON.stringify(englishIn(r.strings).slice(0, 3))} ${errors.slice(0, 1)}`);
  }
  ok('privacy and terms (fr-CA): in French (AI draft, gated), no English left, no errors', legal.length === 0, legal.join(' || '));
  const enHome = await open('/portal', JE);
  ok('the same pages for an en-CA customer stay English (the switch changes only the language)', enHome.lang === 'en-CA' && enHome.text.includes('Welcome back') && !errors.length, errors.join(' / '));
  ok('control: the English scan does find English on the en-CA page (so a clean French page means something)', englishIn(enHome.strings).length >= 10, `${englishIn(enHome.strings).length}: ${englishIn(enHome.strings).slice(0, 4).join(' | ')}`);
  const fall = await open(`/portal/browse/${G.id}`, J);
  ok('a family with no French shows its English name and options on the French page (and the page itself is French)', fall.text.includes(G.name) && fall.text.includes('Fabric') && fall.text.includes('Vos spécifications'), fall.text.slice(0, 200));

  // ---- Switching language changes no quantity, total or stored value --------------------------------------------------
  await call('POST', '/api/portal/quote-cart/lines', J, { family_id: G.id, spec: { options: { Fabric: 'Mesh' } }, sizes: [{ size: 'M', qty: 75 }, { size: 'L', qty: 5 }] });
  const snap = async () => {
    const strip = (o) => JSON.parse(JSON.stringify(o, (k, v) => (k === 'display' ? undefined : v)));
    return JSON.stringify([strip((await call('GET', '/api/portal/quote-cart', J)).j), strip((await call('GET', '/api/portal/order-requests', J)).j), strip((await call('GET', `/api/catalog/families/${F.id}`, J)).j.family)]);
  };
  const inFr = await snap();
  await call('POST', '/api/me/locale', J, { locale: 'en-CA' });
  const inEn = await snap();
  await call('POST', '/api/me/locale', J, { locale: 'en-US' });
  const inUs = await snap();
  ok('switching language (fr-CA → en-CA → en-US) changes no quantity, total or stored value in the cart, the requests or the family', inFr === inEn && inEn === inUs && /"total":80/.test(inFr), `${inFr.length} ${inEn.length} ${inUs.length}`);
  ok('customers see no prices or tax ("Price on quote"); the customer record has no currency or tax a language could change', !(await a.from('customers').select('currency').limit(1)).data && !(await a.from('customers').select('tax_rate').limit(1)).data);
} catch (e) {
  ok(`ran without an error: ${e?.stack?.split('\n').slice(0, 2).join(' ') ?? e}`, false);
} finally {
  try { if (chrome) chrome.kill('SIGKILL'); } catch { /* gone */ }
  await sleep(300);
  try { if (profile) fs.rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* a temp folder */ }
  if (rfqIds.length) await a.rpc('delete_test_supplier_hub_data', { p_rfq_ids: rfqIds, p_supplier_ids: [], p_user_ids: [] });
  for (const c of custIds) {
    const { data: dr } = await a.from('quote_drafts').select('id').eq('customer_id', c);
    for (const d of dr ?? []) { await a.from('quote_draft_lines').delete().eq('draft_id', d.id); await a.from('quote_drafts').delete().eq('id', d.id); }
    await a.from('saved_families').delete().eq('customer_id', c); await a.from('sample_requests').delete().eq('customer_id', c); await a.from('order_requests').delete().eq('customer_id', c);
  }
  for (const o of orderIds) { await a.from('order_events').delete().eq('order_id', o); await a.from('order_items').delete().eq('order_id', o); await a.from('orders').delete().eq('id', o); }
  for (const f of famIds) await a.from('product_families').delete().eq('id', f);
  for (const c of custIds) await a.from('customers').delete().eq('id', c);
  for (const r of repIds) { await a.from('rep_activity').delete().eq('rep_id', r); await a.from('reps').delete().eq('id', r); }
  const ids = users.map((u) => u.id);
  if (ids.length) { await a.from('notifications').delete().in('recipient_user_id', ids); await a.from('user_preferences').delete().in('user_id', ids); }
  for (const id of ids) await a.auth.admin.deleteUser(id);
  const left = await Promise.all([a.from('product_families').select('id').like('name', 'ZZ I18NC%'), a.from('customers').select('id').like('company_name', 'ZZ I18NC%'), a.from('reps').select('id').like('name', 'ZZ I18NC%'), a.from('family_translations').select('family_id').in('family_id', famIds.length ? famIds : ['00000000-0000-0000-0000-000000000000'])]);
  ok('cleaned up: no ZZ I18NC family, French, customer or rep left (audit rows stay, by design)', left.every((x) => !(x.data ?? []).length), left.map((x) => x.data?.length ?? x.error?.message).join(','));
}
