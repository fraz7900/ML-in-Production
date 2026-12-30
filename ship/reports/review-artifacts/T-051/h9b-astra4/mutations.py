"""From the worktree root, under lock b, python3 -B -u data/h9b-review4/mutations.py.
Run Opus's attempt() on one copy at a time. No changes to tracked files.
"""
import importlib.util
from pathlib import Path
import fcntl
import threading
import time

here = Path(__file__).resolve().parent
source = Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/h9b-opus3/faults.py')
spec = importlib.util.spec_from_file_location('faults',source)
f = importlib.util.module_from_spec(spec)
spec.loader.exec_module(f)
f.HERE, f.ROOT = here, here.parents[1]
current = f.show(None,'infra/server/look.sh').splitlines()
old = f.show('83cf89fe1','infra/server/look.sh').splitlines()
diff = {i: (current[i-1],old[i-1]) for i in [7,124,168]}
diff[173] = (current[172]+'\n','')
original = f.show

def run(name,pattern,change=('',''),case=None):
    def show(ref,path):
        text = original(ref,path)
        if path=='scripts/look.test.ts' and case:
            text = case(text)
        return text
    f.show = show
    print(f.attempt(name,*change,['--test-name-pattern='+pattern]),flush=True)

def isolate(text):
    a = text.index('    ...TIMEOUTS.flatMap')
    b = text.index('    { program: "timeout"',a)
    return text[:a]+text[b:]

def slow(text):
    # Simulate the wrapper losing its timeslice after signalling itself,
    # before the assignment. The worker is free to make progress.
    assert text.count('kill -TERM $$; }')==1
    return text.replace('kill -TERM $$; }','kill -TERM $$; sleep 0.4; }')

def contended(mutate):
    def once(text):
        start = text.index('  while (got.out ===')
        end = text.index('  assert.equal(got.code',start)
        return text[:start]+text[end:]
    with open('/run/lock/yaarian-server-look.lock') as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        release = threading.Timer(2,fcntl.flock,args=[lock,fcntl.LOCK_UN])
        release.start()
        try:
            run('default held 2s, retry disabled' if mutate else 'default held 2s',f.DEFAULT,case=once if mutate else None)
        finally:
            release.join()

run('body retained by curl','all well',(' -o /dev/null',''))
run('old mode check','a settings file that is not',diff[124])
run('old set','all well',diff[7])
run('old set, only new helper row','a helper that ignores',diff[7],isolate)
run('old trap alone','a TERM before',diff[168])
run('no pending TERM replay','a TERM before',diff[173])
run('unmodified early case','a TERM before')
run('delayed parent','a TERM before',case=slow)
contended(False)
contended(True)
for fault in f.DEFAULT_FAULTS[1:]:
    run(fault[0],f.DEFAULT,fault[1:])
run('no project flock','a second look',(' && flock -n 9',''))
