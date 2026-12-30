"""Round 3 (Opus) probe of infra/server/look.sh. Own harness, stand-ins only, 127.0.0.1 only.

Run from the root of the worktree:
  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review3/probe.py <group> ...
Groups: ids, start, signals, early, limits. Every case has a temporary folder that goes away with it.
"""
import concurrent.futures
import http.server
import os
import random
import signal
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
LOOK = HERE.parents[1] / "projects/yaarian/infra/server/look.sh"
GOOD = "urgent_unopened=0 oldest_hours=none about_reader=0 result=ok"
STAMP = "2020-01-01T00:00:00.123456789Z"


class Service:
    """The pretended service and /readyz. Paths: /readyz, /well, /urgent, /erasing (or any other name)."""

    def __init__(self, slow=0.0, ready=200):
        self.calls, outer = [], self

        class Handler(http.server.BaseHTTPRequestHandler):
            def do_GET(self):
                time.sleep(outer.slow)
                if self.path != "/readyz":
                    outer.calls.append((self.path, sorted(self.headers.keys()), time.monotonic()))
                try:
                    self.send_response_only(outer.ready if self.path == "/readyz" else 200)
                    self.send_header("content-length", "2")
                    self.end_headers()
                    self.wfile.write(b"ok")
                except OSError:
                    pass

            def log_message(self, *_):
                pass

        self.slow, self.ready = slow, ready
        self.http = http.server.ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.http.daemon_threads = True
        self.port = self.http.server_address[1]
        threading.Thread(target=self.http.serve_forever, daemon=True).start()

    def names(self):
        return sorted(path for path, _, _ in self.calls)


COUNT = iter(range(10_000))


class World:
    def __init__(self, tools=None, times=None, service=None, lines=None, project=None, prefix="case-"):
        self.folder = tempfile.TemporaryDirectory(dir=HERE, prefix=prefix)
        self.dir = Path(self.folder.name)
        # Round 4: another name for each group, so that groups may run side by side.
        self.project = project or f"yaarian-set-rev9-o-{'l' if 'limits' in sys.argv else 'p'}{next(COUNT) % 40}"
        self.service = service or Service()
        times = times or {}
        nap = lambda key: f"/usr/bin/sleep {times[key]}; " if key in times else ""
        docker = f"""#!/bin/bash
case "$*" in
  inspect*) {nap('inspect')}echo "running healthy 0 {STAMP}" ;;
  info*) {nap('info')}echo /var/lib/docker ;;
  logs*) {nap('logs')}echo '{{"error":"internal"}}' ;;
  *waiting.js*) {nap('urgent')}echo '{GOOD}' ;;
  *check*) {nap('erase')}printf 'erasing=off\\nresult=ok\\n' ;;
  *) exit 1 ;;
esac
"""
        for name, text in {
            "docker": docker,
            "df": f"#!/bin/bash\n{nap('df')}printf 'Use%%\\n 10%%\\n'\n",
            "free": f"#!/bin/bash\n{nap('free')}printf 'h\\nMem: 1 1 1 1 1 9000\\n'\n",
            **(tools or {}),
        }.items():
            self.tool(name, text)
        base = f"http://127.0.0.1:{self.service.port}"
        self.settings = {
            "YAARIAN_LOOK_PROJECT": self.project, "YAARIAN_LOOK_PORT": str(self.service.port),
            "YAARIAN_LOOK_WELL_URL": f"{base}/well", "YAARIAN_LOOK_URGENT_URL": f"{base}/urgent",
            "YAARIAN_LOOK_ERASING_URL": f"{base}/erasing", **(lines or {}),
        }
        self.file = self.dir / "settings"
        self.write_settings()

    def tool(self, name, text):
        path = self.dir / name
        path.write_text(text.replace("DIR", str(self.dir)))
        path.chmod(0o755)

    def write_settings(self, before="", mode=0o600):
        self.file.write_text(before + "".join(f"{k}={v}\n" for k, v in self.settings.items()))
        self.file.chmod(mode)

    def start(self, *args, env=None, look=LOOK, cwd=None, argv=None):
        env = {"PATH": f"{self.dir}:/usr/bin:/bin", "HOME": str(self.dir)} if env is None else env
        return subprocess.Popen(argv or ["/bin/bash", str(look), *(args or [str(self.file)])], env=env, cwd=cwd,
                                stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                                start_new_session=True)

    def run(self, *args, **more):
        return finish(self.start(*args, **more))


def session(sid):
    """Living processes of one session, except zombies."""
    found = []
    for entry in Path("/proc").iterdir():
        if entry.name.isdigit():
            try:
                fields = (entry / "stat").read_text().rsplit(") ", 1)[1].split()
                if int(fields[3]) == sid and fields[0] != "Z":
                    found.append((int(entry.name), (entry / "comm").read_text().strip()))
            except (OSError, IndexError):
                pass
    return found


