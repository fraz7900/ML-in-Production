import {db} from './base.mts'
import {transact} from '../../projects/yaarian/services/backend/src/db.ts'
import {HttpError} from '../../projects/yaarian/services/backend/src/http.ts'
import {createEraseLoop} from '../../projects/yaarian/services/backend/src/safety/erase/loop.ts'
import {spawnSync} from 'node:child_process'
import {writeFileSync} from 'node:fs'
import assert from 'node:assert/strict'
const p=await db('splan')
await p.query(`INSERT INTO accounts(id,handle,terms_version,declared_adult) SELECT lpad(n::text,4,'0'),'name'||n,now(),true FROM generate_series(1,1000)n;
ALTER TABLE friendships RENAME TO friendships_seed; CREATE TABLE friendships (LIKE friendships_seed INCLUDING ALL);
INSERT INTO friendships(id,account_a,account_b,since,removed_at) SELECT lpad(n::text,25,'0'),lpad(l::text,4,'0'),lpad(h::text,4,'0'),now()-interval '120 hours',CASE WHEN n<=3000 THEN now()-interval '65h' END FROM (SELECT n,1+(n-1)%499 l,500+(n-1)/499 h FROM generate_series(1,100000)n) t;
ANALYZE accounts; ANALYZE friendships`)
let pages=0,inStep=false
const pool={async connect(){if(inStep)throw Error("injected");return p.connect()},async query(sql,args){
 if(!sql.includes('AS ended'))return p.query(sql,args)
 pages++;inStep=true
 if(pages===2){
 const plan=(await p.query('EXPLAIN (ANALYZE, BUFFERS) '+sql,args)).rows.map(r=>r['QUERY PLAN'])
 writeFileSync('data/f6e-o/plan.txt',plan.join('\n'))
 console.log(plan.filter(l=>/Sort  |Sort Method|Execution Time|Seq Scan on friendships/.test(l)))
 return {rows:[]}
 }
 return p.query(sql,args)
}}
const loop=createEraseLoop({pool,mode:'chats',warn:console.log})
await loop.tick()
inStep=false
await loop.tick()
await loop.close()
await p.end()
await import('./churn.mts')
