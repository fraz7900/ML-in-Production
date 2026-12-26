from pathlib import Path
import json
r=Path('/home/fraz79/projects/paseo-trial-repo/data/reviews')
d=Path(__file__).resolve().parent
src='projects/yaarian/apps/mobile/src/'
def result(t,summary,rows):
 prior={}
 for f in [f't{t}-last3-astra-r2.json',f't{t}-last4-opus-r3.json' if t in ('052','054') else f't{t}-app-astra-r1.json']:
  if (r/f).exists():
   for x in json.load(open(r/f))['findings']: prior[int(x['id'].split('-')[-1])]=x
 findings=[]
 for k,status,line,evidence,test,*new in rows:
  if new:
   file,title,severity,kind=new
   x={'id':f'F-T-{t}-{k}','class':kind,'title':title,'severity':severity,'file':src+file}
  else:x=prior[k]
  tag=x['evidence'].split(']')[0]+']' if 'evidence' in x else '[ordinary mistake]'
  x.update(line=line,status=status,decision=None,evidence=tag+' '+evidence,test=test)
  findings.append(x)
 out=dict(summary=summary+' Fresh Astra S at d39141f37b835e3ddd2fc26f28951e9687c4af68 vs de22ac49, mobile only. Shared build, mobile typecheck and 335 tests in seven changed suites passed. Serial simulated checks, no device or full rerun. Logs in data/last5-astra/.',findings=findings)
 (d.parent/('t'+t+'-last5-astra.json')).write_text(json.dumps(out,indent=2,ensure_ascii=False)+'\n')
fixed='fixed'
opened='open'
artifact='ship/reports/review-artifacts/T-051/last5-astra/'
