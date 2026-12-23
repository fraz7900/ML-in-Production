#!/usr/bin/env python3
"""Probes for phone-test-livekit.sh with a docker double. Starts no container, never uses the real lock file.
Run from the repository root: python3 data/r4/lock-probes.py [other copy of the script]"""
import json, os, shutil, signal, stat, subprocess as sp, sys, tempfile, time
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
REPO = Path(__file__).resolve().parents[2] / "projects/yaarian"
SCRIPT = Path(sys.argv[1]) if len(sys.argv) > 1 else REPO / "scripts/phone-test-livekit.sh"
BOXES = Path(__file__).resolve().parents[1] / "r4m"; BOXES.mkdir(exist_ok=True)  # scratch
ID = "a" * 64
CFG = '{"rtc":{"tcp_port":17881,"force_tcp":true,"use_external_ip":false,"node_ip":"127.0.0.1"},"room":{"auto_create":false}}'
REAL_NODE = shutil.which("node")
DOCKER = r'''#!/usr/bin/env python3
import os, sys, time, pathlib
d = pathlib.Path(os.environ["D"]); a = sys.argv[1:]; up = d / "running"
with open(d / "trace", "a") as f: f.write(" ".join(a) + "\n")
ID = "a" * 64
def val(n, default):
    p = d / n
    return p.read_text() if p.exists() else default
if a[0] == "ps":
    if up.exists(): print(ID)
elif a[0] == "compose":
    time.sleep(float(os.environ.get("BEFORE_RUN", "0"))); up.write_text("1")
    time.sleep(float(os.environ.get("AFTER_RUN", "0")))
    if not up.exists(): print("container exited", file=sys.stderr); sys.exit(1)
elif a[0] == "inspect":
    f = a[2]
    for key, name, default in (("compose.project", "project", '"yaarian-phone-test"'), ("compose.service", "service", '"livekit"'),
        ("Config.Image", "image", '"livekit/livekit-server:v1.14.1"'), ("State.Health", "state", '"true healthy"'),
        ("StartedAt", "started", '"2026-12-23T06:56:57.192323112Z"'), ("Config.Env", "env", os.environ["ENVJSON"])):
        if key in f: print(val(name, default)); break
elif a[0] == "port": print("7880/tcp -> 127.0.0.1:17880\n17881/tcp -> 127.0.0.1:17881")
elif a[0] == "logs": print("log")
elif a[0] == "stop": up.unlink()
'''
NODE = f'''#!/bin/bash
if [[ "$2" == *createServer* ]]; then exit 10; fi
if [[ -n "${{NODE_EXIT:-}}" && "$2" == *JSON.stringify* ]]; then exit "$NODE_EXIT"; fi
exec {REAL_NODE} "$@"
'''
class Box:
    def __init__(self):
        self.r = Path(tempfile.mkdtemp(prefix="r4-", dir=BOXES))
        for p in ("y/scripts", "y/infra", "bin", "d"): (self.r / p).mkdir(parents=True)
        shutil.copy(SCRIPT, self.r / "y/scripts/s.sh")
        shutil.copy(REPO / "infra/docker-compose.phone-test.yml", self.r / "y/infra/")
        self.put("docker", DOCKER); self.put("node", NODE)
        self.lock = self.r / "lock"
        self.env = {"PATH": f"{self.r}/bin:/usr/bin:/bin", "D": str(self.r / "d"), "PHONE_TEST_LOCK_FILE": str(self.lock),
                    "ENVJSON": json.dumps(["LIVEKIT_CONFIG=" + CFG, "PATH=/bin"])}
    def put(self, n, t): (self.r / "bin" / n).write_text(t); (self.r / "bin" / n).chmod(0o755)
    def set(self, n, t): (self.r / "d" / n).write_text(t)
    def popen(self, c, **e): return sp.Popen(["/bin/bash", str(self.r / "y/scripts/s.sh"), c], env={**self.env, **e}, stdout=sp.PIPE, stderr=sp.STDOUT, text=True, start_new_session=True)
    def run(self, c, t=20, **e):
        p = self.popen(c, **e)
        try: o, _ = p.communicate(timeout=t); return p.returncode, o.strip()
        except sp.TimeoutExpired: os.killpg(p.pid, signal.SIGKILL); p.wait(); return "HANGS", ""
    @property
    def up(self): return (self.r / "d/running").exists()
    def ups(self): return (self.r / "d/trace").read_text().count("compose -p")
def fmt(x): return f"exit {x[0]}: " + x[1].replace("\n", " / ")[:230]

def two():
    b = Box(); p = [b.popen("start", BEFORE_RUN="0.6", AFTER_RUN="0.3") for _ in range(6)]
    c = sorted((q.communicate()[0] and q.returncode) for q in p); return f"exits {c}, compose up runs {b.ups()}"
def two_locks():
    out = []
    for i in range(5): out.append(two())
    return " | ".join(sorted(set(out)))
