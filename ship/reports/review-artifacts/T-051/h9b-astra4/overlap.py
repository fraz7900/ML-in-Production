"""From worktree root under lock b, python3 -B -u data/h9b-review4/overlap.py.
F-T-051-1120. A first look is finishing its last HTTP call. Start a second
look using another private file for the same set while both locks are held.
"""
import fcntl
import importlib.util
from pathlib import Path
import time

here = Path(__file__).resolve().parent
prev = Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051/h9b-opus3/probe.py')
spec = importlib.util.spec_from_file_location('probe',prev)
probe = importlib.util.module_from_spec(spec)
spec.loader.exec_module(probe)
probe.HERE = here
look = here.parents[1] / 'projects/yaarian/infra/server/look.sh'
project = 'yaarian-set-rev9-astra4'
failed = []
for timer in ['timeout','gnutimeout']:
    service = probe.Service(slow=.035)
    try:
        w = probe.World(project=project,tools=probe.with_timeout(timer),service=service)
        # Mark the start of the final well call. The HTTP service takes 35 ms
        # for each reply, allowing an ordinary second look time to be refused.
        w.tool('curl',r"""#!/bin/bash
IFS= read -r config
case "$config" in */well*) echo started > DIR/last ;; esac
printf '%s\n' "$config" | /usr/bin/curl "$@"
""")
        other = w.dir / 'other'
        data = w.file.read_bytes()
        for size in [len(data),9999,len(data),9999]:
            other.write_bytes(b'\n'*(size-len(data))+data)
            other.chmod(0o600)
            service.calls.clear()
            (w.dir/'last').write_text('')
            first = w.start(look=look)
            probe.wait_for(w.dir/'last')
            with open('/run/lock/'+project+'-look.lock') as lock:
                try:
                    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
                except BlockingIOError:
                    t = time.monotonic()
                    second = w.start(str(other),look=look)
                    assert first.poll() is None
                else:
                    raise AssertionError('fixture missed the lock')
            first.communicate(timeout=5)
            end = time.monotonic()
            out,err = second.communicate(timeout=5)
            print(timer,size,'first',first.returncode,round(end-t,3),'second',second.returncode,
                  round(time.monotonic()-t,3),'lock refused',out==b'lock not ok\n',service.names())
            assert not err and first.returncode==0
            if second.returncode!=1 or out!=b'lock not ok\n' or len(service.calls)!=3:
                failed.append((timer,size))
    finally:
        service.http.shutdown()
        service.http.server_close()
        w.folder.cleanup()
assert not failed, failed
