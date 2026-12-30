"""Random walks over deploy, back, cuts, failed Docker calls and starts by hand, against a pretended docker that keeps the
TRUE history of the database (which file was applied, from which image). Usage: walk.py <first seed> <walks> [script]
Checked after every step, on a settled copy of the world:
  OLD    a server runs on a database with a migration it lacks whose applied file does not say `-- back: yes`
  CHANGED a server runs whose file differs from the one that was applied
  TWO    `up` while a server of ours still runs
  WORD   status names another end of `back` than `back` then has; or a mark without its line
  STUCK  back is refused or fails, and `deploy` of every good image that fits the true database is refused too
"""
import json, os, random, signal, subprocess, sys, tempfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
SCRIPT = Path(sys.argv[3]) if len(sys.argv) > 3 else HERE.parents[1] / "projects/yaarian/infra/server/yaarian.sh"
TMP = HERE / "tmp"
TMP.mkdir(exist_ok=True)

FAKE = r'''#!/usr/bin/python3 -IS
import hashlib, json, os, signal, sys
path = os.path.dirname(os.path.abspath(__file__)) + "/state.json"
s = json.load(open(path))
a = sys.argv[1:]
if a[0] == "compose": a = ["compose"] + a[7:]
last = a[-1]
step = (a[0] + last[last.index(":"):] if a[0] in ("tag", "rmi") else
        ("psql" if "psql" in a else "readyz") if a[:2] == ["compose", "exec"] else a[1] if a[0] == "compose" else
        "image-" + a[1] if a[0] == "image" else a[0])
s["log"].append(step)
f = s.get("fault")
fault = f if f and f["n"] == len(s["log"]) else None
sha = lambda t: hashlib.sha256(t.encode()).hexdigest()
def save():
    with open(path + str(os.getpid()), "w") as out: json.dump(s, out)
    os.replace(path + str(os.getpid()), path)
def ident(ref): return ref if ref.startswith("sha256:") else s["tags"].get(ref)
def apply(c):
    im = s["images"][c["image"]]
    for name, line in im["migrations"].items(): s["applied"].setdefault(name, line)
    c["late"] = 0
    if im["broken"]: c.update(state="restarting", health="starting", restarts=3)
    else: c.update(state="running", health="healthy")
def check(c):
    im = s["images"][c["image"]]["migrations"]
    for name, line in s["applied"].items():
        if name not in im and line != "-- back: yes": s["bad"].append("OLD " + c["image"][7:] + " lacks " + name)
        if name in im and im[name] != line: s["bad"].append("CHANGED " + c["image"][7:] + " " + name)
c = s["container"]
if c and c["state"] == "running" and c["late"] > 0:
    c["late"] -= 1
    if c["late"] == 0: apply(c)
if fault and fault["how"] == "fail": save(); sys.exit(1)
code = 0
if step == "image-ls":
    if ident(last): print(ident(last))
elif step == "image-inspect":
    i = ident(a[2]); t = " ".join(k for k, v in s["tags"].items() if v == i)
    print((t + "|" if "join" in a[4] else "") + s["images"][i]["commit"])
elif step.startswith("tag:"): s["tags"][a[2]] = ident(a[1])
elif step.startswith("rmi:"): s["tags"].pop(a[1])
elif step == "config": print("postgres:16\nyaarian-server:live")
elif step == "ps":
    if last != "backend" or c: print(last)
elif step == "rm": s["container"] = None
elif step == "inspect":
    if a[1] != "backend": print("healthy")
    else: print(c["image"], c["state"], c["health"], c["restarts"], "2026-12-30T10:00:00Z")
elif step == "psql":
    if "to_regclass" in last: print("t" if s["applied"] else "f")
    else: print("\n".join(sorted(s["applied"])))
elif step == "run":
    for name, line in s["images"][a[-3]]["migrations"].items(): print(name, sha(line), line)
elif step == "stop":
    if c:
        if c["late"] and s["commit_at_stop"]: apply(c)
        c.update(state="exited", health="unhealthy", late=0)
elif step == "up":
    if c and c["state"] in ("running", "restarting"): s["bad"].append("TWO")
    i = ident("yaarian-server:live")
    s["container"] = c = dict(image=i, state="running", health="starting", restarts=0, late=s["images"][i]["slow"])
    if not s.get("hand"): check(c)
    if not c["late"]: apply(c)
elif step == "readyz": code = 0 if c and c["health"] == "healthy" and c["state"] == "running" else 1
save()
if fault: os.killpg(os.getpgrp(), signal.SIGKILL)
sys.exit(code)
'''

