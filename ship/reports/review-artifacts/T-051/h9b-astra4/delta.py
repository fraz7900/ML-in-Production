"""Run from the review worktree root under lock b, python3 -B -u data/h9b-review4/delta.py.
Uses the saved round 3 harnesses, only with their local stand-ins.
"""
from pathlib import Path
from tempfile import TemporaryDirectory
from types import SimpleNamespace
import importlib.util
import fcntl
import os
import signal
import subprocess
import threading
import time

prior = Path('/home/fraz79/projects/paseo-trial-repo/ship/reports/review-artifacts/T-051')
here = Path(__file__).resolve().parent
app = here.parents[1] / 'projects/yaarian'
look = app / 'infra/server/look.sh'
project = 'yaarian-set-rev9-astra4'


def previous(group, name):
    spec = importlib.util.spec_from_file_location(name, prior / group / (name + '.py'))
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def previous_probes(folder):
    r = previous('h9b-astra3', 'review')
    r.here, r.ya, r.look, r.project = folder, app, look, project
    r.cfg = folder / 'settings'
    r.configure.__defaults__ = (project, r.cfg, 0)
    old_live = r.live
    def live(pid):
        try:
            return old_live(pid)
        except ProcessLookupError:
            return False
    r.live = live
    r.tools = folder / 'tools'
    r.pidfile = r.tools / 'reached'
    r.receiver = r.ThreadingHTTPServer(('127.0.0.1', 0), r.Receiver)
    threading.Thread(target=r.receiver.serve_forever, daemon=True).start()
    try:
        r.extra()
        for timer in ['timeout','gnutimeout']:
            e = r.prepare(timer)
            args = ['bash',look,r.cfg]
            for opts in ['', 'errexit']:
                for ready in [True, False]:
                    r.configure(r.receiver.server_port if ready else 1)
                    r.calls.clear()
                    result = subprocess.run(args,env={**e,'SHELLOPTS':opts},capture_output=True)
                    r.verify((timer,opts,ready),result,r.all_calls if ready else ['erasing','urgent'],int(not ready))
            r.configure(r.receiver.server_port)
            hook = r.tools / 'schedule'
            for line in [167,169,172,173,174,175,176,177,178]:
                r.save(hook, "trap 'if [[ $LINENO == "+str(line)+" ]]; then trap - DEBUG; echo hit; kill -TERM $$; fi' DEBUG\n")
                r.calls.clear()
                res = subprocess.run(args,env={**e,'BASH_ENV':str(hook)},capture_output=True,timeout=46)
                print(timer,'signal at',line,'hit' in res.stdout.decode().splitlines(),res.returncode,sorted(k for k,h in r.calls))
                r.check_free()
            # Keep our timer stopped to ensure the wrapper really enters its second wait.
            e = r.prepare(timer,stubborn=True)
            r.save(hook, 'trap \'if [[ $LINENO == 176 && $BASH_COMMAND == "wait *" ]]; then echo hit; fi\' DEBUG\n'.replace('"wait *"', '"wait "*'))
            p = subprocess.Popen(args,env={**e,'BASH_ENV':str(hook)},start_new_session=True,stdout=subprocess.PIPE)
            pid = r.started(p)
            group = os.getpgid(pid)
            assert os.getsid(pid)==p.pid and os.getsid(group)==p.pid and group!=p.pid
            os.kill(group,signal.SIGSTOP)
            try:
                p.terminate()
                time.sleep(.15)
                assert p.poll() is None
                p.terminate()
                out = p.communicate(timeout=3)[0]
                time.sleep(.1)
                print(timer,'two waits, second reached',b'hit' in out,'exit',p.returncode,'helper live',r.live(pid))
            finally:
                if r.live(group) and os.getsid(group)==p.pid:
                    os.kill(group,signal.SIGCONT)
            r.check_free()
    finally:
        r.receiver.shutdown()
        r.receiver.server_close()


def boundary(folder):
    probe = previous('h9b-opus3','probe')
    probe.HERE,probe.LOOK = folder,look
    # Redirect the old harness's bound default argument to this checkout.
    probe.World.start.__kwdefaults__['look'] = look
    probe.COUNT = iter([0]*100)
    original = probe.World
    probe.World = lambda **kw: original(project=project,**kw)
    probe.early()
    probe.signals()
    w = probe.World()
    baseline = w.file.read_bytes()
    for mode in [0o400,0o600,0o700,0o640,0o604]:
        for n in [len(baseline),9999,10000,10001]:
            w.file.chmod(0o600)
            w.file.write_bytes(b'\n'*(n-len(baseline))+baseline)
            w.file.chmod(mode)
            w.service.calls.clear()
            result = w.run()
            probe.show((oct(mode),n),result,w)
            good = n<10000 and not mode & 0o77
            assert result['code']==int(not good) and len(w.service.calls)==3*good
            assert result['bad']==([] if good else ['settings'])
    # The first run holds both locks at waiting.js. Compare two different
    # accepted files with identical values and different amounts of whitespace.
    for timer in ['timeout','gnutimeout']:
        w = probe.World(tools=probe.with_timeout(timer),times={'urgent':.025})
        tool = (w.dir / 'docker').read_text()
        w.tool('docker',tool.replace('*waiting.js*) ', '*waiting.js*) echo x >> DIR/reached; '))
        other = w.dir / 'second'
        base = w.file.read_bytes()
        for size in [len(base),9999,len(base),9999]:
            other.write_bytes(b'\n'*(size-len(base))+base)
            other.chmod(0o600)
            (w.dir/'reached').write_text('')
            w.service.calls.clear()
            first = w.start()
            probe.wait_for(w.dir/'reached')
            with open('/run/lock/'+project+'-look.lock') as lock:
                try:
                    fcntl.flock(lock,fcntl.LOCK_EX|fcntl.LOCK_NB)
                except BlockingIOError:
                    assert first.poll() is None
                    second = w.start(str(other))
                else:
                    raise AssertionError('first look already gone')
            start = time.monotonic()
            output = second.communicate(timeout=5)[0]
            elapsed = time.monotonic()-start
            first.communicate(timeout=5)
            print(timer,size,'first',first.returncode,'second',second.returncode,'refused',output==b'lock not ok\n',round(elapsed,3),w.service.names())


with TemporaryDirectory(dir=here) as folder:
    previous_probes(Path(folder))
    boundary(Path(folder))
