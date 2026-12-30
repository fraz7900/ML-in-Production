"""Single starts with fresh TMPDIRs, observing all child threads and shared FIFO flags. Run in scratch under lock b."""
from pathlib import Path
from matrix import env, b, here
import os, time, fcntl, json, subprocess as sp, tempfile
hook=json.loads(sp.check_output(["node","--input-type=module","-e","import {NO_CHILD} from './loader.mjs';console.log(JSON.stringify(NO_CHILD))"]))
tsx=["--import","tsx"]
def fresh():
    return Path(tempfile.mkdtemp(prefix="c",dir=here))
def start(label,loader):
    tmp=fresh()
    path=tmp/"pipe"
    os.mkfifo(path)
    r=os.open(path,os.O_RDWR|os.O_NONBLOCK)
    w=os.open(path,os.O_WRONLY)
    n=fcntl.fcntl(r,fcntl.F_GETPIPE_SZ)
    assert os.write(r,b"x"*n)==n
    t=time.monotonic()
    log=[]
    children=set()
    with sp.Popen(["node",*loader,"src/staff/waiting.ts"],cwd=b,env=dict(env,TMPDIR=str(tmp)),stdin=sp.DEVNULL,stdout=w,stderr=w) as p:
        while p.poll() is None:
            dt=time.monotonic()-t
            if dt>=6:
                p.kill()
                p.wait()
                break
            state="nonblock" if fcntl.fcntl(w,fcntl.F_GETFL)&os.O_NONBLOCK else "blocking"
            if not log or log[-1][1]!=state: log.append((round(dt,3),state))
            if dt<1.5:
                try:
                    for f in Path("/proc",str(p.pid),"task").glob("*/children"):
                        for pid in f.read_text().split():
                            name=Path("/proc",pid,"comm").read_text().strip()
                            if name not in children:
                                children.add(name)
                                log.append((round(dt,3),name))
                except OSError: pass
            time.sleep(.003 if dt<1.5 else .04)
    os.close(w)
    os.close(r)
    print(label,tmp.name,"HUNG" if p.returncode==-9 else p.returncode,round(time.monotonic()-t,3),log,"cache files",len(list(tmp.glob("tsx-*/*"))),flush=True)
for label,loader in [("old",tsx),("new",hook)]:
    for i in range(5):
        start(label,loader)
tmp=fresh()
dest=tmp/"limited.out"
dest.write_bytes(b"x"*(4000000-24))
with dest.open("ab") as f:
    result=sp.run(["prlimit","--fsize=4000000","node",*tsx,"src/staff/waiting.ts"],cwd=b,env=dict(env,TMPDIR=str(tmp)),stdout=f,stderr=sp.PIPE,timeout=14)
sizes=[p.stat().st_size for p in tmp.rglob("*") if p.is_file() and p!=dest]
print("cold file",result.returncode,result.stderr,dest.stat().st_size,dest.read_bytes()[-24:],"other files",len(sizes),"largest",max(sizes,default=0))

