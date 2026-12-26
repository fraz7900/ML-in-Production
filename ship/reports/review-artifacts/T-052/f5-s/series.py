from pathlib import Path
import subprocess as sp,os,json,sys
p=Path(__file__).resolve().parent
root=p.parents[1]/"projects/yaarian"
a=root/"apps/mobile"
def go(name,cmd,cwd=a,**env):
    with (p/(name+".log")).open("w") as out:
        code=sp.call(cmd,env={**os.environ,**env},cwd=cwd,stdout=out,stderr=sp.STDOUT)
    s=(p/(name+".log")).read_text()
    print(name,code,[l for l in s.splitlines() if l.startswith(("fault ","Tests:","Test Suites:"))],flush=True)
def run(name,pattern,**env):
    go(name,[str(root/"node_modules/.bin/jest"),"--config",str(p/"jest.config.js"),"--runInBand","--no-cache","--forceExit","--testTimeout=90000",pattern],**env)
suite="__tests__/(a7bFixes|deleteAccount|f5App).test"
for key in sys.argv[1:]:
    if key=="type": go("type",["npm","run","typecheck"],root)
    elif key=="test":run("touched",suite,APPSIDE="1")
    elif key=="faults":
        for f in json.loads(sp.check_output(["node","-p","JSON.stringify(Object.keys(require('./faults.js')))"],cwd=p)):
            run(f,suite,APPSIDE="1",FAULT=f)
    elif key=="probe":run(key,"f5-s/probe.test")
    elif key=="base":run(key,"f5-s/probe.test",BASE="1")

