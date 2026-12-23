from pathlib import Path
import json,os,subprocess
d=Path(__file__).resolve().parent
mobile=d.parents[1]/'projects/yaarian/apps/mobile'
os.chdir(mobile)
mapper={}
for name in ['sdkMediaRoom','sdkPublication','liveKitStats']:
 src=subprocess.check_output(['git','show','7e33cb3d:projects/yaarian/apps/mobile/src/calls/'+name+'.ts'],text=True)
 src=src.replace('from "./','from "'+str(mobile/'src/calls')+'/')
 path=d/(name+'.r1.ts')
 with path.open('x') as out:out.write(src)
 mapper['/'+name+'$']=str(path)
subprocess.run(['../../node_modules/.bin/jest','--runInBand','--moduleNameMapper',json.dumps(mapper),'--runTestsByPath',*['__tests__/'+t+'.test.ts' for t in ['astraCoverage','pr194AstraR1','astraOwnership']]])
