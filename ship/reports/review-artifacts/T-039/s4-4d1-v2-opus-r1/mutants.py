"""Deliberate faults, each in its own copy, against the author's two test files. Run from the root of the folder."""
import pathlib
import subprocess

ROOT = pathlib.Path(__file__).resolve().parents[2]
SRC = ROOT / "projects/yaarian/scripts"
OUT = pathlib.Path(__file__).resolve().parent / "mut"
FILES = ["phone-fact.ts", "phone-rules-call.ts", "phone-verdict.ts", "phone-line.ts", "phone-audio-dump.ts", "phone-world.ts", "phone-rows.test.ts", "phone-reading.test.ts"]
F, R, V, L, A = FILES[:5]
MUTANTS = [
    (R, "const PHONE_MS = 298_000", "const PHONE_MS = 297_000", "297 s is enough"),
    (R, "const LONGEST_MS = 300_000", "const LONGEST_MS = 299_500", "longest 299.5 s"),
    (R, "const SLACK_MS = 500", "const SLACK_MS = 2_500", "2.5 s of slack"),
    (R, "const APART_MS = 1_000", "const APART_MS = 0", "readings may be together"),
    (R, "r.t <= end.from && r[field] !== null", "r.t <= end.to && r[field] !== null", "bytes: end.to for end.from"),
    (R, "within(end.to - rises", "within(end.from - rises", "last window ends at end.from"),
    (R, "b.t - same!.t >= WINDOW_MS", "b.t - same!.t >= WINDOW_MS - 900", "stall from 14.1 s"),
    (R, "if (t < start || t > end.to) return false;", "if (t > end.to) return false;", "hear tap before connected counts"),
    (R, "t >= end.to - MINUTE_MS && t > start + MINUTE_MS", "t >= end.to - MINUTE_MS", "one tap for both minutes"),
    (R, "last.t >= end.to - 10_000", "last.t >= 0", "silence without a late reading"),
    (R, "(down.at(-1)?.bytesDown ?? 0) > (down[0]?.bytesDown ?? 0)", "true", "silence although no bytes came"),
    (R, "return (before(t)?.energy ?? 0) > (before(t - MINUTE_MS)?.energy ?? 0);", "return true;", "last tap without a later reading is good"),
    (R, "r.t <= to.from) : [])", "r.t <= to.to) : [])", "microphone up to end.to"),
    (R, "...talking(second, stop)", "", "microphone of call 2 not used"),
    (R, "end?.to ?? Infinity", "Infinity", "transport counts after the end"),
    (R, "g.before <= last + 1", "g.before <= last", "gap after the last line"),
    (R, 'line.p === "connected" || line.p === "connecting"', 'line.p === "connected"', "connecting again is fine"),
    (F, "ms ? \"PASS\" : span.to < ms", "ms ? \"PASS\" : span.from < ms", "atLeast FAIL by from"),
    (F, "ms ? \"PASS\" : span.from > ms", "ms ? \"PASS\" : span.to > ms", "atMost FAIL by to"),
    (F, "from: b.from - a.to, to: b.to - a.from", "from: b.from - a.from, to: b.to - a.to", "difference of spans without its width"),
    (F, "(!ended || place < ended.place)", "true", "tap after ended counts"),
    (V, "const SETTLE_MS = 3_000", "const SETTLE_MS = 30_000", "30 s of settling not looked at"),
    (V, "const MAX_DUMP_GAP_MS = 5_000", "const MAX_DUMP_GAP_MS = 5_900", "hole 5.9 s"),
    (V, "const RELEASE_HOLE_MS = 2_500", "const RELEASE_HOLE_MS = 3_300", "release hole 3.3 s"),
    (V, "const BEFORE_TAP_MS = 5_000", "const BEFORE_TAP_MS = 9_000", "seen on 9 s before the tap"),
    (V, "d.from >= tap.to && d.from < horizon", "d.from >= tap.from && d.from < horizon", "dumps from tap.from"),
    (V, "first.to <= tap.from + RELEASE_MS", "first.from <= tap.to + RELEASE_MS", "off by its start"),
    (V, "d.from >= tap.to + RELEASE_MS ||", "d.to >= tap.from + RELEASE_MS ||", "late by the end of a dump"),
    (V, "const last = seen.filter((d) => d.to <= tap.from)", "const last = seen.filter((d) => d.from <= tap.to)", "dump before the tap not certain"),
    (V, "&& last.audio.recording === \"yes\"", "&& last.audio.recording !== \"no\"", "unread before the tap is on"),
    (V, "d.from >= ended.at.to + MIC_WAIT_MS", "d.to >= ended.at.from + MIC_WAIT_MS", "10 s not certain"),
    (V, "possibly.some((d) => d.audio.recording !== \"no\")", "false", "unread at 10 s is off"),
    (V, "rank > ranks[i - 1]!", "rank >= ranks[i - 1]!", "a phase twice is unbroken"),
    (V, 'audio.mode === "normal" || audio.mode === "other");\n  if (bad', 'audio.mode === "other");\n  if (bad', "mode normal in the call"),
    (L, "line.t < stream.lines.at(-1)!.line.t", "false", "time may go back"),
    (A, 'if (records && config[1] === "") unread = true;', "", "unnamed recorder is another"),
]


def main() -> None:
    OUT.mkdir(exist_ok=True)
    (OUT / "package.json").write_text('{"type":"module"}\n')
    link = OUT / "node_modules"
    if not link.exists():
        link.symlink_to(ROOT / "projects/yaarian/node_modules")
    for k, (name, old, new, what) in enumerate([(F, "", "", "no fault"), *MUTANTS]):
        folder = OUT / f"m{k:02d}"
        folder.mkdir(exist_ok=True)
        for file in FILES:
            text = (SRC / file).read_text()
            if file == name and old:
                if text.count(old) != 1:
                    print(f"m{k:02d} NOT APPLIED ({text.count(old)} places): {what}", flush=True)
                text = text.replace(old, new)
            (folder / file).write_text(text)
        done = subprocess.run(["node", "--import", "tsx", "--test", str(folder / "phone-rows.test.ts"), str(folder / "phone-reading.test.ts")], cwd=ROOT / "projects/yaarian", capture_output=True, text=True, timeout=60, check=False)
        fails = [line.split(" ")[1] for line in done.stdout.splitlines() if line.startswith("ℹ fail")]
        print(f"m{k:02d} {'green' if done.returncode == 0 else 'red'} fail={fails} {what}", flush=True)


main()
