"""Failure cases for phone-test-livekit.sh against docker_double.py; the real docker is never called.

Usage: python3 probe.py <projects/yaarian dir> <scratch dir>. Exit 1 if an expectation fails.
"""
import json
import os
import pathlib
import shutil
import signal
import subprocess
import sys
import tempfile
import time

HERE = pathlib.Path(__file__).resolve().parent
Y, TMP = (pathlib.Path(a).resolve() for a in sys.argv[1:3])
(TMP / ".probe-scratch").touch()
A, B = "a" * 64, "b" * 64
CFG = '{"rtc":{"tcp_port":17881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}'
bad = []


class Box:
    def __init__(self):
        self.r = pathlib.Path(tempfile.mkdtemp(prefix="t.", dir=TMP))
        for d in ("y/scripts", "y/infra", "y/data", "bin", "f/c"):
            (self.r / d).mkdir(parents=True)
        shutil.copy(Y / "scripts/phone-test-livekit.sh", self.r / "y/scripts")
        shutil.copy(HERE / "docker_double.py", self.r / "bin/docker")
        (self.r / "bin/node").write_text("#!/bin/bash\nexit 1\n")  # every port is free
        for f in (self.r / "bin").iterdir():
            f.chmod(0o755)

    def put(self, cid, **kw):
        c = {"project": "yaarian-phone-test", "service": "livekit", "running": True, "health": "healthy", "cfg": CFG, **kw}
        (self.r / "f/c" / cid).write_text(json.dumps(c))

    def up(self, cid=A):
        f = self.r / "f/c" / cid
        return f.exists() and json.loads(f.read_text())["running"]

    def run(self, action, sig=None, group=True, path=None, **env):
        hang = self.r / "f/hanging"
        hang.unlink(missing_ok=True)
        with (self.r / "out").open("w") as out:
            p = subprocess.Popen(
                ["/bin/bash", str(self.r / "y/scripts/phone-test-livekit.sh"), action], stdout=out, stderr=subprocess.STDOUT,
                env={"PATH": path or f"{self.r}/bin:/usr/bin:/bin", "FAKE_DIR": f"{self.r}/f", "FAKE_CID": A, **env}, start_new_session=True)
            if sig:
                end = time.time() + 5
                while not hang.exists() and time.time() < end:
                    time.sleep(0.01)
                assert hang.exists(), "the pause point was not reached"
                (os.killpg if group else os.kill)(p.pid, sig)
            rc = p.wait(20)
        text = (self.r / "out").read_text().replace(str(self.r), "<tmp>").strip()
        print(f"    {action} -> exit {rc}: {text!r}")
        return rc, text


def want(name, ok):
    print(f"  {'PASS' if ok else 'FAIL'} {name}", flush=True)
    if not ok:
        bad.append(name.split()[0])


print("P. docker does not answer")
for verb in ("ps", "inspect", "port", "logs", "stop"):
    b = Box(); b.put(A); rc, o = b.run("stop", FAKE_FAIL=verb)
    want(f"P-{verb} stop exits non-zero and does not say 'Nothing runs'", rc != 0 and "Nothing runs" not in o and b.up())
b = Box(); b.put(A); (b.r / "bin2").mkdir()
for t in ("dirname", "grep", "date", "sort", "mkdir"):
    (b.r / "bin2" / t).symlink_to(shutil.which(t))
rc, o = b.run("stop", path=f"{b.r}/bin2"); want("P-missing no docker command: non-zero", rc != 0 and "Nothing runs" not in o)
for act in ("start", "check"):
    b = Box(); rc, o = b.run(act, FAKE_FAIL="ps"); want(f"P-{act} refuses", rc != 0)

print("F. foreign and double containers")
b = Box(); b.put(B, project="yaarian"); rc, o = b.run("stop"); want("F1 the shared LiveKit is left alone", rc == 0 and b.up(B))
b = Box(); b.put(B, service="redis"); rc, o = b.run("stop"); want("F2 same project, other service: refused, still up", rc != 0 and b.up(B))
b = Box(); b.put(A); b.put(B); rc, o = b.run("stop"); want("F3 two running: refused, both up", rc != 0 and b.up(A) and b.up(B))

print("D. the container dies between two commands")
for verb in ("inspect", "port", "logs", "stop"):
    b = Box(); b.put(A); rc, o = b.run("stop", FAKE_DIE=verb)
    rc2, _ = b.run("stop"); want(f"D-{verb} no wrong claim; the next stop exits 0", "Nothing runs" not in o and rc2 == 0)

print("I. signals")
b = Box(); rc, o = b.run("start", sig=signal.SIGINT, FAKE_HANG_AFTER_UP="1")
rc2, _ = b.run("stop"); want("I1 Ctrl-C while start waits: non-zero, then stop stops it", rc != 0 and rc2 == 0 and not b.up())
b = Box(); b.put(A); rc, o = b.run("stop", sig=signal.SIGINT, FAKE_HANG="logs")
want("I2 Ctrl-C while the log is saved: non-zero, still up, says so", rc != 0 and b.up() and "not stopped" in o)
b = Box(); b.put(A); rc, o = b.run("stop", sig=signal.SIGINT, FAKE_HANG="stop"); want("I3 Ctrl-C in docker stop: non-zero", rc != 0)
want("I3b ... and the script says that the container may still run", "ERROR" in o)
b = Box(); b.put(A); rc, o = b.run("stop", sig=signal.SIGINT, FAKE_HANG="ps"); want("I4 Ctrl-C in docker ps: non-zero", rc != 0 and "Nothing runs" not in o)
b = Box(); rc, o = b.run("start", sig=signal.SIGTERM, group=False, FAKE_SLOW_UP="1")
rc2, _ = b.run("stop"); time.sleep(1.3)
want("I5 only the script is killed, compose lives on: stop does not exit 0 while the container still comes up", not (rc2 == 0 and b.up()))

print("S. start twice; old configuration; note cannot be written")
b = Box(); b.run("start"); rc, o = b.run("start"); want("S1 a second start refuses, as the brief says", rc != 0)
b = Box(); b.put(A, running=False, cfg=CFG.replace("17881", "17899")); rc, o = b.run("start"); left = b.up()
rc2, _ = b.run("stop"); want("S2 a container that start itself brought up can be stopped by stop", not (left and b.up()))
b = Box(); b.put(A); (b.r / "y/data/phone-test-livekit.id").mkdir(); rc, o = b.run("stop"); want("S3 only the unread note fails: stop still stops", not b.up())

print("failed:", " ".join(bad) or "none")
sys.exit(bool(bad))
