from pathlib import Path
import subprocess as sp, json,os,re
d=Path(__file__).resolve().parent
a=d.parents[1]/'projects/yaarian/apps/mobile'
f={};tests={}
def mut(key,which,lo,hi,to='',suite=None):
 path,suites={'A':('SignedInApp.tsx','l6AskedAlready|b9Fixes'),'D':('screens/DiscoveryScreen.tsx','a7qSearchMeet|a7pAnswersAndFinger'),'P':('screens/ProfileScreen.tsx','l6AskedAlready|l5HeldPress|b9Fixes'),'S':('screens/ProfileSetupScreen.tsx','l6AskedAlready|b9Fixes'),'L':('hooks/loaderStore.ts','a7qSearchMeet'),'R':('ui/ReportPanel.tsx','a7nReportAndBlock|walk'),'U':('session/authController.ts','a7n2LateRefusal'),'E':('events/serverEvents.ts','b10LatePoints|b8Guards')}[which]
 lines=(a/'src'/path).read_text().splitlines(True)
 # match whole source to isolate identical statements
 f[key]={'file':path,'from':''.join(lines),'to':''.join(lines[:lo-1])+to+'\n'+''.join(lines[hi:])}
 tests[key]=(path,lo,hi,suite or suites)
mut('lift','U',432,432)
mut('form','R',next(i for i,s in enumerate((a/'src/ui/ReportPanel.tsx').read_text().splitlines(),1) if 'if (isOpen && !formGuard' in s),next(i for i,s in enumerate((a/'src/ui/ReportPanel.tsx').read_text().splitlines(),1) if 'if (isOpen && !formGuard' in s))
mut('frame','E',27,26,'        occurredAt: z.string(),')
mut('dirty','A',130,133,'const [dirty, updateEditDirty]=useState(false);const editDirtyRef={current:dirty};')
for i in [138,157,460]:mut('dirty'+str(i),'A',i,i)
mut('tab','A',494,494,'if(false){')
mut('setup','S',138,138,'useBackDummy') if False else None
mut('back','S',138,138,'<SetupBack onPress={handleBack ?? (()=>{})} />')
mut('loadOK','L',65,70,'if(request<=this.answered)return;')
mut('loadFail','L',82,86,'if(request<=this.answered||this.inFlight.size>0)return;')
for i in [64,78,81,84,96,98,99,101,104,105,126,127,129,133,134]:mut('search'+str(i),'D',i,i)
mut('defer','D',124,128)
mut('newest','D',94,94,'const isNewest=true;')
mut('fail','D',95,95,'const shouldReport=true;')
mut('due','D',103,103,'if(refreshDue.current && pages.current===1){')
mut('pending','D',132,132,'if(latest.current.fail(mine)){')
for i in [91,93,94,112,132,138,139,140,141,240,257]:mut('profile'+str(i),'P',i,i)
mut('status','P',92,92,'const standing=reply.items.some(r=>r.to===profile.accountId);')
mut('conflict','P',137,144,'setNotice(messageFor(failure));')
mut('notice','P',184,184,'<Notice text={notice} live />')
mut('hugeTabText','A',519,519,(a/'src/SignedInApp.tsx').read_text().splitlines()[518].replace('type.small','48'))
(d/'faults.js').write_text('module.exports='+json.dumps(f))
with (d/'table.md').open('w') as report:
 print('| Fault | Source | Target suites | Loaded | Result |\n|---|---|---|---|---|',file=report)
 for key,(path,i,j,suites) in tests.items():
  assert f[key]['from']!=f[key]['to']
  with (d/(key+'.log')).open('w') as log:
   ret=sp.run(['timeout','80','../../node_modules/.bin/jest','--config',str(d/'jest.config.js'),'--runInBand','--forceExit','--noStackTrace','--testTimeout=30000','--testPathPatterns=__tests__/('+suites+')[.]test.ts$'],cwd=a,env=dict(os.environ,FAULT=key,APPSIDE='1'),stdout=log,stderr=sp.STDOUT)
  out=(d/(key+'.log')).read_text(); red=re.search('  ● (.*)',out)
  state='GREEN' if ret.returncode==0 else 'RED '+red[1][:100] if red else 'check log'
  print('|',key,'|',path,i,j,'|',suites.replace('|',', '),'|',('fault '+key+' put in') in out,'|',state.replace('|','/'),'|',file=report,flush=True)
