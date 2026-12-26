import os,sys,subprocess as sp,json
from pathlib import Path
d=Path('data/j3g-S').resolve()
ya=Path('projects/yaarian')
be=ya/'services/backend'
db='yaarian_j3gs_b_test' if sys.argv[1]=='green' else 'yaarian_j3gs_test'
os.environ.update(YAARIAN_TEST_DATABASE=db,YAARIAN_DB_TESTS='1',YAARIAN_T029_S0_FENCE='1',NODE_ENV='test')
for key in ('DATABASE_URL','REDIS_URL'):os.environ.pop(key,None)
def run(name,cmd,cwd=be):
 p=sp.run(cmd,cwd=cwd,text=True,stdout=sp.PIPE,stderr=sp.STDOUT)
 (d/(name+'.log')).write_text(p.stdout)
 print(name,p.returncode,[s.strip() for s in p.stdout.splitlines() if 'Tests  ' in s or 'S0 scan' in s or 'AssertionError' in s][:4],flush=True)
 if p.returncode and 'Tests  ' not in p.stdout:print(p.stdout[-700:],flush=True)
 return p
vit=['../../node_modules/.bin/vitest','run','--maxWorkers=1','--no-file-parallelism','--no-cache','--no-fsModuleCache']
def js(name,code):return run(name,['node','--import','tsx','--input-type=module','-e',code])
admin="""import {Pool} from 'pg';import {readConfig} from './src/config.ts';const url=new URL(readConfig().DATABASE_URL);
if(url.hostname!=='127.0.0.1')throw Error('local only');url.pathname='/postgres';
const admin=new Pool({connectionString:url.href,connectionTimeoutMillis:2500});"""
if sys.argv[1]=='green':
 run('green',vit+['src/index-shutdown','src/auth/small-clean','src/friend-request-answer','src/stop-shutdown','src/lock-sites','src/upgrade.test.ts','src/logging'])
elif sys.argv[1]=='drop':
 js('drop',admin+"""try{for(const name of ['yaarian_j3gs_test','yaarian_j3gs_b_test']){
 url.pathname='/'+name;const pool=new Pool({connectionString:url.href});
 console.log(name,(await pool.query("SELECT nspname FROM pg_namespace WHERE nspname LIKE 'suite%'")).rows);
 await pool.end()}
 await admin.query("DROP DATABASE yaarian_j3gs_test");await admin.query("DROP DATABASE yaarian_j3gs_b_test")}finally{await admin.end()}""").check_returncode()
