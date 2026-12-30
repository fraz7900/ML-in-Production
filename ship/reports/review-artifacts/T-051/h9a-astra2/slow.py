from output import cmd,env
import subprocess
from urllib.parse import quote
import time
# Load normally. Hold the four imports until the indicated point after entry.
# Model pool.end resolving 400 ms later, after PostgreSQL has already committed.
for delay in [7000,7750]:
    preload="""const all=Promise.all.bind(Promise);
    Promise.all=items=>{
        if (items.length!==4) return all(items);
        const delay=new Promise(resolve=>setTimeout(resolve,%d));
        return all(items).then(async mods=>{
            const pool=mods[1].Pool.prototype;
            const end=pool.end;
            pool.end=async function(){
                process.stderr.write("test: closing pool after result\\n");
                await end.call(this);
                await new Promise(resolve=>setTimeout(resolve,400));
            };
            await delay;
            return mods;
        })
    }""" % delay
    start=time.monotonic()
    r=subprocess.run(["node","--import","data:text/javascript,"+quote(preload),cmd[1]],env=env,capture_output=True,timeout=11)
    print(delay,time.monotonic()-start,r.returncode,r.stdout,r.stderr,flush=True)
