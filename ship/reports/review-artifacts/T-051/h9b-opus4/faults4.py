"""Round 4 (Opus): each repaired line taken back once and the last round's faults again, in temporary copies, never in the
tracked files; at most four copies of the test side by side. The lists of faults.py (last round) are used unchanged.

  flock -w 7000 /tmp/yaarian-tests-a.lock python3 -I data/h9b-review4/faults4.py back|old|slow
back: the repaired lines. old: the last round's list. slow: no fault, four copies on one processor core with a busy loop.
To save time the slow cases are cut down in the copy: the hang case keeps its first row, the helper case its TERM rows
(and one row with the last limit where the fault is about that limit).
"""
import concurrent.futures
import importlib.util
import os
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
spec = importlib.util.spec_from_file_location("faults", HERE / "faults.py")
faults = importlib.util.module_from_spec(spec)
spec.loader.exec_module(faults)
LAST = "83cf89fe1275099fa1170b3409681a69d4f6c54e"
SCRIPT = faults.show(None, "infra/server/look.sh")
OLD_SCRIPT = faults.show(LAST, "infra/server/look.sh")
TEST = faults.show(None, "scripts/look.test.ts")
QUICK = f"--test-skip-pattern={faults.SLOW}|{faults.DEFAULT}"
HELPER = "--test-name-pattern=helper that ignores TERM"
HANG = "--test-name-pattern=what hangs"
DEFAULT = f"--test-name-pattern={faults.DEFAULT}"
DEFAULT_LOCK = "/run/lock/yaarian-server-look.lock"


def change(text, old, new):
    assert not old or text.count(old) == 1, (old, text.count(old))
    return text.replace(old, new) if old else text


ROWS = "...TIMEOUTS.flatMap((program) => [false, true].map((term) => ({ program, term }))),"
TERM_ROWS = change(TEST, ROWS, "...TIMEOUTS.map((program) => ({ program, term: true })),")
ERREXIT_ROW = change(TEST, ROWS, "")
LIMIT_ROW = change(TEST, ROWS, '{ program: "timeout", term: false },')
FIRST = TEST.index(', [{ ready: "hang" }')
FIRST_HANG = TEST[:FIRST] + ",\n" + TEST[TEST.index("  ], async ([world, called, bad])", FIRST):]


def attempt(name, script, test, choose, held=0):
    with tempfile.TemporaryDirectory(dir=HERE, prefix="fault-") as text:
        folder = Path(text)
        for part, content in [("infra/server/look.sh", script), ("scripts/look.test.ts", test), ("package.json", '{"type":"module"}\n')]:
            (folder / part).parent.mkdir(parents=True, exist_ok=True)
            (folder / part).write_text(content)
        holder = subprocess.Popen(["flock", "-o", DEFAULT_LOCK, "sleep", str(held)]) if held else None
        time.sleep(0.3 if held else 0)
        began = time.monotonic()
        ran = subprocess.run(["node", "--test", "--test-reporter=tap", choose, str(folder / "scripts/look.test.ts")], cwd=folder, text=True,
                             capture_output=True, env={"PATH": os.environ["PATH"], "HOME": text, "TMPDIR": text})
        if holder:
            holder.wait()
        lines = [line.strip() for line in ran.stdout.splitlines()]
        red = [line.split(" - ", 1)[1][:70] for line in lines if line.startswith("not ok ") and "look.test.ts" not in line]
        why = [line[:230] for line in lines if line.startswith(("error:", "+  ", "'{", "'["))][:4] if ran.returncode else []
        count = next((line for line in lines if line.startswith("# tests")), "?")
        return f"{'RED  ' if ran.returncode else 'green'} {name} ({count}, {time.monotonic() - began:.0f} s) {red}" + "".join(f"\n        {x}" for x in why)


def side_by_side(jobs):
    with concurrent.futures.ThreadPoolExecutor(4) as pool:
        for one in [pool.submit(attempt, *job) for job in jobs]:
            print(one.result(), flush=True)


NEW_LINE = '\n[ -z "$term" ] || kill -TERM "$job"\n'
GUARD, PLAIN = '[ -z "$job" ] || kill -TERM "$job"\' TERM', 'kill -TERM "$job"\' TERM'
MODE = "=~ ^[0-9]{1,4}\\ [0-7]*00$ ]]"


