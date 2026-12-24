"""Breaks one place at a time in a copy of scripts/ and runs the recorder's tests there (the five of F-T-039-1704, then the narrow pass)."""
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
G, D, C = "phone-test-guard.ts", "phone-call-test-deps.ts", "phone-call-test.ts"
REC = ["phone-record", "phone-recorder"]
MUTANTS = [
    ("control", T, "", "", REC),
    ("1704 heads of the log count as lines", P, 'if (text.startsWith("---------")) return;', "", REC),
    ("1704 the 20 s from the start of the record", P, "(context.launched.get(track.phone.serial) ?? start) + SILENT_MS", "start + SILENT_MS", REC),
    ("1704 the last look goes on after a failed try", P, "else if (until !== undefined) break;", "", REC),
    ("1704 no allowance for drift", T, "Math.abs(b.at - a.at) * DRIFT", "0", REC),
    ("1704 the note keeps `recording`", C, "delete note.recording;", "", ["phone-call-test"]),
    ("1701 no stamp is passed twice", T, "const again = twice.some(", "const again = false && twice.some(", REC),
    ("1701 `since` is not looked at", T, "arrived >= t.since && ", "", REC),
    ("1701 a set forward counts too", T, " || after.offset.from >= before.offset.from) return []", ") return []", REC),
    ("1701 no margin", T, "const TWICE_MARGIN_MS = 100", "const TWICE_MARGIN_MS = 0", REC),
    ("1701 lower edge of the stretch missing", T, "from: after.phone - gap, to: before.phone + gap", "from: after.phone, to: before.phone + gap", REC),
    ("1701 upper edge of the stretch missing", T, "to: before.phone + gap", "to: after.phone + gap", REC),
    ("1702 the last look has no end", P, "deps.now() < until)", "true)", REC),
    ("1702 the last look asks with the usual limit", P, "until === undefined ? LOOK_LIMIT_MS : until - sent", "LOOK_LIMIT_MS", REC),
    ("1702 the word is said also after a quick look", P, "asked.abort();", "", REC),
    ("1703 the reason is never said", P, "const why = track.readers.length ? undefined", "const why = true ? undefined", REC),
    ("1705 the command's list drops the limit", G, "exec(adb, args, limitMs)", "exec(adb, args)", ["phone-test-gate"]),
    ("1705 the adapter drops the limit", D, "Math.min(limitMs, defaults.adbCallTimeoutMs)", "defaults.adbCallTimeoutMs", ["phone-test-gate", "phone-record-io"]),
    ("1705 longer than the general limit", D, "Math.min(limitMs, defaults.adbCallTimeoutMs)", "limitMs", ["phone-test-gate", "phone-record-io"]),
]
for name, file, old, new, tests in MUTANTS:
    original = (root / "scripts" / file).read_text()
    if old and original.count(old) < 1:
        print(f"{name}: the text was not found", flush=True)
        continue
    target = copy / "scripts" / file
    target.write_text(original.replace(old, new, 1) if old else original)
    res = subprocess.run(["node", "--import", "tsx", "--test", "--test-concurrency=1", *[f"scripts/{t}.test.ts" for t in tests]],
                         cwd=copy, capture_output=True, text=True, timeout=90)
    failed = [line for line in res.stdout.splitlines() if line.startswith("ℹ fail")]
    print(f"{name}: {'NOT noticed' if res.returncode == 0 else 'noticed'} ({failed[0] if failed else 'no count'})", flush=True)
    target.write_text(original)
