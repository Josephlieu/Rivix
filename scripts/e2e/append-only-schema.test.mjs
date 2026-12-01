// Append-only history never links to logins (2026-12-01, approved after 114's bug, fixed by 117). TEST PROJECT ONLY,
// READ-ONLY: the list of append-only tables is read from the database itself (every public table with a statement-level
// BEFORE UPDATE or DELETE trigger whose function refuses changes as "append-only"), then no such table may have a foreign
// key to auth.users. Why: deleting a login makes Postgres update or check the linked rows, and an append-only guard
// refuses that statement even when no row matches, so the login could never be deleted (114's pricing_assumptions); a
// RESTRICT link would block deleting anyone who ever appears in the history. History keeps the id and email as values.
// Uses the read-only test-project tool (audit-docs/deliverables/test-project/tools/pgrun.py: forced read-only sessions,
// refuses any database but RIVIX Portal); SKIPPED when it is not there (it is local only).
//   node scripts/e2e/append-only-schema.test.mjs
import fs from 'fs';
import { spawnSync } from 'child_process';

const ok = (n, c, x = '') => console.log(c ? 'PASS' : 'FAIL', n, x);
const TOOL = 'audit-docs/deliverables/test-project/tools/pgrun.py';
if (!fs.existsSync(TOOL)) { console.log('SKIP', `append-only schema test: ${TOOL} not found (local only)`); process.exit(0); }
const q = (sql) => {
  const r = spawnSync('python3', [TOOL, 'psql', '-At', '-F', '|', '-c', sql], { encoding: 'utf8' });
  if (r.status !== 0) throw new Error((r.stderr || '').split('\n').filter((l) => !/@/.test(l)).slice(0, 3).join(' '));
  return r.stdout.split('\n').filter((l) => l.trim() && !/^SET$/.test(l));
};
try {
  // tgtype bits: 1 = row level, 2 = BEFORE, 8 = DELETE, 16 = UPDATE. Statement level = bit 1 clear.
  const appendOnly = q(`select distinct c.relname from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace join pg_proc p on p.oid = t.tgfoid
    where n.nspname = 'public' and not t.tgisinternal and (t.tgtype & 1) = 0 and (t.tgtype & 2) <> 0 and (t.tgtype & 24) <> 0 and p.prosrc ~* 'append.?only' order by 1`);
  const expected = ['price_reviews', 'pricing_assumptions', 'nda_acceptances', 'bid_revisions', 'audit_log'];
  ok(`the append-only tables are found from the database (${appendOnly.length}: ${appendOnly.join(', ')}), including the five known ones`, expected.every((t) => appendOnly.includes(t)), expected.filter((t) => !appendOnly.includes(t)).join(','));
  const links = q(`select c.conrelid::regclass::text || ' -> ' || c.conname || ' (' || c.confdeltype::text || ')' from pg_constraint c
    where c.contype = 'f' and c.confrelid = 'auth.users'::regclass and c.conrelid::regclass::text in (${appendOnly.map((t) => `'${t.replace(/'/g, '')}'`).join(',')}) order by 1`);
  ok('no append-only table has a foreign key to auth.users (history keeps the login id and email as plain values)', links.length === 0, links.join('; '));
  const guards = q(`select distinct p.proname from pg_trigger t join pg_class c on c.oid = t.tgrelid join pg_namespace n on n.oid = c.relnamespace join pg_proc p on p.oid = t.tgfoid
    where n.nspname = 'public' and not t.tgisinternal and (t.tgtype & 1) = 0 and (t.tgtype & 2) <> 0 and (t.tgtype & 24) <> 0 and p.prosrc ~* 'append.?only' order by 1`);
  ok(`the guards found are the known ones (${guards.join(', ')})`, guards.includes('history_is_append_only') && guards.includes('audit_log_refuse'));
} catch (e) {
  ok('the append-only schema test ran to the end', false, e instanceof Error ? e.message.slice(0, 300) : String(e));
}
