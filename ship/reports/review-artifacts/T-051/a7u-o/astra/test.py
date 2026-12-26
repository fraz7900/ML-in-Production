from pathlib import Path
import subprocess as sp, os,json
d=Path(__file__).resolve().parent
app=d.parents[1]/'projects/yaarian/apps/mobile'
def run(name,match,**env):
 with open(d/(name+'.log'),'w') as f:
  rc=sp.call(['../../node_modules/.bin/jest','--config',str(d/'jest.config.js'),'--runInBand','--forceExit','--no-cache','--testTimeout=180000',match],cwd=app,stdout=f,stderr=f,env={**os.environ,**env})
 print(name,rc,flush=True)
if __name__=='__main__':
 p=d/'jest.config.js'
 p.write_text(p.read_text().replace('t-041-197-review-opus','t-[^/]+-review-opus'))
 run('touched','__tests__/(a7rSearchProfile|a7sFinal|a7sRefusalAndOutbox|a7sRound2|l6AskedAlready|p2LandByAnswer|unknownFields).test',APPSIDE='1')
 with open(d/'type.log','w') as f:print('typecheck',sp.call(['npm','run','typecheck'],cwd=app,stdout=f,stderr=f))
 for name,[file,src,dst,suite] in json.loads((d/'cases.json').read_text()).items():
  assert (app/'src'/file).read_text().count(src)==1,name
  (d/'faults.js').write_text('module.exports='+json.dumps({name:dict(file=file,from_=src,to=dst)}).replace('"from_"','"from"'))
  run(name,'__tests__/('+suite+').test',APPSIDE='1',FAULT=name)
  assert 'fault '+name+' put in' in (d/(name+'.log')).read_text(),name
 (d/'faults.js').write_text('module.exports={}')