def finish(child, began=None):
    began = began or time.monotonic()
    out, err = child.communicate(timeout=70)
    seconds = time.monotonic() - began
    time.sleep(0.05)
    lines = out.decode().splitlines()
    return {"code": child.returncode, "s": round(seconds, 2), "bad": [x[:-7] for x in lines if x.endswith(" not ok")],
            "lines": len(lines), "err": len(err), "left": session(child.pid)}


def show(name, result, world=None):
    called = " ".join(world.service.names()) if world else ""
    print(f"{name}: exit {result['code']} in {result['s']} s; called [{called}]; not ok {result['bad']}; "
          f"lines {result['lines']}; stderr {result['err']}; left {result['left']}", flush=True)


def wait_for(path, seconds=10):
    end = time.monotonic() + seconds
    while time.monotonic() < end:
        if path.exists() and path.read_text().strip():
            return path.read_text().split()
        time.sleep(0.01)
    raise AssertionError(f"never came: {path.name}")


def ids():
    print("== the ids of round 2")
    for form in ["http:///a:b@HOST/well", "http://a:b@HOST/well", "http:///HOST/well", "http:////a:b@HOST/well", "http://@HOST/well"]:
        w = World()
        w.settings["YAARIAN_LOOK_WELL_URL"] = form.replace("HOST", f"127.0.0.1:{w.service.port}")
        w.write_settings()
        show(f"1018/1101 {form}", w.run(), w)
        assert not any("Authorization" in headers for _, headers, _ in w.service.calls)

    w = World()
    (w.dir / "next").write_text(w.file.read_text().replace("/well", "/other"))
    (w.dir / "next").chmod(0o644)
    w.tool("stat", '#!/bin/sh\n/usr/bin/stat "$@" || exit 1\n[ -f DIR/next ] && mv -f DIR/next DIR/settings\nexit 0\n')
    show("1115 replaced while its mode is asked", w.run(), w)
    show("1115 the next look, file 0644", w.run(), w)

    w = World()
    env = {"PATH": f"{w.dir}:/usr/bin:/bin", "HOME": "/", "well_url": "old", "urgent_url": "old", "erasing_url": "old", "failed": "0"}
    w.tool("curl", '#!/bin/sh\nenv | grep -c 127.0.0.1 >> DIR/seen\nexec /usr/bin/curl "$@"\n')
    show("1116 --clean FILE", w.run("--clean", str(w.file), env=env), w)
    show("1116 no argument", finish(subprocess.Popen(["/bin/bash", str(LOOK)], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)), w)
    show("1116 ordinary, old names exported", w.run(env=env), w)
    print("   curl's environments with an address:", (w.dir / "seen").read_text().split())

    w = World()
    w.tool("curl", '#!/bin/bash\nIFS= read -r line\ncase $line in */urgent*) trap "" TERM; exec sleep 60 ;; esac\nprintf "%s\\n" "$line" | /usr/bin/curl "$@"\n')
    show("1118 curl hangs for urgent, deaf to TERM", w.run(), w)

    w = World(tools={"date": '#!/bin/sh\n/usr/bin/date "$@"\n[ "$1" != +%s ]\n'})
    show("1119 date +%s prints and fails", w.run(), w)

    # 1120, as in overlap.py: a long file, the second one started when the first has come to waiting.js.
    w = World(times={"urgent": 0.4})
    w.write_settings(before="#\n" * 4_800)  # round 4: 300,000 comment lines are refused now, so as long as may be
    w.tool("docker", (w.dir / "docker").read_text().replace("*waiting.js*) ", "*waiting.js*) echo x >> DIR/reached; "))
    first = w.start()
    wait_for(w.dir / "reached")
    show("1120 second look, long file", w.run(), w)
    show("1120 the first", finish(first), w)
    first = w.start()
    time.sleep(0.15)
    show("1120 second look while the first still reads", w.run(), w)
    show("1120 the first", finish(first), w)
    # Another settings file of the same set: the set's own lock.
    w = World(times={"urgent": 1})
    other = w.dir / "other"
    other.write_text(w.file.read_text())
    other.chmod(0o600)
    first = w.start()
    time.sleep(0.5)
    show("1120 another file, same set", w.run(str(other)), w)
    finish(first)


