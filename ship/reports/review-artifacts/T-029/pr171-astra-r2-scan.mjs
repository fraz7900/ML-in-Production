// Run from the reviewed head with Node 24:
// git show 17903127:projects/yaarian/services/backend/src/lock-sites.ts | node data/pr171-r2-scan.mjs
import {readdirSync,readFileSync} from "node:fs";
import {stripTypeScriptTypes} from "node:module";
import assert from "node:assert/strict";
const root = 'projects/yaarian/services/backend/src/';
const original = new Map(readdirSync(root,{recursive:true,encoding:'utf8'})
.filter(e=>e.endsWith('.ts') && !/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(e))
.map(e=>[e,readFileSync(root+e,'utf8')]));
const load = async (ref, instrument = s=>s) => import("data:text/javascript;base64,"+Buffer.from(stripTypeScriptTypes(instrument(readFileSync(ref==='17903127'?0:root+'lock-sites.ts','utf8'))+'\nexport {segments,stripComments,sqlStatements,rowLocks};')).toString("base64"));
const old=await load("17903127");
const head=await load("e8ecc2ba");

assert.deepEqual(old.s0Violations(original), []);
assert.deepEqual(head.s0Violations(original), []);
let statements = 0;
for (const source of original.values()) {
  for (const {text,start,end} of head.sqlStatements(head.stripComments(source))) {
    const locks = head.rowLocks(text,start,end);
    if (locks.length) statements++;
    assert.deepEqual(locks, old.rowLocks(text,start,end));
  }
}
console.log('Real source passes both, identical lock targets for', statements, 'locking statements');
const missing=[];
function check(label, sources, ...required) {
  const rules = scanner => [...new Set(scanner.s0Violations(sources).map(v => v.rule.split(' ')[0]))];
  const before = rules(old), after = rules(head);
  console.log(label, {before,after});
  for (const rule of required) {
    assert(before.includes(rule), 'baseline must catch '+rule);
    if (!after.includes(rule)) missing.push(label+' '+rule);
  }
}
// A member call has nothing to do with a second module's exports.
const call = new Map(original).set('db.ts', original.get('db.ts') + `
export async function checkOrder(job: { lock(): Promise<void> }, args: Parameters<typeof lockCallKey>) {
  await job.lock();
  await lockCallKey(...args);
}`);
check('control C', call, 'S0-6');
check('2681 C', new Map(call).set('barrel.ts','export { lockPairKeys as lock } from "./db.js";'), 'S0-6');
// Minimal membership fixture, replace the existing route segment in memory.
const membership = new Map(original);
let replaced = 0;
for (const [file,source] of original) {
  for (const segment of head.segments(file,source)) {
    if (segment.name !== 'POST /V1/BLOCKS') continue;
    membership.set(file,source.replace(segment.text, () => '  app.post("/v1/blocks", async () => { await job.lock(); });'));
    replaced++;
  }
}
assert.equal(replaced,1);
membership.set('exclusive.ts','export async function takeExclusive(db: PoolClient, ids: [string,string]) { await lockPairKeys(db, ids, "exclusive"); }');
check('control membership', membership, 'S0-2');
check('2681 membership', new Map(membership).set('barrel.ts','export { takeExclusive as lock } from "./exclusive.js";'), 'S0-2');
// The second table is visible as c. OF calls refers to the first table.
const key='await lockPairKeys(db, [parties.caller, parties.callee], "shared", limit);';
const file='rooms/join-check.ts';
assert(original.get(file).includes(key));
const sql='SELECT 1 FROM accounts AS calls, calls c WHERE calls.id = c.caller AND calls.id = $1 FOR UPDATE OF calls';
console.log('OF calls',old.rowLocks(sql,0,0)[0].tables,head.rowLocks(sql,0,0)[0].tables);
check('2682', new Map(original).set(file,original.get(file).replace(key,()=>key+'\n    await db.query("'+sql+'", [parties.caller]);')), 'S0-1','S0-10','S5d-1');
assert.deepEqual(missing,[]);

