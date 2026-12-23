"""My own breakages of the readers and the verdict, one at a time in a copy. One worker; a green one is printed."""
import os
import pathlib
import subprocess

ROOT = pathlib.Path("/home/fraz79/.paseo-trial/worktrees/30r7o4m6/t-041-197-review-astra")
SRC = ROOT / "projects/yaarian/scripts"
OUT = ROOT / "data/s4-4d1-opus-r2/mut"
TSX = ROOT / "projects/yaarian/node_modules/.bin/tsx"
V, C, L, D = "phone-verdict.ts", "phone-verdict-call.ts", "phone-line.ts", "phone-audio-dump.ts"
NAMES = [V, C, L, D, "phone-verdict-world.ts", "phone-reading.test.ts", "phone-verdict.test.ts", "phone-verdict-fix.test.ts"]
MUTANTS = [
    ("control", V, "", ""),
    ("hold 297 s", V, "LATE_JOIN_MS = 2_000", "LATE_JOIN_MS = 3_000"),
    ("hold 299 s", V, "LATE_JOIN_MS = 2_000", "LATE_JOIN_MS = 1_000"),
    ("end limit 5.5 s", V, "END_LIMIT_MS = 4_500", "END_LIMIT_MS = 5_500"),
    ("hole after the tap 5 s", V, "RELEASE_HOLE_MS = 2_500", "RELEASE_HOLE_MS = 5_000"),
    ("ended early 3 s", V, "ENDED_EARLY_MS = 1_000", "ENDED_EARLY_MS = 3_000"),
    ("peer factor 1.5", V, "PEER_CLEAR_FACTOR = 2", "PEER_CLEAR_FACTOR = 1.5"),
    ("lost lines 4", V, "MAX_LOST_LINES = 3", "MAX_LOST_LINES = 4"),
    ("settle 10 s", V, "SETTLE_MS = 3_000", "SETTLE_MS = 10_000"),
    ("restart ignored", V, "if (stream.restarted)", "if (false)"),
    ("again ignored", V, 'if (broken === "again") return fail("the call was connected a second time");', ""),
    ("why not looked at, rule 1", V, "if (byTap && ms >=", "if (ms >="),
    ("mic after the end counts", V, "readings.filter((r) => r.t < stop)", "readings"),
    ("energy: first reading late", V, " || known[0]!.s > 10", ""),
    ("energy: last reading early", V, " || known.at(-1)!.s < lasted - 10", ""),
    ("energy: fall", V, " || fell", ""),
    ("energy: equal is fine", V, "if (known.at(-1)!.energy === known[0]!.energy) return silence;", ""),
    ("energy: tap at nothing", V, "if (until.energy === 0) return silence;", ""),
    ("energy: tap before the first reading passes", V, 'if (!until) return unknown(\'an "I hear" tap came before the first reading\', "tap it after the first 10 seconds");', "if (!until) continue;"),
    ("hear: tap before connected", V, "t >= connected.t && t <= stop", "t <= stop"),
    ("hear: one tap for both", V, "Math.max(connected.t + 60_000, stop - 60_000)", "stop - 60_000"),
    ("rule 4: recording no", V, 'audio.recording === "no" || audio.speakerOff', "audio.speakerOff"),
    ("rule 4: mode normal", V, ' || audio.mode === "normal" || audio.mode === "other"', ' || audio.mode === "other"'),
    ("rule 5: over before the tap", V, "if (ended && ended.t + delay < tapped - ENDED_EARLY_MS)", "if (false)"),
    ("rule 5: microphone never seen on", V, 'if (!before.some((d) => d.audio.recording === "yes"))', "if (false)"),
    ("rule 5: seen on before the call counts", V, "d.start >= connected.t + delay && d.end <= tapped", "d.end <= tapped"),
    ("rule 5: off by its start", V, "off(d.audio) && d.end <= limit", "off(d.audio) && d.start <= limit"),
    ("rule 5: on by its end", V, "(d.start >= limit ||", "(d.end >= limit ||"),
    ("rule 5: why", V, "if (!BY_TAP.includes(ended.why!)) return", "if (false) return"),
    ("rule 5: unread after release", V, "if (unread) return", "if (false) return"),
    ("rule 5: broken call", V, "if (broken) return unknown(`the lines of call", "if (false) return unknown(`the lines of call"),
    ("rule 7: yes", V, 'if (late.some((d) => d.audio.recording === "yes"))', "if (false)"),
    ("rule 7: next call", V, "Math.min(next, after + MAX_DUMP_GAP_MS)", "after + MAX_DUMP_GAP_MS"),
    ("rule 7: call 2 not asked", V, ", ...each((p) => micStaysOff(p, calls.block, block))", ""),
    ("server blockEnded not asked", V, 'server(said.blockEnded, "the server ended the blocked call", "the server still had the call after Block"),', ""),
    ("phone count", V, "if (count === need)", "if (true)"),
    ("peer not asked", V, '(proof === "tone-peer" ? [peerHeard(peer)] : [])', "[]"),
    ("latest tap", V, "Math.min(...times)", "Math.max(...times)"),
    ("delay largest", C, "Math.min(...lines.map", "Math.max(...lines.map"),
    ("live tap: before connected", C, "tap.t >= connected.t && ", ""),
    ("live tap: after ended", C, " && (!ended || tap.t <= ended.t)", ""),
    ("connecting again", C, ' || line.p === "connecting")', ")"),
    ("lost", C, 'if (phases.some((line) => line.why === "lost")) return "lost";', ""),
    ("disorder", C, 'return disorder ? "order" : null;', "return null;"),
    ("time goes back", L, " || line.t < stream.lines.at(-1)!.line.t", ""),
    ("doubles are a restart", L, "if (stream.lines.some((kept) => kept.line.n === line.n && JSON.stringify(kept.line) === same)) continue;", ""),
    ("prefix anywhere", L, "if (!raw.startsWith(PREFIX)) return undefined;", "if (!raw.includes(PREFIX)) return undefined; raw = raw.slice(raw.indexOf(PREFIX));"),
    ("active no config is read", D, 'if (active === "true") unread = true;', ""),
    ("cut list", D, "unread || at >= lines.length", "unread"),
    ("safe speaker", D, ' || found === "speaker_safe"', ""),
]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    link = OUT / "node_modules"
    if not link.exists():
        os.symlink(ROOT / "projects/yaarian/node_modules", link)
    (OUT / "package.json").write_text('{"type":"module"}')
    source = {name: (SRC / name).read_text() for name in NAMES}
    tests = [str(OUT / n) for n in NAMES if n.endswith(".test.ts")]
    green = red = 0
    for name, file, old, new in MUTANTS:
        text = source[file]
        if old and text.count(old) < 1:
            print("NOT APPLIED", name)
            continue
        for n in NAMES:
            (OUT / n).write_text(source[n])
        (OUT / file).write_text(text.replace(old, new, 1) if old else text)
        code = subprocess.run([str(TSX), "--test", *tests], capture_output=True, timeout=60).returncode
        if code == 0:
            green += 1
            print("GREEN", name, flush=True)
        else:
            red += 1
            if name == "control":
                print("CONTROL IS RED")
    print(f"{red} red, {green} green (the control is one of the green)")


main()
