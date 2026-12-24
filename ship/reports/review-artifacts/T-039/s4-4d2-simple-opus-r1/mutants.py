"""Breaks one place at a time in a copy of scripts/ and runs the recorder's tests there. Argument: which half (0 or 1)."""
import subprocess
import sys
from pathlib import Path

half = int(sys.argv[1])
here = Path(__file__).resolve().parent
root = here.parent.parent / "projects/yaarian"
copy = here / f"mut{half}"
(copy / "scripts").mkdir(parents=True, exist_ok=True)
for name in ("node_modules", "services", "packages", "apps", "package.json", "tsconfig.json", "infra"):
    link = copy / name
    if (root / name).exists() and not link.exists():
        link.symlink_to(root / name)
for source in (root / "scripts").iterdir():
    if source.is_file():
        (copy / "scripts" / source.name).write_bytes(source.read_bytes())

T, R, P, C = "phone-record-time.ts", "phone-record.ts", "phone-recorder.ts", "phone-call-test.ts"
REC = ["phone-record", "phone-recorder"]
CALL = ["phone-call-test"]
MUTANTS = [
    ("control", T, "", "", REC),
    ("no margin for drift", T, "const MARGIN_MS = 50", "const MARGIN_MS = 0", REC),
    ("answers may be 10 min apart", T, "FAR_APART_MS = 60_000", "FAR_APART_MS = 600_000", REC),
    ("only the answer before counts", T, "envelope([before, after])", "envelope([before])", REC),
    ("only the answer after counts", T, "envelope([before, after])", "envelope([after])", REC),
    ("a time may lie after the arrival", T, "Math.min(stamp - offset.from + margin, arrived)", "stamp - offset.from + margin", REC),
    ("ten times the drift is still one clock", T, "Math.abs(b.at - a.at) * DRIFT;", "Math.abs(b.at - a.at) * DRIFT * 100;", REC),
    ("a late stamp does not widen", T, "(stamp - line.t - fastest.get(starts[i]!)!)", "0", REC),
    ("held only against the kept answer", P, "[track.samples.at(-1), answered.get(track)]", "[track.samples.at(-1)]", REC),
    ("held only against the last answer", P, "[track.samples.at(-1), answered.get(track)]", "[answered.get(track)]", REC),
    ("the computer is not looked at first", P, "    lookAtOwnClocks();\n    const other", "    const other", REC),
    ("no steady look at the own clocks", P, "watching(), ", "", REC),
    ("own clocks may move apart by 20 s", P, "OWN_CLOCKS_APART_MS = 1_000", "OWN_CLOCKS_APART_MS = 20_000", REC),
    ("no look at the own clocks before a write", P, "    lookAtOwnClocks();\n    try {", "    try {", REC),
    ("own clocks held against the start", P, "    own = { at, apart };", "", REC),
    ("answers after Ctrl-C are not checked", P, "        checkPhoneClock(track, sample);", "        if (until === undefined) checkPhoneClock(track, sample);", REC),
    ("nothing said at the end", P, "  if (disturbed) say(`This attempt", "  if (false) say(`This attempt", REC),
    ("the log from a rounded time", P, "Math.floor(since) / 1000", "since / 1000", REC),
    ("any state is present", P, ' && res.stdout.trim() === "device"', "", REC),
    ("the row without a call is a call", P, "rows.filter((row) => row.state !== null)", "rows", REC),
    ("an ordinary JOIN: no row without a call", P, "LEFT JOIN calls", "JOIN calls", REC),
    ("the text of a rejected line is kept", R, "const key = line === null ? stamp : `${stamp} ${message}`", "const key = `${stamp} ${message}`", REC),
    ("disturbed: stamp and arrival stay", R, "...(disturbed ? {} : { stamp:", "...(false ? {} : { stamp:", REC),
    ("disturbed: lines keep a time", R, "disturbed ? lines.map(() => null) : lineSpans", "lineSpans", REC),
    ("disturbed: dumps keep a time", R, "track.dumps.map(disturbed ? timeless : span)", "track.dumps.map(span)", REC),
    ("disturbed: server changes keep a time", R, "...(disturbed ? {} : { at: span(at) })", "at: span(at)", REC),
    ("disturbed: calls keep a time", R, "...(disturbed ? {} : { createdWall", "...(false ? {} : { createdWall", REC),
    ("disturbed: last read keeps a time", R, "...(disturbed ? {} : { lastRead: span(lastRead) })", "lastRead: span(lastRead)", REC),
    ("part file: always the same name", R, "${path}.${randomUUID()}.part", "${path}.part", REC),
    ("part file: readable by all", R, "{ mode: 0o600, flag: \"wx\" }", "{ flag: \"wx\" }", REC),
    ("a replayed rejected line counts again", R, "if (track.seen.has(key)) return false;", "if (line !== null && track.seen.has(key)) return false;", REC),
    ("control of the command", C, "", "", CALL),
    ("recording without its note", C, "if (!saveNote()) {\n            delete note.recording;", "if (saveNote() && false) {\n            delete note.recording;", CALL),
    ("the note keeps `recording` after step 7", C, "          delete note.recording;\n          saveNote();", "          saveNote();", CALL),
    ("not begun, but the note object keeps `recording`", C, "            delete note.recording;\n", "", CALL),
]
for name, file, old, new, tests in MUTANTS[half::2]:
    original = (root / "scripts" / file).read_text()
    if old and original.count(old) != 1:
        print(f"{name}: the text was found {original.count(old)} times", flush=True)
        continue
    target = copy / "scripts" / file
    target.write_text(original.replace(old, new, 1) if old else original)
    res = subprocess.run(["node", "--import", "tsx", "--test", "--test-concurrency=1", *[f"scripts/{t}.test.ts" for t in tests]],
                         cwd=copy, capture_output=True, text=True, timeout=90)
    failed = [line.strip()[:90] for line in res.stdout.splitlines() if "✖" in line and "failing tests" not in line]
    print(f"{name}: {'NOT NOTICED' if res.returncode == 0 else 'noticed'} {failed[:1]}", flush=True)
    target.write_text(original)
