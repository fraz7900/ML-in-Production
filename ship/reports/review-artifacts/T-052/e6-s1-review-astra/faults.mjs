import fs from 'node:fs'
import {spawnSync} from 'node:child_process'
import assert from 'node:assert/strict'
const dir=import.meta.dirname
process.chdir('projects/yaarian/services/backend')
delete process.env.DATABASE_URL
delete process.env.REDIS_URL
Object.assign(process.env,{YAARIAN_TEST_DATABASE:'yaarian_t052s1a_test',YAARIAN_DB_TESTS:'1',NO_COLOR:'1'})
const base='src/safety/erase/', map=base+'map.ts', test=base+'map.test.ts'
const orig=fs.readFileSync(map,'utf8'), suite=fs.readFileSync(test,'utf8')
const seed=`INSERT INTO accounts(id,handle,terms_version,declared_adult,bio) VALUES ('a','one',current_date,true,'Private Marker'),('b','two',current_date,true,'Private Marker');`
const cases={
 generated:["ALTER TABLE accounts ADD COLUMN bio_copy text GENERATED ALWAYS AS (lower(bio)) STORED",true],
 partition:["CREATE TABLE by_month(t date) PARTITION BY RANGE(t)",true],
 newLink:["ALTER TABLE reports ADD CONSTRAINT more_links FOREIGN KEY(closed_by) REFERENCES accounts(id)",true],
 reordered:["ALTER TABLE messages DROP CONSTRAINT messages_sender_fkey, ADD CONSTRAINT messages_sender_fkey FOREIGN KEY(sender) REFERENCES call_refs(id)",true],
 other:["CREATE SCHEMA s1_extra; CREATE TABLE s1_extra.people AS SELECT bio FROM accounts",false,"SELECT to_regclass('s1_extra.people')"],
 material:[seed+" CREATE MATERIALIZED VIEW archive AS SELECT bio FROM accounts; UPDATE accounts SET bio='' ",false,"SELECT * FROM archive"],
 extended:[seed+" CREATE STATISTICS bio_lower ON (lower(bio)) FROM accounts; ANALYZE accounts; UPDATE accounts SET bio=''",false,"SELECT expr,most_common_vals::text FROM pg_stats_ext_exprs WHERE schemaname=current_schema()"],
 action:["ALTER TABLE messages DROP CONSTRAINT messages_sender_fkey, ADD CONSTRAINT messages_sender_fkey FOREIGN KEY(sender) REFERENCES accounts(id) ON DELETE CASCADE",false,"SELECT confdeltype FROM pg_constraint WHERE conrelid='messages'::regclass AND conname='messages_sender_fkey'"],
 expression:["DROP INDEX active_call_pair; CREATE INDEX active_call_pair ON calls(lower(accept_session_digest),greatest(caller,callee))",false,"SELECT pg_get_indexdef('active_call_pair'::regclass)"],
 sampled:[seed+" ALTER TABLE accounts ALTER COLUMN bio SET STATISTICS 100; ANALYZE accounts; UPDATE accounts SET bio=''",false,"SELECT most_common_vals::text FROM pg_stats WHERE schemaname=current_schema() AND tablename='accounts' AND attname='bio'",['"Clear personal prose to the empty string required by NOT NULL.", "off"','"Profile field.", "sampled"']],
 condition:["",false,null,["export const eraseMap", 'export const otherEnd = "LEAST(f.removed_at, a.closed_at, e.asked_at, a.barred_at)";\nexport const eraseMap']],
 domain:["CREATE DOMAIN notes AS jsonb; ALTER TABLE accounts ADD COLUMN comments notes",false,"SELECT typcategory FROM pg_type WHERE oid='notes'::regtype",['[["bio"]','[["comments"], "emptied", "User comments."], [["bio"]']],
 clean:["",false]
}
for (const [name,[sql,red,probe,change]] of Object.entries(cases)){
 if(process.argv.length>2&&!process.argv.slice(2).includes(name))continue
 const src=change?orig.replace(...change):orig
 if(change)assert.notEqual(src,orig)
 const setup='suite = await isolatedDatabase();'
 const proof=name==='condition'?'(await import("./map.js")).otherEnd':probe?'(await suite.pool.query('+JSON.stringify(probe)+')).rows':'"ok"'
 const body=suite.replace(setup,()=>setup+(sql?'await suite.pool.query('+JSON.stringify(sql)+');':'')+'console.log("LOADED '+name+'",'+proof+');')
 assert.notEqual(body,suite)
 try{
  fs.writeFileSync(map,src)
  fs.writeFileSync(test,body)
  const args=['run','--no-fsModuleCache','--maxWorkers=1','--disableConsoleIntercept',test]
  if(name==='condition')args.push(base+'ended.test.ts',base+'f6b-hold.test.ts')
  const r=spawnSync('../../node_modules/.bin/vitest',args,{encoding:'utf8'})
  const log=r.stdout+r.stderr
  fs.writeFileSync(dir+'/'+name+'.log',log)
  console.log(name,r.status,log.match(/LOADED.*|AssertionError.*|Tests +.*(?:passed|failed).*/g))
  if(!log.includes('LOADED '+name)||!log.match(/Tests +.*passed/)||(red?(!log.includes('AssertionError')||r.status!==1):r.status!==0))process.exitCode=1
 }finally{fs.writeFileSync(map,orig);fs.writeFileSync(test,suite)}
}
