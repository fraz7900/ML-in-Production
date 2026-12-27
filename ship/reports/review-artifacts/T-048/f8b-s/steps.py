from pathlib import Path
import subprocess, os, sys
here=Path(__file__).resolve().parent
app=here.parents[1]/'projects/yaarian/apps/mobile'
def check(label,mode,tests,pattern=None,extend=False):
 cmd=['../../node_modules/.bin/jest','--no-cache','--runInBand','--config',str(here/'checks.config.js'),'--verbose','--silent=false']
 if pattern:cmd+=['-t',pattern]
 cmd+=['--runTestsByPath']+[str(here/(t+'.test.ts')) if t in ['q1','q4','probe','w','x','flows'] else '__tests__/'+t+'.test.ts' for t in tests]
 with (here/(label+'.log')).open('w') as log:
  r=subprocess.run(cmd,cwd=app,env=dict(os.environ,MODE=mode,EXTEND='yes' if extend else ''),stdout=log,stderr=subprocess.STDOUT)
 print(label,r.returncode,flush=True)
if __name__=='__main__':
 for mode in sys.argv[1:]:
  check('extra-'+mode,mode,['f8bReportWords','f9ProfileLines'],'Astra',True)
