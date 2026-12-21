// Run with node 24 from projects/yaarian/services/backend
import {readdirSync,readFileSync} from 'node:fs';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
const {s0Violations}=await import(resolve('src/lock-sites.ts'));
const files=new Map(readdirSync('src',{recursive:true,encoding:'utf8'})
.filter(f=>f.endsWith('.ts')&&!/\.test\.ts$|test-|pair-lock-harness|lock-sites\.ts$/.test(f))
.map(f=>[f,readFileSync('src/'+f,'utf8')]));
const db=files.get('db.ts');
const key='await db.query("SELECT pg_advisory_xact_lock(-$1::int, $2::int)", seqs);';
assert(db.includes(key));
const scan=replacement=>s0Violations(new Map(files).set('db.ts',db.replace(key,()=>replacement))).map(v=>v.rule);
assert.deepEqual(scan(key),[]);
for(const extra of ['await lockPairKeys /* A and P */ (db, ids, "shared");','await lockPairKeys\n    (db, ids, "shared");']) {
 const rules=scan(key+'\n  '+extra);
 console.log(extra,rules);
 assert(rules.some(r=>r.startsWith('S0-7')));
}
