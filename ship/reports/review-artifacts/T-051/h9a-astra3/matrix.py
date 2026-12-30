"""From the scratch folder. No environment except PATH and explicit test settings for children."""
import os, socket, time, subprocess as sp, fcntl, json, threading
from pathlib import Path
from concurrent.futures import ThreadPoolExecutor
here=Path.cwd()
b=Path("../../projects/yaarian/services/backend").resolve()
url="postgresql://yaarian:yaarian_dev_only@127.0.0.1:5433/yaarian_t051h9a_a3_test"
env=dict(PATH=os.environ["PATH"],DATABASE_URL=url,DEPLOY_ENV="test")
settings=here/"local.env"
settings.write_text("DEPLOY_ENV=test\nDATABASE_URL="+url+"\n")
cmd=["timeout","-k","2","12","node","--env-file="+str(settings),"dist/staff/waiting.js"]
pipe=sp.PIPE
ok=b"urgent_unopened=0 oldest_hours=none about_reader=0 result=ok\n"
wait=b"urgent_unopened=1 oldest_hours=3 about_reader=0 result=waiting\n"
bad=b"line_not_written\n"
def run(label,command=cmd,stdout=pipe,stderr=pipe,environment=env,**kw):
    start=time.monotonic()
    p=sp.run(command,cwd=b,env=environment,stdout=stdout,stderr=stderr,timeout=17,**kw)
    print(label,round(time.monotonic()-start,3),p.returncode,p.stdout,p.stderr)
    return p
def files(code,line):
    for mode in ["ab","r+b"]:
        for room in [0,22,24,len(line)-1,len(line),len(line)+1]:
            path=here/"regular.out"
            path.write_bytes(b"head")
            with path.open(mode) as f:
                f.seek(4)
                p=run((code,mode,room),["prlimit","--fsize="+str(room+4),*cmd],stdout=f)
            data=path.read_bytes()[4:]
            print("received",data)
            assert data==line[:room]
            assert (p.returncode,p.stderr)==((code,b"") if room>=len(line) else (2,bad))
    for device in ["/dev/full","/dev/null"]:
        with open(device,"wb") as f: run(device,stdout=f)
    with open("regular.out","rb") as f: run("read-only",stdout=f)
    run("closed stdout",preexec_fn=lambda:os.close(1))
    for closed in [False,True]:
        a,c=socket.socketpair()
        with a,c:
            if closed: c.close()
            p=run(("socket",closed),stdout=a)
            a.close()
            if not closed: assert c.recv(512)==line
            assert p.returncode==(2 if closed else code)
def full():
    r,w=os.pipe()
    n=fcntl.fcntl(w,fcntl.F_GETPIPE_SZ)
    assert os.write(w,b"."*n)==n
    return r,w,n
def late(delay):
    r,w,n=full()
    e,f,m=full()
    with sp.Popen(cmd,cwd=b,env=env,stdout=w,stderr=f) as p:
        os.close(w)
        os.close(f)
        time.sleep(delay)
        assert os.read(r,n)==b"."*n
        time.sleep(.07)
        assert os.read(e,m)==b"."*m
        print("late",delay,p.wait(timeout=16),os.read(r,512),os.read(e,512))
        os.close(r)
        os.close(e)
def blocking():
    with sp.Popen(cmd,cwd=b,env=dict(env,DATABASE_URL=url+"?sslrootcert=/dev/stdin"),stdin=pipe,stdout=pipe,stderr=pipe) as p:
        start=time.monotonic()
        code=p.wait(timeout=16)
        print("blocked certificate",round(time.monotonic()-start,3),code,p.communicate())
        assert code in [124,137]
def database(marker,cut):
    with socket.socket() as listener:
        listener.bind(("127.0.0.1",0))
        listener.listen()
        listener.settimeout(6)
        alt=url.replace(":5433/",":"+str(listener.getsockname()[1])+"/")
        with ThreadPoolExecutor(1) as task:
            result=task.submit(run,(marker,cut),environment=dict(env,DATABASE_URL=alt))
            client,_=listener.accept()
            with client,socket.create_connection(("127.0.0.1",5433)) as pg:
                def forward():
                    try:
                        while data:=pg.recv(65536): client.sendall(data)
                    except OSError: pass
                threading.Thread(target=forward,daemon=True).start()
                client.settimeout(6)
                while data:=client.recv(65536):
                    if marker==b"X":
                        if data==b"X\x00\x00\x00\x04": break
                    elif marker in data: break
                    pg.sendall(data)
                assert data and marker in data
                if cut: client.close()
                p=result.result()
                try: pg.shutdown(socket.SHUT_RDWR)
                except OSError: pass
                assert (p.returncode,p.stderr,p.stdout)==((0,b"",ok) if marker==b"X" else (2,b"look_failed\n",b""))
def timing():
    preload="data:text/javascript,const all = Promise.all.bind(Promise); Promise.all = (list) => list.length === 4 ? new Promise(() => setInterval(() => {}, 1000)) : all(list);"
    start=["node","--import","tsx","--import",preload,"src/staff/waiting.ts"]
    run("idle hard limit",start)
    def busy():
        end=time.monotonic()+10
        while time.monotonic()<end: pass
    # Put the measured worker and the competing worker on the same CPU.
    cpus=os.sched_getaffinity(0)
    os.sched_setaffinity(0,{min(cpus)})
    try:
        with ThreadPoolExecutor(1) as task:
            task.submit(busy)
            run("contended hard limit",start)
    finally: os.sched_setaffinity(0,cpus)
def modules():
    hook=json.loads(sp.check_output(["node","--input-type=module","-e","import {NO_CHILD} from './loader.mjs';console.log(JSON.stringify(NO_CHILD))"]))
    for args in [[*hook,"src/staff/waiting.ts"],["dist/staff/waiting.js"]]:
        trace="data:text/javascript,import {registerHooks} from 'node:module';import {writeSync} from 'node:fs';registerHooks({load(url,context,next){const result=next(url,context);if(/(waiting|urgent|config|read|budget|db)\\.(ts|js)$|yaarian_shared|packages\\/shared\\/dist\\/index|pg\\/esm\\/index/.test(url))writeSync(2,url+'%5C%5Cn');return result}})"
        p=run("module load",["node","--import",trace,*args])
        assert p.stdout==ok
def fixture(action):
    sp.run(["node","fixture.mjs",action],env=env,check=True)
if __name__=="__main__":
    fixture("init")
    run("README 0",environment=dict(PATH=env["PATH"]))
    run("README 2",environment=dict(env,STAFF_ACCOUNT="bad"))
    modules()
    files(0,ok)
    for delay in [1.36,1.46]: late(delay)
    with open("partial.err","wb") as err:
        run("stderr limit",["prlimit","--fsize=4",*cmd,"arg"],stderr=err)
    print("stderr received",Path("partial.err").read_bytes())
    for marker in [b"",b"FROM reports",b"COMMIT",b"X"]:
        for cut in [False,True]: database(marker,cut)
    timing()
    blocking()
    fixture("seed")
    run("README 1",environment=dict(PATH=env["PATH"]))
    files(1,wait)

