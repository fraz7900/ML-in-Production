# From the worktree root: python3 -I data/s4-4i-opus-r2/window.py
# A real terminal window: pseudo-terminal -> interactive bash -> tsx -> the command. Then the window is closed.
# Stand-in adb, own lock and note. Signals go only to processes that this file started.
import json, os, pty, select, subprocess, sys, time
ROOT = os.getcwd()
HERE = os.path.join(ROOT, "data/s4-4i-opus-r2")
CLI = "projects/yaarian/node_modules/tsx/dist/cli.mjs"
CHILD = "data/s4-4i-opus-r2/phone-call-test-child.ts"

def folder(name, lock):
    state = os.path.join(HERE, f"win-{os.getpid()}-{name}")
    os.makedirs(state)
    env = {k: os.environ[k] for k in ("PATH", "HOME")}
    env.update(TERM="dumb", TMPDIR="data/s4-4i-opus-r2/t", TSX_DISABLE_CACHE="1", FAKE_LOCK=lock, FAKE_STATE=state,
               FAKE_ADB=os.path.join(HERE, "fake-adb.mjs"), FAKE_NOTE=os.path.join(state, "note.json"), PS1="$ ", HISTFILE="")
    return state, env

def window(env, line):
    pid, fd = pty.fork()
    if pid == 0:
        os.chdir(ROOT)
        os.execvpe("bash", ["bash", "--norc", "--noprofile", "-i"], env)
    os.write(fd, (line + "\n").encode())
    return pid, fd

def read(fd, until, limit=20):
    out, end = "", time.time() + limit
    while until not in out and time.time() < end:
        if select.select([fd], [], [], 0.2)[0]:
            try: out += os.read(fd, 65536).decode(errors="replace")
            except OSError: break
    return out

def wait_file(path, limit=15):
    end = time.time() + limit
    while not os.path.exists(path):
        if time.time() > end: raise SystemExit(f"waited too long for {path}")
        time.sleep(0.02)

def mine(state):
    """Processes that carry this state folder in their environment."""
    found = []
    for p in filter(str.isdigit, os.listdir("/proc")):
        try: env = open(f"/proc/{p}/environ", "rb").read()
        except OSError: continue
        if state.encode() in env: found.append((int(p), open(f"/proc/{p}/cmdline", "rb").read().replace(b"\0", b" ").decode()[-60:]))
    return found

def quick(env, mode):
    r = subprocess.run(["node", CLI, CHILD, mode], cwd=ROOT, env=env, capture_output=True, text=True, timeout=60, stdin=subprocess.DEVNULL)
    return r.returncode, (r.stdout + r.stderr).strip().split("\n")[-1][:200]

def note(state): return json.load(open(os.path.join(state, "note.json")))
def text(path): return open(path).read() if os.path.exists(path) else ""

def go(name, mode, slow, how):
    lock = f"opus-win-{os.getpid()}-{name}"
    state, env = folder(name, lock)
    other, other_env = folder(name + "-other", lock)
    run = f"node {CLI} {CHILD} "
    pid, fd = window(env, run + "run")
    out = read(fd, "Ready.")
    assert "Ready." in out, out
    if mode == "stop":  # the run crashes first, then --stop is what is in the window
        os.kill(note(state)["runner"]["pid"], 9)
        time.sleep(0.5)
    open(os.path.join(state, "hang"), "w").write(slow)
    if mode == "stop":
        os.write(fd, (run + "stop\n").encode())
        wait_file(os.path.join(state, "hanging"))
    began = time.time()
    if how == "close": os.close(fd)
    else:
        launcher = [p for p, c in mine(state) if "cli.mjs" in c]
        os.kill(launcher[0], 15)
    if mode == "run": wait_file(os.path.join(state, "hanging"))
    # A command is out now: nobody else may get in.
    meanwhile = quick(other_env, "run")
    while [c for p, c in mine(state) if "phone-call-test-child" in c and p != pid]:
        if time.time() - began > 60: print("STILL THERE", mine(state)); break
        time.sleep(0.05)
    took = round(time.time() - began, 1)
    open(os.path.join(state, "hang"), "w").write("no such words")
    if how == "close": os.waitpid(pid, 0)
    else:
        os.close(fd); os.waitpid(pid, 0)
    print(json.dumps({"case": name, "meanwhile": meanwhile, "seconds to the end": took, "note": note(state), "ports left": text(os.path.join(state, "maps")),
                      "apps": [text(os.path.join(state, f"open-FAKE_{n}")) for n in ("ONE", "TWO")], "processes left": mine(state),
                      "after it, --stop": quick(env, "stop"), "ports then": text(os.path.join(state, "maps"))}, indent=1), flush=True)

os.makedirs(os.path.join(HERE, "t"), exist_ok=True)
# "hang" makes a command last until the limit of 1.5 s + 2 s; "sleepy" words nothing hangs.
go("close-run", "run", "--remove tcp:17881", "close")
go("close-stop", "stop", "--remove tcp:17881", "close")
go("term-run", "run", "--remove tcp:17881", "term")
go("term-stop", "stop", "--remove tcp:17881", "term")
