from pathlib import Path
import os, sys, subprocess, datetime, uuid
here = Path(__file__).resolve().parent
root = here.parents[1]
backend = root / "projects/yaarian/services/backend"
env = dict(os.environ, YAARIAN_DB_TESTS="1", DEPLOY_ENV="test", YAARIAN_TEST_DATABASE="yaarian_srv4s_test", TMPDIR=str(here), YAARIAN_T029_S0_FENCE="1")
for key in ["REDIS_URL","DATABASE_URL"]:
    env.pop(key,None)
def now():
    return datetime.datetime.now().astimezone().isoformat()
def run(label, *args):
    with (here/(label+".log")).open("w") as out:
        print(now(),args,file=out,flush=True)
        result=subprocess.run(["../../node_modules/.bin/vitest","run","--maxWorkers=1","--no-fsModuleCache","--reporter=verbose",*args], cwd=backend,env=env,stdout=out,stderr=subprocess.STDOUT)
        print(now(),"exit",result.returncode,"leftover folders",list(here.glob("yaarian-j3h-*")),file=out)
        print(label,result.returncode,now(),flush=True)
def change(label,name,patches,*args):
    path=backend/"src"/name
    original=path.read_bytes()
    assert original==subprocess.check_output(["git","show","HEAD:"+str(path.relative_to(root))],cwd=root)
    source=original.decode()
    token=uuid.uuid4().hex
    marker=here/(label+".loaded")
    for before,after in patches:
        assert source.count(before)==1,before
        source=source.replace(before,after)
    source='import {writeFileSync as srv4mark} from "node:fs"; srv4mark("'+str(marker)+'","'+token+'");\n'+source
    try:
        path.write_text(source)
        run(label,*args)
        assert marker.read_text()==token
    finally:
        path.write_bytes(original)
        assert path.read_bytes()==original
    print(label,"loaded and restored",token,flush=True)
app="src/app.test.ts"
lock="src/lock-sites.test.ts"
shutdown="src/index-shutdown.test.ts"
if __name__=="__main__":
    for mode in sys.argv[1:]:
        if mode=="green": run(mode,shutdown,lock,app)
        elif mode=="case": change(mode,"lock-sites.ts",[(r"/\bINSERT\b/i.test(remaining)",r"/\bINSERT\b/.test(remaining)")],lock)
        elif mode=="start": change(mode,"app.ts",[("if (closing) return;\n      timer =", "if (closing || options.maintenance) return;\n      timer =")],app)
        elif mode=="order": change(mode,"index-shutdown.test.ts",[("errors.push(error);\n        canWaitForChild", "errors.unshift(error);\n        canWaitForChild")],shutdown,"-t","582:")
        else: raise ValueError(mode)
