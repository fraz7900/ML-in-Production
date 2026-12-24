"""Breaks one line at a time in a copy of scripts/ and runs the recorder's tests there. usage: mutants.py"""
import os
import subprocess
from pathlib import Path

here = Path(__file__).resolve().parent
root = here.parent.parent / "projects/yaarian"
copy = here / "mut"
(copy / "scripts").mkdir(parents=True, exist_ok=True)
for name in ("node_modules", "services", "packages", "apps", "package.json", "tsconfig.json", "infra"):
    link = copy / name
    if (root / name).exists() and not link.exists():
        link.symlink_to(root / name)
for source in (root / "scripts").iterdir():
    if source.is_file():
        (copy / "scripts" / source.name).write_bytes(source.read_bytes())

T, R, P = "phone-record-time.ts", "phone-record.ts", "phone-recorder.ts"
MUTANTS = [
    ("control", T, "", ""),
    ("no cap at the arrival", T, "Math.min(stamp - offset.from + slowest.get(starts[i]!)! - behind, arrived)", "stamp - offset.from + slowest.get(starts[i]!)! - behind"),
    ("answers that do not fit are used", T, " || !fit(before, after)) return null", ") return null"),
    ("late end never reaches further", T, "+ slowest.get(starts[i]!)! - behind, arrived", ", arrived"),
    ("first line lost is no new start", T, "line.n === 1 || line.t < (lines[i - 1]?.line.t ?? 0)", "line.n === 1"),
    ("a gone phone is 'by itself'", P, '!(await present(track))) reader.end = "cable"', '!(await present(track))) reader.end = "ended by itself"'),
    ("a reader starts for a phone that is not there", P, "first && (await present(track)) && !signal.aborted", "first && !signal.aborted"),
    ("never says 'read again'", P, "if (broken) say(", "if (false) say("),
    ("log heads count as lines", P, 'if (text.startsWith("---------")) return;', ""),
    ("silence counted from the start of the record only", P, "(context.launched.get(track.phone.serial) ?? start) + SILENT_MS", "start + SILENT_MS"),
    ("a reader's end time is its start", P, "reader.to = deps.now();", "reader.to = reader.from;"),
    ("no last answer of the clock", P, "sampleClock(track, 3, true)", "Promise.resolve()"),
    ("the last answer is tried on and on", P, "else if (last) break;", ""),
    ("the database is waited for without limit", P, "await Promise.race([database.end().catch(() => {}), deps.sleep(CLOSE_LIMIT_MS, wait.signal)]);", "await database.end().catch(() => {});"),
    ("drift counted as a jump", T, "Math.abs(b.at - a.at) * DRIFT", "0"),
    ("wall clock at the end left out", R, "byWallClock: (nowWall - startWall) / 1000", "byWallClock: s(now)"),
    ("the recording note stays after a good end", "phone-call-test.ts", "delete note.recording;", ""),
]
tests = [f"scripts/{t}.test.ts" for t in ("phone-record", "phone-recorder", "phone-record-io", "phone-call-test", "phone-test-recovery")]
for name, file, old, new in MUTANTS:
    original = (root / "scripts" / file).read_text()
    if original.count(old) < 1:
        print(f"{name}: the text was not found")
        continue
    target = copy / "scripts" / file
    target.write_text(original.replace(old, new, 1) if old else original)
    chosen = tests if name == "control" or file == "phone-call-test.ts" else tests[:2]
    res = subprocess.run(["node", "--import", "tsx", "--test", "--test-concurrency=2", *chosen], cwd=copy, capture_output=True, text=True, timeout=100, env=os.environ)
    failed = [line for line in res.stdout.splitlines() if line.startswith("ℹ fail")]
    print(f"{name}: {'NOT noticed' if res.returncode == 0 else 'noticed'} ({failed[0] if failed else 'no count'})", flush=True)
    target.write_text(original)