BASE = {"001_core.sql": "CREATE"}
YES, NO, NO2, NONE = "-- back: yes", "-- back: no: steps", "-- back: no: other", "SELECT 1;"
def images(rng):
    shapes = {"a": BASE, "b": BASE, "c": BASE, "y": {**BASE, "048_new.sql": YES}, "n": {**BASE, "048_new.sql": NO},
              "o": {**BASE, "048_new.sql": NO}, "x": {**BASE, "048_new.sql": NONE},
              "z": {**BASE, "048_new.sql": YES, "049_more.sql": NO2}, "w": {**BASE, "048_new.sql": YES, "049_more.sql": YES}}
    return {f"sha256:{k}": dict(commit=(k * 8).replace("a", "a") if k in "abc" else "abcdef12", migrations=m, slow=rng.choice([0, 0, 6, 25]),
                                broken=rng.random() < .2) for k, m in shapes.items()}

class World:
    def __init__(self, folder, state=None):
        self.dir = Path(tempfile.mkdtemp(dir=folder))
        (self.dir / "docker").write_text(FAKE); (self.dir / "docker").chmod(0o755)
        (self.dir / "sleep").write_text("#!/bin/sh\n"); (self.dir / "sleep").chmod(0o755)
        text = SCRIPT.read_text(); assert text.count("lock_dir=/run/lock\n") == 1
        (self.dir / "yaarian.sh").write_text(text.replace("lock_dir=/run/lock\n", f"lock_dir={self.dir}\n"))
        (self.dir / "env").write_text("X=1\n"); (self.dir / "env").chmod(0o600)
        if state: self.put(state)
    def get(self): return json.loads((self.dir / "state.json").read_text())
    def put(self, s): (self.dir / "state.json").write_text(json.dumps(s))
    def run(self, *args, fault=None):
        s = self.get(); s["fault"] = fault; s["log"] = []; self.put(s)
        p = subprocess.Popen(["bash", str(self.dir / "yaarian.sh"), str(self.dir / "env"), *args], start_new_session=True, text=True,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT, env={"PATH": f"{self.dir}:{os.environ['PATH']}", "HOME": str(self.dir)})
        try: out, _ = p.communicate(timeout=100)
        except subprocess.TimeoutExpired: os.killpg(p.pid, signal.SIGKILL); return -99, "HANG"
        s = self.get(); s["fault"] = None; self.put(s)
        return p.returncode, out
    def docker(self, *args):
        s = self.get(); s["fault"] = None; s["hand"] = True; self.put(s)
        subprocess.run([str(self.dir / "docker"), *args], check=False, stdout=subprocess.DEVNULL)
        s = self.get(); s["hand"] = False; self.put(s)

def short(s):
    t = {k[15:]: v[7:] for k, v in s["tags"].items() if k.startswith("yaarian-server:")}
    c = s["container"]
    return f"tags {t} box {c and (c['image'][7:], c['state'], c['health'], c['late'])} db {s['applied']}"

def fits(s, name):
    m = s["images"][f"sha256:{name}"]["migrations"]
    return all(m.get(f) == line for f, line in s["applied"].items())

