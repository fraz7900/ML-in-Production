# From scratch mobile with HEAD harness and s2-astra-ui.test.ts
from pathlib import Path
import os, subprocess as sp
files=['screens/ConsentToggle.tsx','viewmodel/consentSync.ts','sync/resource.ts']
def run(label):
    print(label,flush=True)
    print('exit',sp.run([os.environ['P']+'/node_modules/.bin/jest','--runInBand','s2-astra-ui']).returncode,flush=True)
run('head')
old={p:p.read_bytes() for p in [Path('src')/f for f in files]}
try:
    for p in old: p.write_bytes(sp.check_output(['git','show','origin/main:projects/yaarian/apps/mobile/'+str(p)]))
    run('main UI, consentSync, resource with head test support')
finally:
    for p,b in old.items(): p.write_bytes(b)