def killed(sig):
    b = Box(); p = b.popen("start", BEFORE_RUN="1.2", AFTER_RUN="1.2"); time.sleep(.6); os.kill(p.pid, sig); 
    time.sleep(.2); s2 = b.run("start"); st = b.run("stop"); time.sleep(1); s3 = b.run("start"); time.sleep(1.8); s4 = b.run("start"); s5 = b.run("stop")
    return f"during: start {fmt(s2)} || stop {fmt(st)} || container runs, compose waits: start {fmt(s3)} || after: start {fmt(s4)} || stop {fmt(s5)} up={b.up}"
def group():
    b = Box(); p = b.popen("start", BEFORE_RUN="1", AFTER_RUN="1"); time.sleep(.5); os.killpg(p.pid, signal.SIGINT); o, _ = p.communicate()
    return f"start exit {p.returncode} {o.strip()[-150:]!r} || start again {fmt(b.run('start'))}"
def stop_during():
    b = Box(); p = b.popen("start", BEFORE_RUN="1", AFTER_RUN="1"); time.sleep(.5); s = b.run("stop"); o, _ = p.communicate()
    return f"stop before container: {fmt(s)} || start {p.returncode} {o.strip()[:60]} || up={b.up}"
def stop_wait():
    b = Box(); p = b.popen("start", BEFORE_RUN="0.1", AFTER_RUN="1.5"); time.sleep(.9); s = b.run("stop"); o, _ = p.communicate()
    return f"stop while healthy is awaited: exit {s[0]} {s[1][-85:]} || start {p.returncode} {o.strip()[-160:]} || up={b.up}"
def lockcase(prep):
    b = Box(); prep(b); r = b.run("start", 4); return fmt(r) + f" || compose calls {0 if not (b.r/'d/trace').exists() else b.ups()}"
def noflock():
    b = Box(); d = b.r / "only"; d.mkdir()
    for t in ("bash", "dirname", "sort", "awk", "grep", "date", "mkdir", "env", "python3"): (d / t).symlink_to(shutil.which(t))
    return fmt(b.run("start", PATH=f"{b.r}/bin:{d}"))
def flockcode(c): b = Box(); b.put("flock", f"#!/bin/bash\nexit {c}\n"); return fmt(b.run("start"))
def value(n, v):
    b = Box(); b.set("running", "1"); b.set(n, v); return f"check {fmt(b.run('check'))} || stop exit {b.run('stop')[0]} up={b.up}"
def nodeexit(c):
    b = Box(); r = b.run("start", NODE_EXIT=str(c)); return f"start {fmt(r)} || up={b.up}"
def nonode():
    b = Box(); b.set("running", "1"); b.put("node", "#!/bin/bash\nexit 127\n"); return f"check {fmt(b.run('check'))} || stop {fmt(b.run('stop'))} up={b.up}"
E = lambda *x: json.dumps(list(x))
C = "LIVEKIT_CONFIG=" + CFG
cases = {
 "six starts at once x5": two_locks, "start killed (KILL), compose goes on": lambda: killed(signal.SIGKILL), "start killed (TERM), compose goes on": lambda: killed(signal.SIGTERM),
 "Ctrl-C to the group": group, "stop beside a start, before the container": stop_during, "stop beside a start, container up": stop_wait,
 "lock: directory": lambda: lockcase(lambda b: b.lock.mkdir()), "lock: no permission": lambda: lockcase(lambda b: (b.lock.touch(), b.lock.chmod(0o444))),
 "lock: dangling symlink to missing dir": lambda: lockcase(lambda b: b.lock.symlink_to("/nonexistent/x")),
 "lock: FIFO": lambda: lockcase(lambda b: os.mkfifo(b.lock)),
 "flock missing": noflock, "flock exit 1": lambda: flockcode(1), "flock exit 71": lambda: flockcode(71), "flock exit 3": lambda: flockcode(3),
 "missing project label": lambda: value("project", '""'), "missing service label": lambda: value("service", '""'), "no health check": lambda: value("state", '"true none"'),
 "env null": lambda: value("env", "null"), "env []": lambda: value("env", "[]"), "two configs": lambda: value("env", E(C, C)), "config twice, second other": lambda: value("env", E(C, "LIVEKIT_CONFIG=x")),
 "html escapes in another entry": lambda: value("env", '["A=\\u003c\\u0026","' + C.replace('"', '\\"') + '"]'), "service with escaped newline": lambda: value("service", '"livekit\\n"'),
 "env not JSON": lambda: value("env", "SECRETVALUE=abc"), "node exits 3 in json_quote": lambda: nodeexit(3), "node missing": nonode,
}
with ThreadPoolExecutor(8) as ex:
    fs = {k: ex.submit(f) for k, f in cases.items()}
    for k, f in fs.items(): print(f"- {k}: {f.result()}")