def back():
    fault = lambda old, new: change(SCRIPT, old, new)
    side_by_side([
        ("control, errexit row alone", SCRIPT, ERREXIT_ROW, HELPER),
        ("1201: +e taken out, errexit row alone", fault("set +e -uo", "set -uo"), ERREXIT_ROW, HELPER),
        ("1201: +e taken out", fault("set +e -uo", "set -uo"), TEST, QUICK),
        ("1200: the new line taken out", fault(NEW_LINE, "\n"), TEST, QUICK),
        ("1200: the guard in the trap taken out", fault(GUARD, PLAIN), TEST, QUICK),
        ("1200: the trap forgets the TERM", fault("trap 'term=1; ", "trap '"), TEST, QUICK),
        ("1120: any size", fault(MODE, "=~ ^[0-9]+\\ [0-7]*00$ ]]"), TEST, QUICK),
        ("1120: five digits", fault(MODE, "=~ ^[0-9]{1,5}\\ [0-7]*00$ ]]"), TEST, QUICK),
        ("1191: the body is not thrown away", fault(" -o /dev/null", ""), TEST, QUICK),
        ("1202: no project flock", fault(" && flock -n 9", ""), TEST, QUICK),
        ("look.sh of the last head", OLD_SCRIPT, TEST, QUICK),
        ("look.sh of the last head, errexit row alone", OLD_SCRIPT, ERREXIT_ROW, HELPER),
        ("control", SCRIPT, TEST, QUICK),
    ])
    print(attempt("1203: the default lock held for 5 s, no fault", SCRIPT, TEST, DEFAULT, 5), flush=True)


def old():
    changed = {
        "TERM is not passed on": ("trap 'term=1; " + GUARD + "\n", ""),
        "1103: 640 counts": (MODE, "=~ ^[0-9]{1,4}\\ [0-7]*[04]0$ ]]"),
        "1103: 604 counts": (MODE, "=~ ^[0-9]{1,4}\\ [0-7]*0[04]$ ]]"),
    }
    slow_cases = {"the group is not killed": (TERM_ROWS, HELPER), "the last limit 60 s": (LIMIT_ROW, HELPER)}
    jobs = [(name, change(SCRIPT, was, new), *slow_cases.get(name, (FIRST_HANG, HANG))) for name, was, new in faults.SLOW_FAULTS]
    jobs += [(name, change(SCRIPT, *changed.get(name, (was, new))), TEST, QUICK) for name, was, new in faults.FAST]
    side_by_side(jobs)
    for name, was, new in faults.DEFAULT_FAULTS:
        print(attempt(name, change(SCRIPT, was, new), TEST, DEFAULT), flush=True)


def slow():
    os.sched_setaffinity(0, {15})
    busy = subprocess.Popen([sys.executable, "-c", "while True: pass"])
    try:
        side_by_side([(f"one core, quick cases, copy {n}", SCRIPT, TEST, QUICK) for n in range(2)]
                     + [(f"one core, TERM rows, copy {n}", SCRIPT, TERM_ROWS, HELPER) for n in range(2)])
    finally:
        busy.kill()
        busy.wait()


EARLY = 'test("a TERM before the number of the job is known ends the look too", async () => {'


def many():
    """No fault: the new cases themselves, many times over, on two cores that each have a busy loop as well."""
    row = '    { program: "timeout", term: true, env: { SHELLOPTS: "errexit" } },\n'
    rows = change(change(TEST, ROWS, ""), row, "    ...Array.from({ length: 40 }, (_, i) => ({ program: TIMEOUTS[i % 2]!, term: true, env: { SHELLOPTS: i % 4 < 2 ? \"errexit\" : \"\" } })),\n")
    early = change(TEST, EARLY, "for (let i = 0; i < 40; i++) " + EARLY)
    second = change(TEST, 'test("a second look ends at once', 'for (let i = 0; i < 25; i++) test("a second look ends at once')
    os.sched_setaffinity(0, {14, 15})
    busy = [subprocess.Popen([sys.executable, "-c", "while True: pass"]) for _ in range(2)]
    try:
        side_by_side([("helper case, 40 TERM rows, copy 1", SCRIPT, rows, HELPER), ("helper case, 40 TERM rows, copy 2", SCRIPT, rows, HELPER),
                      ("early TERM case, 40 times", SCRIPT, early, "--test-name-pattern=a TERM before the number"),
                      ("second look case, 25 times", SCRIPT, second, "--test-name-pattern=a second look ends at once")])
    finally:
        for one in busy:
            one.kill()
            one.wait()


if __name__ == "__main__":
    {"back": back, "old": old, "slow": slow, "many": many}[sys.argv[1]]()