def start():
    print("== the start: other folder, little environment, odd callers")
    w = World()
    bare = {"PATH": f"{w.dir}:/usr/bin:/bin"}
    show("PATH alone, from /", w.run(env=bare, cwd="/"), w)
    w = World()
    show("relative script and file", w.run("settings", env={"PATH": f"{w.dir}:/usr/bin:/bin"}, cwd=w.dir, look=os.path.relpath(LOOK, w.dir)), w)
    w = World()
    show("script on stdin of bash -s", finish_stdin(w), w)
    w = World()
    # No environment at all: bash's own default PATH; then the real docker is asked for a set that is not there.
    result = w.run(env={}, cwd="/")
    show("no environment at all", result, w)
    odd = {"PATH": f"{w.dir}:/usr/bin:/bin", "BASH_FUNC_say%%": "() { echo mine; }", "BASH_FUNC_curl%%": "() { echo 200; }",
           "BASH_FUNC_main%%": "() { echo mine; }", "LC_ALL": "de_DE.UTF-8", "DOCKER_HOST": "unix:///nowhere now", "DOCKER_ODD": "a * b\n'c\"",
           "port": "1", "project": "x", "IFS": "a", "TMOUT": "1", "CDPATH": "/"}
    for name, extra in [("exported functions, odd DOCKER_*", {}), ("POSIXLY_CORRECT", {"POSIXLY_CORRECT": "1"}),
                        ("SHELLOPTS monitor", {"SHELLOPTS": "monitor"}), ("SHELLOPTS errexit", {"SHELLOPTS": "errexit"})]:
        w = World()
        w.tool("free", "#!/bin/bash\n[ \"$DOCKER_HOST\" = 'unix:///nowhere now' ] || exit 1\nprintf 'h\\nMem: 1 1 1 1 1 9000\\n'\n")
        show(name, w.run(env={**odd, **extra, "PATH": f"{w.dir}:/usr/bin:/bin"}), w)
        w.service.calls.clear()
        w.service.ready = 503
        show(f"{name}, /readyz 503", w.run(env={**odd, **extra, "PATH": f"{w.dir}:/usr/bin:/bin"}), w)
    for name, mode in [("mode 400", 0o400), ("mode 640", 0o640), ("mode 604", 0o604)]:
        w = World()
        w.file.chmod(mode)
        show(name, w.run(), w)
    for path in ["/dev/null", "/", "/nowhere", ""]:
        show(f"file {path!r}", w.run(path))
    w = World()
    odd_name = w.dir / "a 'b\" $(x) *\n-c"
    odd_name.write_text(w.file.read_text())
    odd_name.chmod(0o600)
    show("file with an odd name", w.run(str(odd_name)), w)


def finish_stdin(w):
    with open(LOOK, "rb") as text:
        child = subprocess.Popen(["/bin/bash", "-s", str(w.file)], stdin=text, env={"PATH": f"{w.dir}:/usr/bin:/bin"},
                                 stdout=subprocess.PIPE, stderr=subprocess.PIPE, start_new_session=True)
        return finish(child)


def with_timeout(program):
    return {"timeout": f'#!/bin/sh\nexec /usr/bin/{program} "$@"\n'}


def signals():
    print("== TERM once, twice, and as the job ends")
    deaf = '#!/bin/bash\ntrap "" TERM\necho $$ >> DIR/pid\nexec sleep 60\n'
    for program in ["timeout", "gnutimeout"]:
        for name, gaps in [("once", [0]), ("twice at once", [0, 0]), ("twice, 0.3 s apart", [0, 0.3]), ("five times", [0, 0.01, 0.05, 0.2, 0.4])]:
            w = World(tools={**with_timeout(program), "date": deaf})
            child = w.start()
            helper = int(wait_for(w.dir / "pid")[0])
            began = time.monotonic()
            for gap in gaps:
                time.sleep(gap)
                child.send_signal(signal.SIGTERM)
            show(f"{program}, deaf helper {helper}, TERM {name}", finish(child, began), w)
            w.tool("date", '#!/bin/sh\nexec /usr/bin/date "$@"\n')
            w.service.calls.clear()
            show("   the next look", w.run(), w)
    # Somebody else's processes in the same session but not of this look stay.
    w = World(tools={"date": deaf})
    script = f'sleep 30 & echo $! > {w.dir}/other; bash {LOOK} {w.file} & echo $! > {w.dir}/look; wait'
    parent = subprocess.Popen(["/bin/bash", "-c", script], env={"PATH": f"{w.dir}:/usr/bin:/bin"}, stdout=subprocess.PIPE, start_new_session=True)
    look, other = int(wait_for(w.dir / "look")[0]), int(wait_for(w.dir / "other")[0])
    wait_for(w.dir / "pid")
    os.kill(look, signal.SIGTERM)
    time.sleep(2.5)
    print("a neighbour in the caller's own process group after the TERM: still there", Path(f"/proc/{other}").exists(), "; session", session(parent.pid), flush=True)
    os.killpg(parent.pid, signal.SIGKILL)
    parent.wait()
    # TERM around the end of an ordinary look: the status is the job's own or a TERM's; never 0 with a call missing.
    tally, wrong = {}, []
    w = World()
    lengths = [w.run()["s"] for _ in range(5)]
    mean = sorted(lengths)[2]
    print("ordinary looks last", lengths)
    for _ in range(150):
        w.service.calls.clear()
        child = w.start()
        time.sleep(max(0, mean - 0.05 + random.uniform(-0.08, 0.08)))
        if child.poll() is None:
            child.send_signal(signal.SIGTERM)
        result = finish(child)
        key = (result["code"], len(w.service.calls))
        tally[key] = tally.get(key, 0) + 1
        if result["left"] or (result["code"] == 0 and len(w.service.calls) != 3):
            wrong.append(result)
    print("TERM near the end, (exit, calls): times", dict(sorted(tally.items())), "wrong", wrong, flush=True)


