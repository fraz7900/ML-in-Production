from prior import *
import os
os.chdir(pathlib.Path(__file__).resolve().parent)
src="projects/yaarian/apps/mobile/src/"
root="data/last3-astra/"
def record(task,verdict,summary,notes,extra=[]):
 a=json.loads((p/f"t0{task}-last3-opus-r2.json").read_text())
 rows=[]
 for r in a['findings']:
  n=int(r['id'].split('-')[-1])
  msg=notes[n]
  opened=msg.startswith('!')
  r['status']='open' if opened else 'fixed'
  r['decision']=None
  if msg.startswith('!!'):r['severity']='MAJOR'
  r['evidence']=r['evidence'].split(']')[0]+'] '+msg.lstrip('!')
  r['test']=root+('app-last-q/q/astra.test.ts and meet.log' if (task,n) in [(48,579),(48,662),(52,456),(54,73)] else 'touched.log, probes.log, meet.log and source inspection')
  rows.append(r)
 for num,sev,cls,path,line,title,why,test in extra:
  rows.append(dict(id=f'F-T-0{task}-{num}',severity=sev,status='open',decision=None,file=src+path,line=line,title=title,evidence='[ordinary mistake] '+why,test=root+test,**{'class':cls}))
 assert (verdict=='FAIL')==any(r['status']!='fixed' and r['severity']!='MINOR' and r['class'] in ['new','regression'] for r in rows)
 result=dict(summary=f'{verdict}. T-0{task} da1d7c6a..de22ac49, fresh Astra round 2. '+summary+' Mobile typecheck and all 467 changed-suite tests passed. Real React, simulated transports. See data/last3-astra/README.md and table.md for commands, older tests and individual faults. No device, live backend, native speech or full suite rerun.',findings=rows)
 pathlib.Path(f'../t0{task}-last3-astra-r2.json').write_text(json.dumps(result,indent=2,ensure_ascii=False)+'\n')
