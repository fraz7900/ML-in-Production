import subprocess as sp,os,sys
from pathlib import Path
top=Path('data/j5-s').absolute()
root=top/'HEAD/projects/yaarian/services/backend'
os.chdir(root)
os.environ.update(TMPDIR=str(top),YAARIAN_TEST_DATABASE='yaarian_j5s_test',YAARIAN_DB_TESTS='1',DEPLOY_ENV='test',NODE_ENV='test')
for k in ['DATABASE_URL','REDIS_URL']:os.environ.pop(k,None)
os.environ['DATABASE_URL']=sp.check_output(['node','--import','tsx','--input-type=module','-e',"""import {readConfig} from './src/config.ts';const u=new URL(readConfig({DEPLOY_ENV:'test'}).DATABASE_URL);if(u.hostname!=='127.0.0.1')throw Error();u.pathname='/yaarian_j5s_test';console.log(u.href)"""],text=True).strip()
def run(log,*tests):
 with (top/(log+'.log')).open('w') as f:
  r=sp.run(['node','../../node_modules/vitest/vitest.mjs','run','--maxWorkers=1','--no-cache','--no-fsModuleCache',*tests],stdout=f,stderr=sp.STDOUT)
 print(log,r.returncode,(top/(log+'.log')).read_text()[-720:])
 return r.returncode
if sys.argv[1]=='faults':
 for name,file,a,b in [('noClean','app','smallClean = startSmallClean(maintenancePool, logging.warnNotice);',''),('noCleanClose','app','smallClean?.close(), eraseLoop?.close()','undefined, eraseLoop?.close()'),('noEraseLog','logging','  ...ERASE_LOG_WORDS,','')]:
  path=Path('src/'+file+'.ts')
  before=path.read_text()
  assert before.count(a)==1
  mark=top/(name+'.mark')
  assert not mark.exists()
  try:
   path.write_text('import {appendFileSync as recordLoaded} from "node:fs"; recordLoaded('+repr(str(mark))+',"loaded");\n'+before.replace(a,b))
   rc=run(name,'src/j5a-together.test.ts')
   assert mark.read_text() and rc==1
  finally:
   path.write_text(before)
   assert sp.check_output(['git','show','HEAD:projects/yaarian/services/backend/'+str(path)],cwd=top)==path.read_bytes()
   print(name,'matches HEAD, git status --short:',repr(sp.check_output(['git','status','--short'],cwd=top)))
elif sys.argv[1]=='finish':
 sp.run(['node','--input-type=module','-e',"""import {Pool} from 'pg';const u=new URL(process.env.DATABASE_URL);if(u.hostname!=='127.0.0.1')throw Error();u.pathname='/postgres';const p=new Pool({connectionString:u.href});await p.query('DROP DATABASE yaarian_j5s_test');await p.end()"""],check=True)
else:sys.exit(run(*sys.argv[1:]))
