import subprocess,os,json
from pathlib import Path
d=Path(__file__).resolve().parent
os.chdir(d.parents[1]/"projects/yaarian/apps/mobile")
for name,pattern in [('closed','closed before entry'),('lateClaim','rightful'),('stopOwner','rightful'),('lateCleanup','pending timeout'),('revokeImmediate','pending success'),('cancel','timer cancelled'),('membership','check membership'),('current','check current')]:
 mapper={'/sdkPublication$' if name=='closed' else '/sdkMediaRoom$':str(d/(name+'.ts'))}
 result=subprocess.run(['../../node_modules/.bin/jest','--runInBand','--moduleNameMapper',json.dumps(mapper),'--roots',str(d),'--runTestsByPath',str(d/'delta.test.ts'),'-t',pattern],stdout=subprocess.PIPE,stderr=subprocess.STDOUT,text=True)
 with (d/('probe-'+name+'.log')).open('x') as log:log.write(result.stdout)
 print(name,result.returncode,[line for line in result.stdout.splitlines() if line.startswith('Tests:')],flush=True)
