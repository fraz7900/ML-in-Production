from pathlib import Path
import os, subprocess as sp
root=Path.cwd()
scratch=root/'data/j3f-s'
head='b151fff248032f316ab2b7821192fe48ffe79ed0'
base='192a3a5aa806f507d59da4331613a1fabec3b3ee'
ya=root/'projects/yaarian'
be=ya/'services/backend'
os.environ.update(YAARIAN_TEST_DATABASE='yaarian_j3fs_test',YAARIAN_DB_TESTS='1',YAARIAN_T029_S0_FENCE='1',NODE_ENV='test',NPM_CONFIG_CACHE=str(scratch/'npm'))
for k in ['DATABASE_URL','REDIS_URL']:os.environ.pop(k,None)
def run(name,args,cwd=be):
 p=sp.run(args,cwd=cwd,stdout=sp.PIPE,stderr=sp.STDOUT,text=True)
 (scratch/(name+'.log')).write_text(p.stdout)
 print(name,p.returncode, [x.strip() for x in p.stdout.splitlines() if 'LOADED-' in x or 'Tests  ' in x or 'S0 scan' in x][:4],flush=True)
 if p.returncode and 'LOADED-' not in p.stdout:print(p.stdout[-1200:],flush=True)
 return p
sp.run(['git','switch','--detach',head],check=True)
assert sp.check_output(['git','rev-parse','HEAD'],text=True).strip()==head
run('build',['npm','run','build:shared'],ya).check_returncode()
run('typecheck',['npm','run','typecheck'],ya)
vit=['../../node_modules/.bin/vitest','run','--maxWorkers=1','--no-file-parallelism','--no-cache','--no-fsModuleCache']
def js(name,code):
 return run(name,['node','--import','tsx','--input-type=module','-e',code])
db="""
import {Pool} from 'pg';
import {readConfig} from './src/config.ts';
const url=new URL(readConfig().DATABASE_URL);
if(url.hostname!=='127.0.0.1')throw Error('local only');
url.pathname='/postgres';
const admin=new Pool({connectionString:url.href,connectionTimeoutMillis:2500});
"""
js('create',db+"try{await admin.query('CREATE DATABASE yaarian_j3fs_test')}finally{await admin.end()}").check_returncode()
clean='auth/small-clean'
app='app'
lock='lock-sites'
friend='friend-request-answer'
def path(src):return be/('src/'+src+'.ts')
def inject(name,src,old,new,test,pattern=None):
 f=path(src)
 orig=f.read_text()
 assert orig.count(old)==1,(name,orig.count(old))
 marker='LOADED-'+name
 edited=orig.replace(old,new)+'\nconsole.log("'+marker+'");\n'
 try:
  f.write_text(edited)
  p=run(name,vit+['src/'+test+'.test.ts']+(['-t',pattern] if pattern else []))
  print('marker',marker in p.stdout,flush=True)
 finally:f.write_text(orig)
