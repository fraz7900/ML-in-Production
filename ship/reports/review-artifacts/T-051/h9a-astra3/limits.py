from pathlib import Path
import subprocess as sp,os
b=Path("../../projects/yaarian/services/backend").resolve()
env={"PATH":os.environ["PATH"]}
with open("word.err","wb") as dest:
    p=sp.run(["prlimit","--fsize=4","node","dist/staff/waiting.js","arg"],cwd=b,env=env,stderr=dest,stdout=sp.PIPE)
print("usage, stderr capacity 4",p.returncode,Path("word.err").read_bytes())
p=sp.run(["node","-e","console.error(require('node:fs').readlinkSync('/proc/self/fd/1'));process.stdout.write('line',e=>console.error(e?.code||'written'))"],env=env,preexec_fn=lambda:os.close(1),capture_output=True)
print("Node starting with fd 1 closed",p.returncode,p.stdout,p.stderr)

