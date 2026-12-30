from output import cmd,env
import subprocess
from urllib.parse import quote

def run(preload):
    result = subprocess.run(["node","--import","data:text/javascript,"+quote(preload),cmd[1]],env=env,capture_output=True,timeout=11)
    print(result.returncode,result.stdout,result.stderr[:120])
    return result.returncode,result.stdout,result.stderr
failed=(2,b"",b"look_failed\n")
for mod in ["@yaarian/shared","pg","../config.js","./urgent.js"]:
    hook = """import {registerHooks} from 'node:module';
    registerHooks({resolve(spec,ctx,next) {
        if(spec === '%s' && ctx.parentURL?.endsWith('/staff/waiting.js')) throw Error('MARKED_MODULE');
        return next(spec,ctx)
    }})""" % mod
    print(mod)
    assert run(hook)==failed
for code in ["throw Error('MARKED_THROW')","Promise.reject(Error('MARKED_REJECT'))","process.emitWarning('MARKED_WARNING')"]:
    load = """const all=Promise.all.bind(Promise);
    Promise.all=(items)=>{ if(items.length===4) setImmediate(()=>{ %s }); return all(items) }""" % code
    result=run(load)
    if "Warning" not in code: assert result==failed
print("Before entry, preload fails")
run("throw Error('MARKED_PRELOAD')")
print("delay imports 5 seconds")
run("""const all=Promise.all.bind(Promise);
Promise.all=items=>items.length===4?all(items).then(x=>new Promise(r=>setTimeout(()=>r(x),5000))):all(items)""")
