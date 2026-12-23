import concurrent.futures as cf
import os
import pathlib
import shutil
import subprocess

ROOT = pathlib.Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra")
SRC = ROOT / "projects/yaarian/scripts"
OUT = ROOT / "data/s4-4d1-opus-r1/mut"
TSX = ROOT / "projects/yaarian/node_modules/.bin/tsx"
NAMES = ["phone-line.ts", "phone-audio-dump.ts", "phone-verdict.ts", "phone-reading.test.ts", "phone-verdict.test.ts"]
V, L, D = "phone-verdict.ts", "phone-line.ts", "phone-audio-dump.ts"
MUTANTS = [
    ("control", V, "", ""),
    ("rule1 why lost ignored", V, ' && ended.why !== "lost"', ""),
    ("rule1 299 s enough", V, "CALL_MS = 300_000", "CALL_MS = 299_000"),
    ("rule1 200 s enough", V, "seconds * 1000 >= CALL_MS", "seconds >= 200"),
    ("rule2 port ignored", V, ' || r[way]!.port !== 17_881', ""),
    ("rule2 47 enough", V, "KNOWN_NEEDED = 48", "KNOWN_NEEDED = 47"),
    ("rule2 doubled readings count", V, "new Set(known.map((r) => Math.round(r.s / 5)).filter((k) => k >= 1 && k <= 60)).size", "known.length"),
    ("rule2 up not looked at", V, '(["up", "down"] as const).map', '(["down"] as const).map'),
    ("rule3 bytesUp not looked at", V, 'growth(readings, "bytesUp"), ', ""),
    ("rule3 bytesDown not looked at", V, 'growth(readings, "bytesDown"), ', ""),
    ("rule3 fall not looked at", V, "(k === 0 || v >= (values[k - 1] ?? 0))", "true"),
    ("rule3 hole of readings allowed", V, "readings[j]!.s <= from.s + 22 && ", ""),
    ("rule3 coverage not asked", V, " || readings[0]!.s > 10 || readings.at(-1)!.s < 295", ""),
    ("rule3 first tap any time", V, "ms >= 0 && ms <= 60_000", "true"),
    ("rule3 last tap any time", V, "ms >= CALL_MS - 60_000", "true"),
    ("rule4 mode normal allowed", V, ' || audio.mode === "normal" || audio.mode === "other"', ""),
    ("rule4 mode other allowed", V, ' || audio.mode === "other")', ")"),
    ("rule4 no recording allowed", V, 'audio.recording === "no" || audio.speakerOff', 'audio.speakerOff'),
    ("rule4 hole allowed", V, "if (hole > MAX_DUMP_GAP_MS)", "if (false)"),
    ("rule4 settle 30 s", V, "SETTLE_MS = 3_000", "SETTLE_MS = 30_000"),
    ("rule5 limit 5.5", V, "END_LIMIT_MS = 4_500", "END_LIMIT_MS = 5_500"),
    ("rule5 limit 9.9", V, "END_LIMIT_MS = 4_500", "END_LIMIT_MS = 9_900"),
    ("rule5 mode not needed", V, 'audio.recording === "no" && audio.mode === "normal"', 'audio.recording === "no"'),
    ("rule5 stillOn mode ignored", V, 'audio.recording === "yes" || audio.mode === "communication"', 'audio.recording === "yes"'),
    ("rule5 ended line not needed", V, "if (!good || !ended)", "if (!good)"),
    ("rule5 off dump not needed", V, "if (!good || !ended)", "if (!ended)"),
    ("rule5 late end allowed", V, "if (ended && ended.t + delay > limit)", "if (false)"),
    ("rule5 used not asked", V, "if (!used)", "if (false)"),
    ("rule7 5 s", V, "MIC_WAIT_MS = 10_000", "MIC_WAIT_MS = 5_000"),
    ("rule7 unknown allowed", V, ' || late.some((d) => d.audio.recording !== "no")', ""),
    ("rule7 only call 2", V, "...each((p) => micStaysOff(p, calls.main, end)), ", ""),
    ("rule7 next call not looked at", V, "Math.min(next, after + MAX_DUMP_GAP_MS)", "after + MAX_DUMP_GAP_MS"),
    ("server blockEnded not asked", V, 'server(said.blockEnded, "ended the blocked call"),', ""),
    ("lost lines allowed", V, "if (lost > MAX_LOST_LINES)", "if (false)"),
    ("lost lines in call 2 allowed", V, "wholeRecord(p, [calls.main, calls.block])", "wholeRecord(p, [calls.main])"),
    ("delay max", V, "const delay = Math.min(", "const delay = Math.max("),
    ("tap last instead of first", V, "? Math.min(...times)", "? Math.max(...times)"),
    ("empty is PASS", V, 'verdicts.length === 0 || ', ""),
    ("line: long allowed", L, "text.length > MAX_LINE", "false"),
    ("line: restart unseen", L, "line.n <= last", "false"),
    ("line: gap unseen", L, "line.n > last + 1", "false"),
    ("line: transport not strict", L, "const transport = z.strictObject", "const transport = z.object"),
    ("line: reading not strict", L, "const reading = z.strictObject", "const reading = z.object"),
    ("line: tap not strict", L, "const tap = z.strictObject", "const tap = z.object"),
    ("line: energy below 0", L, "energy: z.number().min(0)", "energy: z.number()"),
    ("line: ended refused as stopped", L, 'if (line.p === "stopped") return line.why !== null && stopped.includes(line.why);', 'if (line.p === "stopped") return true;'),
    ("dump: silenced ignored", D, ' && config[2] === "false"', ""),
    ("dump: active ignored", D, ' && active === "true"', ""),
    ("dump: cut is no", D, "unread || at >= lines.length", "unread"),
    ("dump: no head is no", D, 'if (at < 0) return "unknown";', 'if (at < 0) return "no";'),
    ("dump: speaker_safe", D, ' || found === "speaker_safe"', ""),
    ("dump: other device is off", D, '.includes(found) ? "yes" : "unknown"', '.includes(found) ? "yes" : "yes"'),
    ("dump: in call is unknown", D, 'found === "MODE_IN_CALL" || ', ""),
]


def run(job):
    index, (name, file, old, new) = job
    folder = OUT / f"m{index}"
    folder.mkdir(parents=True, exist_ok=True)
    for source in NAMES:
        shutil.copyfile(SRC / source, folder / source)
    if old:
        text = (folder / file).read_text()
        if text.count(old) != 1:
            return f"{name}: PATTERN {text.count(old)}"
        (folder / file).write_text(text.replace(old, new))
    env = {**os.environ, "TSX_DISABLE_CACHE": "1"}
    tests = [str(folder / n) for n in NAMES if n.endswith(".test.ts")]
    done = subprocess.run([str(TSX), "--test", "--test-concurrency=1", *tests], capture_output=True, text=True, env=env, timeout=50)
    failed = [line for line in done.stdout.splitlines() if line.startswith(("ℹ fail", "# fail"))]
    return f"{'red  ' if done.returncode else 'GREEN'} {name} {failed}"


(OUT).mkdir(parents=True, exist_ok=True)
(OUT / "package.json").write_text('{"type":"module"}')
link = OUT / "node_modules"
if not link.is_symlink():
    link.symlink_to(ROOT / "projects/yaarian/node_modules")
with cf.ThreadPoolExecutor(2) as pool:
    for line in pool.map(run, enumerate(MUTANTS)):
        print(line, flush=True)
