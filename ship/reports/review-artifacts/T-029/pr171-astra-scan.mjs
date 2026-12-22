// Run node data/pr171-scan.mjs at repo root with Node 24. Source mutations in memory only.
import { readdirSync, readFileSync } from 'node:fs';
import { s0Violations } from '../projects/yaarian/services/backend/src/lock-sites.ts';
import assert from 'node:assert/strict';
const root = 'projects/yaarian/services/backend/src/';
const original = new Map(readdirSync(root, { recursive: true, encoding: 'utf8' })
  .filter(e => e.endsWith('.ts') && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(e))
  .map(e => [e, readFileSync(root + e, 'utf8')]));
assert.deepEqual(s0Violations(original), []);
const file = 'rooms/join-check.ts';
const keys = 'await lockPairKeys(db, [parties.caller, parties.callee], "shared", limit);';
const sql = 'SELECT 1 FROM accounts WHERE id = $1 FOR KEY SHARE';
const helper = 'export async function holdAccount(db: PoolClient, id: string) { await db.query("' + sql + '", [id]); }';
const query = text => 'await db.query("' + text + '", [parties.caller]);';
const missing = [];
for (const [name, line, imported] of [
  ['control raw', query(sql)],
  ['control helper', 'await holdAccount(db, parties.caller);', 'holdAccount'],
  ['control known alias', 'await hold(db, [parties.caller]);', 'shareAccountRows as hold'],
  ['F-T-029-2641 aliased callee', 'await hold(db, parties.caller);', 'holdAccount as hold'],
  ['F-T-029-2642 ONLY', query(sql.replace('FROM accounts','FROM ONLY accounts'))],
  ['F-T-029-2642 comma list', query('SELECT 1 FROM calls c, accounts a WHERE a.id = c.caller AND a.id = $1 FOR KEY SHARE OF a')],
  ['F-T-029-2642 split literal', 'await db.query("SELECT 1 FROM accounts WHERE id = $1 " + "FOR KEY SHARE", [parties.caller]);'],
  ['F-T-029-2642 explicit JOIN', query('SELECT 1 FROM calls JOIN accounts a ON a.id = calls.caller WHERE a.id = $1 FOR KEY SHARE OF a')],
]) {
  const sources = new Map(original);
  assert(sources.get(file).includes(keys));
  sources.set(file, (imported ? 'import { ' + imported + ' } from "../db.js";\n' : '') +
    sources.get(file).replace(keys, () => keys + '\n    ' + line));
  if (imported?.startsWith('holdAccount')) sources.set('db.ts', sources.get('db.ts') + '\n' + helper);
  const rules = s0Violations(sources).map(v => v.rule.split(' ')[0]);
  console.log(name, rules);
  if (!rules.includes('S0-10') || !rules.includes('S5d-1')) missing.push(name);
}
assert.deepEqual(missing, []);
