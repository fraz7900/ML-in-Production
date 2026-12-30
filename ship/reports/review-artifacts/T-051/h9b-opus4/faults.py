"""Round 3 (Opus): planted faults, each in a temporary copy (never in the tracked file), against look.test.ts of today and,
for the last group, look.sh and look.test.ts of round 1 (926e6d63b). All side by side; each copy goes away by itself.

  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review3/faults.py
"""
import concurrent.futures
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
Y = "projects/yaarian/"
SLOW = "what hangs|helper that ignores TERM"
DEFAULT = "without a project line"  # uses the lock of the real default set, so these run one after the other

FAST = [
    ("control", "", ""),
    ("exit status always 0", 'exit "$status"', "exit 0"),
    ("the settings file is not held", "  flock -n 8 || no_lock\n", ""),
    ("the open file is not asked whether it is a file", "[ -f /proc/self/fd/8 ] &&\n", "true &&\n"),
    ("curl's limit leaves the group", "timeout --foreground -s KILL 5 curl", "timeout -s KILL 5 curl"),
    ("curl's limit 50 s", "-s KILL 5 curl", "-s KILL 50 curl"),
    ("an empty authority is let through", "[[ -n $authority && $authority", "[[ $authority"),
    ("no --disallow-username-in-url", " --disallow-username-in-url", ""),
    ("the clock's exit is not asked", ' || now=""', ""),
    ("more arguments are let through", "(($# == 1)) || bad_settings", "(($# >= 1)) || bad_settings"),
    ("DOCKER_* not kept", 'do keep+=("$name=${!name}"); done', "do :; done"),
    ("the lock may be a folder", '[ -f "$lock" ] && exec 9', "exec 9"),
    ("the lock is opened for writing", 'exec 9<"$lock"', 'exec 9>>"$lock"'),
    ("TERM is not passed on", "trap 'term=1; kill -TERM \"$job\"' TERM\n", ""),
    ("no second wait after a TERM", 'if [ -n "$term" ]; then wait "$job"; status=$?; fi', ":"),
    ("the body is not thrown away", " -o /dev/null", ""),
    ("main keeps its stderr", "main() { # the settings file\n  exec 2>/dev/null\n", "main() {\n"),
    ("1117: wrong project for inspect", '"$project-$service-1"', '"wrong-$service-1"'),
    ("1117: erasing=off alone counts", '= "result=ok" ]\n}', '= "result=ok" ] || [ "$lines" = "erasing=off" ]\n}'),
    ("1117: the refusal takes 3 s", "no_lock() { echo", "no_lock() { sleep 3; echo"),
    ("1103: 640 counts", "== *00 ]]", "== *[04]0 ]]"),
    ("1103: 604 counts", "== *00 ]]", "== *0[04] ]]"),
    ("1103: df's folder unquoted", '-- "$root"', "-- $root"),
]
SLOW_FAULTS = [
    ("the group is not killed", 'kill -KILL -- "-$job"\n', ""),
    ("the last limit 60 s", "timeout -k 1 42", "timeout -k 1 60"),
    ("1117: no limit on docker logs", "timeout --foreground -k 1 5 docker logs", "docker logs"),
    ("1117: no limit on erase check", "timeout --foreground -k 1 13 docker exec", "docker exec"),
]
DEFAULT_FAULTS = [
    ("control", "", ""),
    ("1103: a last line without its end is lost", ' || [ -n "$line" ]', ""),
    ("1103: another default project", "project=yaarian-server", "project=yaarian"),
]


def show(ref, name):
    return (ROOT / Y / name).read_text() if ref is None else subprocess.check_output(["git", "show", f"{ref}:{Y}{name}"], cwd=ROOT, text=True)