def judge(folder, state, trail):
    """On a settled copy: status, then back, then every deploy that ought to work."""
    found = []
    w = World(folder, state)
    s = w.get()
    c = s["container"]
    if c and c["late"]:
        im = s["images"][c["image"]]
        for name, line in im["migrations"].items(): s["applied"].setdefault(name, line)
        c.update(late=0, **(dict(state="restarting", health="starting", restarts=3) if im["broken"] else dict(state="running", health="healthy")))
        w.put(s)
    before = w.get()
    code, seen = w.run("status")
    marked = any("pending" in t for t in s["tags"])
    if ("did not finish" in seen) != marked: found.append("WORD mark: " + seen)
    if [t for t in w.get()["log"] if t.startswith(("tag:", "rmi:", "up", "stop", "rm"))]: found.append("WORD status changed something")
    line = next((l for l in seen.splitlines() if l.startswith("back ")), "none")
    bcode, bout = w.run("back")
    after = w.get()
    started = "up" in after["log"]
    box = after["container"]
    target = box["image"][7:] if box else None
    say = seen + "-- back: " + str(bcode) + "\n" + bout
    if line.startswith("back would start: nothing"):
        if started: found.append("WORD nothing, but it started: " + say)
    elif line.startswith("back would start: "):
        want = line.split(": ")[1].split(" ")[0]
        if f"going back to {want} " not in bout: found.append("WORD names another: " + say)
    elif line.startswith("back is refused"):
        if "back_refused" not in bout: found.append("WORD refused, but: " + say)
    else: found.append("WORD no last line: " + say)
    if "chosen version failed" in seen and c and c["health"] == "healthy" and c["state"] == "running" and c["image"] == s["tags"].get("yaarian-server:live"):
        found.append("WORD failed, but serves: " + seen)
    running = box and box["state"] == "running" and box["health"] == "healthy"
    if bcode != 0 and not running:
        good = [n[7:] for n, im in before["images"].items() if not im["broken"] and fits(after, n[7:])]
        tries = []
        for n in good:
            v = World(folder, after)
            dcode, dout = v.run("deploy", n)
            tries.append((n, dcode, dout.strip().splitlines()[-1]))
            if dcode == 0: break
        if good and all(t[1] for t in tries): found.append("STUCK " + say + "\n".join(map(str, tries)))
    found += after["bad"]
    return found

def walk(seed):
    rng = random.Random(seed)
    with tempfile.TemporaryDirectory(dir=TMP) as folder:
        im = images(rng)
        tags = {f"yaarian-backend:{k[7:]}": k for k in im}
        state = dict(tags=tags, images=im, applied={}, container=None, log=[], bad=[], commit_at_stop=rng.random() < .7)
        if rng.random() < .8:
            tags.update({"yaarian-server:live": "sha256:b", "yaarian-server:ready": "sha256:b", "yaarian-server:previous": "sha256:a"})
            state["applied"] = dict(BASE)
            state["container"] = dict(image="sha256:b", state="running", health="healthy", restarts=0, late=0)
        w, trail = World(folder, state), []
        for _ in range(rng.randint(2, 5)):
            kind = rng.choices(["deploy", "back", "hand", "stop", "up", "flip"], [10, 6, 2, 1, 1, 2])[0]
            s = w.get()
            if kind in ("deploy", "back"):
                args = ["deploy", rng.choice("abcynoxzw")] if kind == "deploy" else ["back"]
                how = rng.choices([None, "cut", "fail"], [5, 5, 2])[0]
                fault = how and dict(how=how, n=rng.randint(12, 75))
                code, out = w.run(*args, fault=fault)
                trail.append(f"{' '.join(args)} {fault or ''} -> {code}: {out.strip().splitlines()[-1] if out.strip() else ''}")
                if code == -99: return seed, trail, ["HANG"]
            elif kind == "hand":
                n = rng.choice([k[7:] for k in im if fits(s, k[7:])] or ["b"])
                w.docker("tag", f"yaarian-backend:{n}", "yaarian-server:live"); w.docker("compose", *"-p x --env-file x -f x".split(), "stop", "backend")
                w.docker("compose", *"-p x --env-file x -f x".split(), "up", "backend"); trail.append(f"by hand {n}")
            elif kind == "stop": w.docker("compose", *"-p x --env-file x -f x".split(), "stop", "backend"); trail.append("server stop")
            elif kind == "up" and "yaarian-server:live" in s["tags"] and not (s["container"] and s["container"]["state"] == "running"):
                w.docker("compose", *"-p x --env-file x -f x".split(), "up", "backend"); trail.append("server up -d")
            elif kind == "flip":
                n = rng.choice(list(im)); s["images"][n]["broken"] ^= True; w.put(s); trail.append(f"{n[7:]} broken={s['images'][n]['broken']}")
            s = w.get()
            trail.append("    " + short(s))
            found = list(s["bad"]) + judge(folder, s, trail)
            if found: return seed, trail, found
        return seed, trail, []

first, count = int(sys.argv[1]), int(sys.argv[2])
kinds = {}
with ThreadPoolExecutor(12) as pool:
    for seed, trail, found in pool.map(walk, range(first, first + count)):
        for one in found:
            kind = " ".join(one.split()[:2])
            kinds.setdefault(kind, []).append(seed)
            if len(kinds[kind]) <= 2: print(f"=== seed {seed}: {one}\n--- way there\n" + "\n".join(trail), flush=True)
print("walks", count, "kinds", {k: (len(v), v[:12]) for k, v in kinds.items()})
