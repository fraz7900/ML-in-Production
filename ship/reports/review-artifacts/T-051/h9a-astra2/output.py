"""Run from services/backend with DATABASE_URL set to the migrated local review database."""
import fcntl
import os
from pathlib import Path
import resource
import subprocess
import sys
import time
from urllib.parse import urlparse

url = os.environ["DATABASE_URL"]
parsed = urlparse(url)
assert (parsed.hostname, parsed.port, parsed.path) == ("127.0.0.1", 5433, "/yaarian_t051h9a_a2_test")
env = dict(PATH=os.environ["PATH"], DATABASE_URL=url, DEPLOY_ENV="test")
cmd = ["node", "dist/staff/waiting.js"]
scratch = Path("../../../../data/h9a-astra2")
ok = b"urgent_unopened=0 oldest_hours=none about_reader=0 result=ok\n"
def short():
    with (scratch/"limited.log").open("wb") as dest:
        p = subprocess.run(cmd, env=env, stdout=dest, stderr=subprocess.PIPE, timeout=11,
                           preexec_fn=lambda: resource.setrlimit(resource.RLIMIT_FSIZE, (22,22)))
    data = (scratch/"limited.log").read_bytes()
    print("regular file limit 22", p.returncode, data, p.stderr)
    assert p.returncode == 2 and p.stderr == b"line_not_written\n"
def fill():
    r,w = os.pipe()
    n = fcntl.fcntl(w, fcntl.F_GETPIPE_SZ)
    assert os.write(w,b"."*n)==n
    return r,w,n
def late():
    r,w,n = fill()
    e,f,m = fill()
    with subprocess.Popen(cmd,env=env,stdout=w,stderr=f) as p:
        os.close(w)
        os.close(f)
        time.sleep(1.36)
        assert os.read(r,n)==b"."*n
        time.sleep(.07)
        assert os.read(e,m)==b"."*m
        code = p.wait(timeout=11)
        out,err = os.read(r,512),os.read(e,512)
        print("late drain",code,out,err)
        assert (code,out,err) in [(0,ok,b""),(2,b"",b"line_not_written\n"),(2,b"",b"")]
def stuck():
    # Same as an unwritten named pipe, without a file to clean up.
    altered = dict(env,DATABASE_URL=url+"?sslrootcert=/dev/stdin")
    with subprocess.Popen(cmd,env=altered,stdin=subprocess.PIPE,stdout=subprocess.PIPE,stderr=subprocess.PIPE) as p:
        try:
            p.wait(timeout=10.5)
        except subprocess.TimeoutExpired:
            p.kill()
        out,err=p.communicate()
        print("blocked certificate read",p.returncode,out,err)
        assert (p.returncode,out,err)==(2,b"",b"look_failed\n")
if __name__=="__main__":
    {"short":short,"late":late,"stuck":stuck}[sys.argv[1]]()