def attempt(name, old, new, choose, ref=None, held=None):
    script = show(ref, "infra/server/look.sh")
    assert not old or script.count(old) == 1, (name, script.count(old))
    with tempfile.TemporaryDirectory(dir=HERE, prefix="fault-") as folder:
        folder = Path(folder)
        for part, text in [("infra/server/look.sh", script.replace(old, new) if old else script),
                           ("scripts/look.test.ts", show(ref, "scripts/look.test.ts")), ("package.json", '{"type":"module"}\n')]:
            (folder / part).parent.mkdir(parents=True, exist_ok=True)
            (folder / part).write_text(text)
        began = time.monotonic()
        holder = subprocess.Popen(["flock", "-o", held, "sleep", "30"]) if held else None
        time.sleep(0.2 if held else 0)
        ran = subprocess.run(["node", "--test", "--test-reporter=tap", *choose, str(folder / "scripts/look.test.ts")], cwd=folder, text=True,
                             capture_output=True, env={"PATH": os.environ["PATH"], "HOME": str(folder), "TMPDIR": str(folder)})
        if holder:
            holder.terminate()
            holder.wait()
        lines = [line.strip() for line in ran.stdout.splitlines()]
        red = [line.split(" - ", 1)[1][:75] for line in lines if line.startswith("not ok ") and "look.test.ts" not in line]
        count = next((line for line in lines if line.startswith("# tests")), "?")
        return f"{'RED  ' if ran.returncode else 'green'} {ref or 'head':9} {name} ({count}, {time.monotonic() - began:.0f} s) {red}"


def main():
    with concurrent.futures.ThreadPoolExecutor(12) as pool:
        waiting = [pool.submit(attempt, *fault, [f"--test-name-pattern={SLOW}"]) for fault in SLOW_FAULTS]
        waiting += [pool.submit(attempt, *fault, [f"--test-skip-pattern={SLOW}|{DEFAULT}"]) for fault in FAST]
        body = ("the body is not thrown away", " -o /dev/null", "")
        waiting += [pool.submit(attempt, *fault, ["--test-name-pattern=all well"], ref) for ref in ["926e6d63b", "1da102c60"]
                    for fault in [("control", "", ""), body]]
        for one in waiting:
            print(one.result(), flush=True)
    for fault in DEFAULT_FAULTS:
        print(attempt(*fault, [f"--test-name-pattern={DEFAULT}"]), flush=True)
    print(attempt("no fault, but a look at the default set holds its lock", "", "", [f"--test-name-pattern={DEFAULT}"],
                  held="/run/lock/yaarian-server-look.lock"), flush=True)


def repairs():
    """Proposed repairs on copies: the service answers with a body again (1191), the early TERM (1190), a name of its own
    for the case without a project line cannot be had, so 1192 is only shown above."""
    test = show(None, "scripts/look.test.ts")
    old = '{ location: "/secret-followed" }).end();'
    assert test.count(old) == 1
    script = show(None, "infra/server/look.sh")
    assert script.count("\njob=$!\n") == 1
    early = script.replace("\njob=$!\n", '\njob=$!\n[ -z "$term" ] || kill -TERM "$job"\n')
    body = test.replace(old, old.replace(".end()", '.end("x")'))
    skip = f"--test-skip-pattern={SLOW}|{DEFAULT}"

    def one(name, look, cases):
        with tempfile.TemporaryDirectory(dir=HERE, prefix="repair-") as folder:
            folder = Path(folder)
            for part, text in [("infra/server/look.sh", look), ("scripts/look.test.ts", cases), ("package.json", '{"type":"module"}\n')]:
                (folder / part).parent.mkdir(parents=True, exist_ok=True)
                (folder / part).write_text(text)
            ran = subprocess.run(["node", "--test", "--test-reporter=tap", skip, str(folder / "scripts/look.test.ts")], cwd=folder, text=True,
                                 capture_output=True, env={"PATH": os.environ["PATH"], "HOME": str(folder), "TMPDIR": str(folder)})
            red = [line.strip()[:80] for line in ran.stdout.splitlines() if line.startswith("    not ok") or line.startswith("not ok")]
            return f"{'RED  ' if ran.returncode else 'green'} {name} {len(red)} {red[:2]}"

    jobs = [("test with a body, look.sh of the head", script, body), ("test with a body, body not thrown away", script.replace(" -o /dev/null", ""), body),
            ("test with a body, early TERM repaired", early, body)]
    with concurrent.futures.ThreadPoolExecutor(3) as pool:
        for line in pool.map(lambda job: one(*job), jobs):
            print(line, flush=True)


if __name__ == "__main__":
    repairs() if sys.argv[1:] == ["repairs"] else main()
