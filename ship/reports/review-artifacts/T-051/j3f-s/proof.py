from pathlib import Path
import subprocess as sp, os
backend=Path("projects/yaarian/services/backend")
scratch=Path('data/j3f-s')
clean='auth/small-clean'
def probe(name,module,target,fault,pattern=None):
 f=backend/('src/'+module+'.ts')
 suite=backend/'src/test-db.ts'
 original=f.read_text()
 testdb=suite.read_text()
 assert original.count(target)==1
 content=original.replace(target,fault)+'\nimport { appendFileSync } from "node:fs"; appendFileSync("../../../../data/j3f-s/loaded.log", "LOADED-'+name+'\\n");\n'
 try:
  if pattern:
   suite.write_text(testdb.split('export async function isolatedDatabase()')[0]+'''export async function isolatedDatabase(){
    return {pool:{on(){},off(){},removeListener(){},async connect(){return {query:async()=>({rowCount:0,rows:[]}),release(){},on(){},off(){},removeListener(){}}}},
    config:readConfig(),redisPrefix:"test",close:async()=>{}};
   }''')
   if module=='app':
    content=content.replace('await migrate(maintenancePool);','').replace('await enforceEraBarrier(maintenancePool, config.CONSENT_ERA);','').replace('await redis.ping().catch','await Promise.resolve().catch')
  f.write_text(content)
  args=['src/auth/small-clean.test.ts','-t',pattern] if pattern else ['src/lock-sites.test.ts']
  run=sp.run(['../../node_modules/.bin/vitest','run','--no-cache','--no-fsModuleCache','--maxWorkers=1','--no-file-parallelism','--reporter=verbose',*args],cwd=backend,env={**os.environ,'NODE_ENV':'test','YAARIAN_DB_TESTS':'1','YAARIAN_TEST_DATABASE':'yaarian_j3fs_test'},capture_output=True,text=True,timeout=25)
  log=run.stdout+run.stderr
  (scratch/(name+'-proof.log')).write_text(log)
  print(name,run.returncode,'LOADED-'+name in (scratch/'loaded.log').read_text(),flush=True)
 finally:
  f.write_text(original)
  if pattern:suite.write_text(testdb)
probe('twoOnly',clean,'setInterval(trigger, SMALL_CLEAN_INTERVAL_MS)','setTimeout(trigger, SMALL_CLEAN_INTERVAL_MS)','repeats after')
probe('yieldOnce',clean,'await inFlight;','await Promise.resolve();','repeats after')
probe('appNoWait','app','await smallClean?.close();','void smallClean?.close();','buildApp starts')
probe('second',clean,'return updated.rowCount','await db.query("UPDATE account_erasures SET sign_in_hash = NULL WHERE false");\n    return updated.rowCount')
probe('only','friends','function friendshipView','async function extra(db) { await db.query("UPDATE ONLY account_erasures SET sign_in_hash = NULL WHERE false"); }\nfunction friendshipView')