measure=db+"""
import {createAppPool} from './src/app.ts';
import {runSmallCleanOnce} from './src/auth/small-clean.ts';
url.pathname='/yaarian_j3fs_test';
const p=createAppPool(url.href,1);
const c=await p.connect();
let calls=0;const connect=p.connect.bind(p);p.connect=()=>{calls++;return connect()};
const t=Date.now();const warnings=[];
try{await runSmallCleanOnce(p,w=>warnings.push(w));console.log({calls,ms:Date.now()-t,warnings})}
finally{c.release();await p.end();await admin.end()}
calls=0;await runSmallCleanOnce(p,console.log);console.log('ended',calls);
"""
try:
 run('baseline',vit+['src/auth/small-clean','src/friend-request-answer','src/lock-sites','src/talk-log-words'])
 f=path(clean)
 orig=f.read_text()
 try:
  f.write_text(sp.check_output(['git','show',base+':'+str(f.relative_to(root))],text=True))
  js('before',measure)
 finally:f.write_text(orig)
 js('after',measure)
 js('errors',"""
import {runSmallCleanOnce} from './src/auth/small-clean.ts';
for(const mode of ['throw','reject','lost','expiry','set','statement','rollback','commit','normal']){
 let calls=0, releases=[], queries=[], warnings=[];
 const pool={connect(){
  const id=++calls;
  if(mode==='throw')throw Error('no client');
  if(mode==='reject')return Promise.reject(Error('no client'));
  return Promise.resolve({release(err){releases.push([id,!!err])},async query(sql){
   const verb=sql.trim().split(' ')[0];queries.push(id+verb);
   if(id===1){
    if(mode==='lost'&&verb==='BEGIN')throw Object.assign(Error('lost'),{code:'08006'});
    if(mode==='expiry')throw Error('Query read timeout');
    if(mode==='set'&&verb==='SET'||mode==='statement'&&verb==='WITH'||mode==='commit'&&verb==='COMMIT'||mode==='rollback'&&['WITH','ROLLBACK'].includes(verb))throw Error('failure');
   }
   return {rowCount:0}
  }});
 }};
 await runSmallCleanOnce(pool,w=>warnings.push(w));
 console.log(JSON.stringify({mode,calls,releases,queries,warnings}));
}
""")
 js('locks',"""
import {readFileSync} from 'node:fs';
import {s0Violations} from './src/lock-sites.ts';
for(const sql of ['UPDATE T SET x=1','UPDATE T AS e SET x=1','DELETE FROM ONLY T','UPDATE ONLY T SET x=1','UPDATE "T" SET x=1','UPDATE public.T SET x=1','UPDATE /* note */ T SET x=1','INSERT INTO T DEFAULT VALUES','SELECT * FROM T FOR UPDATE','DELETE FROM T']){
 for(const table of ['account_erasures','invitations']){
 const query='await db.query(\x60'+sql.replace('T ', 'T ').replace(/\\bT\\b/g,table)+'\x60);';
 const rules=s0Violations(new Map([['friends.ts',query]])).filter(x=>x.rule.includes(table)).map(x=>x.rule);
 console.log(sql,table,rules.length);
 }}
""")
 inject('noStart',app,'smallClean = startSmallClean(maintenancePool, logging.warnNotice);','',clean,'buildApp starts')
 inject('always',app,'let smallClean: ReturnType<typeof startSmallClean> | undefined;', 'let smallClean: ReturnType<typeof startSmallClean> | undefined = startSmallClean(maintenancePool, logging.warnNotice);',clean,'buildApp starts')
 inject('twoOnly',clean,'setInterval(trigger, SMALL_CLEAN_INTERVAL_MS)','setTimeout(trigger, SMALL_CLEAN_INTERVAL_MS)',clean)
 inject('noAwait',clean,'await inFlight;','',clean,'repeats after')
 inject('yieldOnce',clean,'await inFlight;','await Promise.resolve();',clean)
 inject('appNoWait',app,'await smallClean?.close();','void smallClean?.close();',clean)
 inject('full',clean,'if (connectFailed) return;','',clean,'622:')
 inject('clock','friends','since: since.toISOString()','since: new Date().toISOString()',friend,'280/290')
 inject('epoch','friends','since: since.toISOString()','since: new Date(0).toISOString()',friend)
 inject('noLock',clean,'FOR UPDATE SKIP LOCKED','',lock)
 inject('second',clean,'return updated.rowCount','await db.query("UPDATE account_erasures SET sign_in_hash = NULL WHERE false");\n    return updated.rowCount',lock)
 inject('only','friends','function friendshipView','async function extra(db) { await db.query("UPDATE ONLY account_erasures SET sign_in_hash = NULL WHERE false"); }\nfunction friendshipView',lock)
 inject('noRepeat',clean,'setInterval(trigger, SMALL_CLEAN_INTERVAL_MS)','setInterval(() => {}, SMALL_CLEAN_INTERVAL_MS)',clean,'repeats after')
finally:
 js('drop',db+"try{await admin.query('DROP DATABASE yaarian_j3fs_test')}finally{await admin.end()}").check_returncode()
 sp.run(['git','status','--short'],check=True)
