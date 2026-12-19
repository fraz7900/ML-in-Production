# Run like s2-astra-mutations.py in a scratch copy, after copying all reviewer tests to __tests__.
import subprocess as sp, os
from pathlib import Path
def run(name,pattern='30[78] '):
    print(name,flush=True)
    print('status',sp.run([os.environ['P']+'/node_modules/.bin/jest','--runInBand','s2-astra-guards','-t',pattern]).returncode,flush=True)
run('head')
run('retention','309 ')
for path,orig,mut in [('sync/sessionScope.ts','scope?.close();',''),('sync/sessionScope.ts','SIGN_OUT_DRAIN_MS = 5_000','SIGN_OUT_DRAIN_MS = 50_000'),('viewmodel/consentSync.ts','this.unsubscribe?.();',''),('session/authController.ts','this.hooks.opened(session);\n      const generation','const generation')]:
    file=Path('src')/path
    old=file.read_text()
    assert orig in old
    try:
        file.write_text(old.replace(orig,mut,1))
        run('mutate '+orig)
    finally: file.write_text(old)