def early():
    """A TERM that comes while the first shell starts its job. The look is replaced by a `timeout` that only waits 0.4 s and
    ends with 0, so exit 0 means that the TERM was lost. Then the same with the whole look."""
    print("== a very early TERM")
    text = LOOK.read_text()
    line, got = 'env -i "${keep[@]}" timeout -k 1 42', "job=$!\n"
    assert text.count(line) == 1 and text.count("\n" + got) == 1
    # Proposed repair: a TERM that came before the job had a number is passed on as soon as it has one.
    repaired = text.replace("\n" + got, "\n" + got + '[ -z "$term" ] || kill -TERM "$job"\n')
    for name, script in [("head", text), ("repaired copy", repaired)]:
        w = World(tools={"timeout": "#!/bin/sh\nexec sleep 0.4\n"})
        copy = w.dir / "look-copy.sh"
        copy.write_text(script)
        tally, lost_at = {}, []
        for _ in range(500):
            child = w.start(look=copy)
            began = time.perf_counter()
            delay = random.uniform(0.0004, 0.0025)
            while time.perf_counter() - began < delay:
                pass
            child.send_signal(signal.SIGTERM)
            code = child.wait()
            child.stdout.close()
            child.stderr.close()
            tally[code] = tally.get(code, 0) + 1
            if code == 0:
                lost_at.append(round(delay * 1000, 2))
        print(f"{name}: exits after an early TERM: {tally}, lost at ms {sorted(lost_at)[:12]}", flush=True)
        # The same moment made certain, with the whole look: the TERM comes between `trap` and `job=$!`.
        w = World()
        copy = w.dir / "look-copy.sh"
        copy.write_text(script.replace(line, "kill -TERM $$\n" + line))
        show(f"{name}: TERM between `trap` and `job=$!`, whole look", w.run(look=copy), w)


def limits():
    print("== the last limit, and everything slow at the same time")
    deaf = '#!/bin/bash\ntrap "" TERM\nexec sleep 100\n'
    deaf_docker = deaf
    jobs = {}
    for program in ["timeout", "gnutimeout"]:
        tools = with_timeout(program)
        jobs[f"{program}: date deaf and hanging"] = World(tools={**tools, "date": deaf})
        jobs[f"{program}: awk deaf and hanging"] = World(tools={**tools, "awk": deaf})
        jobs[f"{program}: cmp deaf and hanging"] = World(tools={**tools, "cmp": deaf})
        jobs[f"{program}: flock deaf and hanging"] = World(tools={**tools, "flock": deaf})
        jobs[f"{program}: stat deaf and hanging"] = World(tools={**tools, "stat": deaf})
        jobs[f"{program}: docker, df, free, curl all deaf and hanging"] = World(tools={**tools, "docker": deaf_docker, "df": deaf, "free": deaf, "curl": deaf})
        # As long as each may take and still be good; the services answer after 3.7 s.
        slow = {"inspect": 1.8, "info": 1.8, "df": 1.8, "free": 1.8, "logs": 4.7, "urgent": 14.7, "erase": 12.7}
        jobs[f"{program}: all slow and good"] = World(tools=tools, times=slow, service=Service(slow=3.7))
        # The longest way: every answer good at the last moment, and every curl deaf until its KILL.
        jobs[f"{program}: all slow, every curl deaf"] = World(tools={**tools, "curl": deaf}, times=slow)

    def one(item):
        name, world = item
        return name, world, world.run()

    with concurrent.futures.ThreadPoolExecutor(len(jobs)) as pool:
        for name, world, result in pool.map(one, jobs.items()):
            show(name, result, world)
            again = World(project=world.project)
            show("   the next look", again.run(), again)


if __name__ == "__main__":
    for group in sys.argv[1:]:
        {"ids": ids, "start": start, "signals": signals, "early": early, "limits": limits}[group]()
