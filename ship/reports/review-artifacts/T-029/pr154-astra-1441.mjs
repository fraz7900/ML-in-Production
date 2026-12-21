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
const shared=scan(key.replace('xact_lock','xact_lock_shared'));
console.log('shared R',shared);
assert(shared.some(r=>r.startsWith('S0-7')));
const extra=scan('await lockPairKeys(db, ids, "shared");\n  '+key);
console.log('A and P inside lockNoticeKey',extra);
assert(extra.some(r=>r.startsWith('S0-7')), 'lockNoticeKey itself must never take A or P');
