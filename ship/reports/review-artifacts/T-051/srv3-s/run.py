import subprocess, os, sys, pathlib, time
base=pathlib.Path(__file__).resolve().parent
os.chdir(base.parents[1]/'projects/yaarian/services/backend')
def run(name,tests,**opts):
 print('start',name,flush=True)
 with open(base/(name+'.log'),'w') as f:
  p=subprocess.run(['../../node_modules/.bin/vitest','run','--no-fsModuleCache','--no-cache','--maxWorkers=1','--config','../../../../data/srv3-s/config.mjs',*tests.split()],stdout=f,stderr=f,env=dict(os.environ,YAARIAN_TEST_DATABASE='yaarian_srv3s_test',DEPLOY_ENV='test',**opts))
 print(name,p.returncode,flush=True)
if __name__=='__main__':
 if sys.argv[1]=='p1':
  run('p1db','friend-request-answer line-block',EXTRA='friend-request-answer')
  for fault in ['since','handle']:run(fault,'friend-request-answer',FAULT=fault)

