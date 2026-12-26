import json, os, subprocess as sp, sys
from pathlib import Path
d=Path(__file__).resolve().parent
be=Path('projects/yaarian/services/backend')
os.environ.update(YAARIAN_TEST_DATABASE='yaarian_j3hs_test',YAARIAN_DB_TESTS='1',YAARIAN_T029_S0_FENCE='1',NODE_ENV='test',TMPDIR=str(d))
for k in ['DATABASE_URL','REDIS_URL']:os.environ.pop(k,None)
def run(name,cmd):
 p=sp.run(cmd,cwd=be,text=True,stdout=sp.PIPE,stderr=sp.STDOUT)
 (d/(name+'.log')).write_text(p.stdout)
 print(name,p.returncode,[s.strip() for s in p.stdout.splitlines() if any(w in s for w in ['Tests  ','S0 scan','AssertionError','Error:','FAIL '])][:5],flush=True)
 if 'Tests  ' not in p.stdout:print(p.stdout[-500:],flush=True)
 return p
def js(name,code):return run(name,['node','--import','tsx','--input-type=module','-e',code])
admin="""import {Pool} from 'pg';import {readConfig} from './src/config.ts';const url=new URL(readConfig().DATABASE_URL);
if(url.hostname!=='127.0.0.1')throw Error('local only');url.pathname='/postgres';
const admin=new Pool({connectionString:url.href,connectionTimeoutMillis:2500});"""
vit=['../../node_modules/.bin/vitest','run','--maxWorkers=1','--no-file-parallelism','--no-cache','--no-fsModuleCache']
s='stop-shutdown.test'
i='index-shutdown.test'
proof=d/'loaded.log'
def fault(name,file,a,b,test,pattern):
 before=proof.read_text() if proof.exists() else ''
 os.environ['CASE']=json.dumps(dict(name=name,file=file,a=a,b=b,proof=str(proof)))
 run(name,vit+['--config',str(d/'config.mjs'),'src/'+test+'.ts','-t',pattern])
 print('load marks',proof.read_text()[len(before):].splitlines(),'dirs',list(d.glob('yaarian-j3h-*')),flush=True)
def child(name,a,b,pattern):
 key=' + instrumented),'
 edit=' + '+json.dumps('import {appendFileSync as proofChild} from "node:fs";proofChild('+json.dumps(str(proof))+',"child-'+name+'\\n");')+' + instrumented.replace('+json.dumps(a)+',()=>'+json.dumps(b)+')),'
 assert (be/'src/index.ts').read_text().count(a)==1
 fault(name,i,key,edit,i,pattern)
if __name__=='__main__':
 js('check',admin+"""try{console.log((await admin.query("SELECT datname FROM pg_database WHERE datname = 'yaarian_j3hs_test'")).rows)}finally{await admin.end()}""").check_returncode()
 try:
  run('touched',vit+['src/lock-sites','src/index-shutdown','src/stop-shutdown','src/upgrade.test.ts','src/auth/small-clean'])
  js('postgres',admin+"""url.pathname='/yaarian_j3hs_test'; const p=new Pool({connectionString:url.href,max:1});try{
   for(const t of ['invitations','account_erasures']){
    await p.query('CREATE TEMP TABLE '+t+'(id int)');
    for(const q of ["SELECT '--'; DELETE FROM "+t+" WHERE false","SELECT '--' FROM "+t,"SELECT '/*'; DELETE FROM "+t+" WHERE false; SELECT '*/'","SELECT '--;' FROM "+t]){
     const res=await p.query(q); console.log(q,[res].flat().map(r=>r.command))
    }
   }
  }finally{await p.end();await admin.end()}""")
  fault('oldOrder','lock-sites','sqlStatements(code, (sql) => unescaped(stripSqlComments(sql)))','sqlStatements(code, unescaped).map(s=>({...s,text:stripSqlComments(s.text)}))','lock-sites.test','530:')
  fault('clock',i,'const made = await fetch','Date.now = () => 1798243220313; const made = await fetch',i,'falls silent')
  child('zero','exit(1);\n    });','exit(0);\n    });','531:')
  for name,after in [('fiveSeconds','setTimeout(() => process.exit(code), 5_000).unref();'),('noFallback','')]:
   child(name,'setTimeout(() => process.exit(code), 2_000).unref();',after,'falls silent')
  fault('slowHealthy','index-shutdown.test','closeApp().finally','closeApp().then(()=>new Promise(r=>setTimeout(r,2100))).finally',i,'healthy SIGTERM')
  fault('delay','delivery','await revocations.listen();','await new Promise(r=>setTimeout(r,5100)); await revocations.listen();',s,'463:')
  fault('duplicate','auth/revocations','LISTEN $'+'{this.also.channel}','LISTEN yaarian_session_revocation',s,'463:')
  fault('retained','app','upgraded.delete(socket)','false','upgrade.test','471:')
  fault('noAnswer',s,'"x".repeat(4 * 1024 * 1024)','new Promise(() => {})',s,'481/451')
  fault('noSilence',i,'proxy.silence();','',i,'falls silent')
  fault('writeFail',i,'await writeFile(preloadPath, preload);','throw new Error("simulated write failure");',i,'healthy SIGTERM')
 finally:
  js('drop',admin+"""url.pathname='/yaarian_j3hs_test';const p=new Pool({connectionString:url.href});
  try{console.log('remaining schemas',(await p.query("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'suite%'")).rows)}finally{await p.end()}
  try{console.log((await admin.query("DROP DATABASE yaarian_j3hs_test")).command)}finally{await admin.end()}""").check_returncode()
