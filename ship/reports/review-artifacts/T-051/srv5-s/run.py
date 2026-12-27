import subprocess as sp,os,time,re,sys
from pathlib import Path
scratch=Path(__file__).resolve().parent
os.chdir(scratch.parents[1]/"projects/yaarian")
env=dict(os.environ,YAARIAN_TEST_DATABASE="yaarian_srv5s_test",DEPLOY_ENV="test",YAARIAN_DB_TESTS="1",YAARIAN_T029_S0_FENCE="1",NO_COLOR="1")
for key in ("DATABASE_URL","REDIS_URL","FORCE_COLOR"):env.pop(key,None)
def run(label,files,pattern="",fault="",cpu=None,config="vitest.config.mjs"):
    args=["node","node_modules/vitest/vitest.mjs","run","--config",str(scratch/config),"--reporter=verbose"]
    args+=["services/backend/src/"+f+".test.ts" for f in files]
    if pattern: args+=["-t",pattern]
    if cpu!=None:args=["taskset","-c",str(cpu)]+args
    begin=time.monotonic()
    load=os.getloadavg()
    p=sp.run(args,env=dict(env,SRV5_FAULT=fault),text=True,stdout=sp.PIPE,stderr=sp.STDOUT,timeout=240)
    out=re.sub(r"\x1b\[[0-9;]*m","",p.stdout)
    markers=out.count("REACHED "+fault) if fault else 0
    details=" | ".join(s.strip() for s in out.splitlines() if re.match(r"\s*(?:Tests +\d|STATE |APP |AssertionError:|Error:|FastifyError:)",s))[:600]
    summary=f"{label} exit={p.returncode} reached={markers} {time.monotonic()-begin:.2f}s load {load[0]:.2f} -> {os.getloadavg()[0]:.2f} {details}"
    (scratch/(label+".log")).write_text(summary+"\n"+out)
    print(summary,flush=True)
    if fault and not markers:raise RuntimeError("fault was not reached")
    if not fault and p.returncode:print(out[-1500:])
    return p.returncode
if __name__=="__main__":
    tests=[
        ("swap","reports the S0 rules"),("591","591:"),("601","601:"),("601-all","601:"),("601-seq","601:"),
        ("602","602:"),("610","610:"),("661","601:"),("662","610:"),("wrong-job","601:"),
        ("660","601:.*small cleaning"),("660","602:"),("660","610:"),
        ("proxy-error","601:.*small cleaning"),("second-close","602:|610:"),("late-job","610:"),
        ("655-combined","601:.*small cleaning"),("655-close","601:.*small cleaning"),
        ("655-start","601:.*small cleaning"),("655-start","602:"),("655-start","610:")]
    for f,pattern in tests:
        label=f+("-"+pattern[:3] if f in ("660","655-start") else "")
        if len(sys.argv)>1 and label not in sys.argv[1:]:continue
        file={"swap":"lock-sites","591":"app"}.get(f,"j5a-together")
        run(label,[file],pattern+"|observer after teardown",f)

