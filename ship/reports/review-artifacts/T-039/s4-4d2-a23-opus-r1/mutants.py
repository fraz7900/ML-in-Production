#!/usr/bin/python3 -I
"""Breaks a COPY of the recorder one place at a time; says which breakages the author's tests do not notice."""
import shutil
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

HERE = Path(__file__).resolve().parent
YAARIAN = HERE.parents[1] / "projects" / "yaarian"
R, IO, DEPS, CMD = "phone-recorder.ts", "phone-record-io.ts", "phone-call-test-deps.ts", "phone-call-test.ts"
FAST = ["phone-recorder.test.ts", "phone-record.test.ts"]
SLOW = ["phone-record-io.test.ts", "phone-call-test.test.ts", "phone-test-gate.test.ts"]
MUTANTS = [
    ("m01 no pause filter: ports never checked", R, "await checkPorts(track);", "", FAST),
    ("m02 launch time ignored", R, "(context.launched.get(track.phone.serial) ?? start)", "start", FAST),
    ("m03 phone offset ignored in -T", R, " + first.offset.from;", ";", FAST),
    ("m04 no --user current", R, '? [] : ["--user", "current"]', "? [] : []", FAST),
    ("m05 database never closed at the end", R, "await open?.end().catch(() => {});\n  };", "};", FAST),
    ("m06 database not closed after an error", R, "await open?.end().catch(() => {});\n        open = undefined;", "open = undefined;", FAST),
    ("m07 fault in a source is called ended by hand", R, 'end = "stopped by a fault";', "", FAST),
    ("m08 no uid column asked", R, '"-v", "uid",', "", FAST),
    ("m09 no epoch asked", R, '"-v", "epoch",', "", FAST),
    ("m10 no tag filter", R, '"ReactNativeJS:V", "*:S"', '"*:V"', FAST),
    ("m11 port 3000 compared with 3000", R, "port === 3000 ? Number(context.backendBase.port) : port", "port", FAST),
    ("m12 stop sends no signal", IO, 'kill("SIGTERM");', "", SLOW),
    ("m13 no SIGKILL afterwards", IO, 'last = setTimeout(() => kill("SIGKILL"), 2_000);', "", SLOW),
    ("m14 not read only", IO, 'options: "-c default_transaction_read_only=on",', "", SLOW),
    ("m15 clock look waits a minute", DEPS, ' || args[4] === "+%s.%N"', "", SLOW),
    ("m16 launch not noted", CMD, "launched.set(args[1]!, performance.now());", "{}", SLOW),
    ("m17 recorder gets no database", CMD, "database: plannedDb, launched", "database: undefined, launched", SLOW),
    ("m18 step 7 does not record", DEPS, "await recordCall(ctx, defaultRecordDeps());", "", SLOW),
    ("m19 begins a dump after Ctrl-C", R, "const dumps = async (track: Track) => {\n    while (!signal.aborted) {",
     "const dumps = async (track: Track) => {\n    for (let more = true; more; more = !signal.aborted) {", FAST),
    ("m21 control of the slow group", IO, "const MAX_PARTIAL = 100_000;", "const MAX_PARTIAL = 100_000; ", SLOW),
    ("m20 no unmutated change (control)", R, "const RETRY_MS = 1_000;", "const RETRY_MS = 1_000; ", FAST),
]


def run(job):
    name, file, old, new, tests = job
    root = HERE / "mut" / name.split()[0]
    shutil.copytree(YAARIAN / "scripts", root / "scripts", dirs_exist_ok=True)
    for link in ("node_modules", "packages", "services", "package.json", "apps", "infra"):
        if not (root / link).exists():
            (root / link).symlink_to(YAARIAN / link)
    (root / "data").mkdir(exist_ok=True)
    path = root / "scripts" / file
    text = path.read_text()
    if text.count(old) != 1:
        return f"{name}: PATTERN FOUND {text.count(old)} TIMES"
    path.write_text(text.replace(old, new))
    done = subprocess.run([str(YAARIAN / "node_modules/.bin/tsx"), "--test", "--test-concurrency=1",
                           *[str(root / "scripts" / t) for t in tests]], capture_output=True, text=True, timeout=170)
    return f"{name}: {'NOT NOTICED' if done.returncode == 0 else 'noticed'}"


with ThreadPoolExecutor(2) as pool:
    for line in pool.map(run, [m for m in MUTANTS if m[4] is SLOW]):
        print(line, flush=True)
