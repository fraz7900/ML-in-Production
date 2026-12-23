"""A trial repair in a private copy (fix/), to see whether healthy runs stay PASS. Not a proposal for the exact code."""
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
ROOT = HERE.parents[1]
SRC = ROOT / "projects/yaarian/scripts"
OUT = HERE / "fix/projects/yaarian/scripts"
FILES = ["phone-fact.ts", "phone-rules-call.ts", "phone-verdict.ts", "phone-line.ts", "phone-audio-dump.ts", "phone-world.ts", "phone-rows.test.ts", "phone-reading.test.ts"]
SCRATCH = ["model.ts", "sim.ts", "ops.ts", "fuzz.ts", "meta.ts", "width.ts", "repro.test.ts"]
EDITS = {
    "phone-rules-call.ts": [
        # 1401: nobody tapped is known only from two whole records
        ("  const times: Span[] = [];\n", "  const times: Span[] = [];\n  const whole = evidence.phones.length === 2 && evidence.phones.every((p) => { const c = callOf(p.stream, p.calls.main); const [a, b] = [c.all[0]?.place ?? 0, c.all.at(-1)?.place ?? 0]; return c.ended && !p.stream.gaps.some((g) => g.before > a && g.before <= b); });\n"),
        ("    if (tap) return [unknown(", "    if (tap || !whole) return [unknown("),
        # 1402: only what is certainly inside the talking proves
        ("transport(readings, end?.to ?? Infinity, way)", "transport(readings, end?.from ?? Infinity, way)"),
        ("const mic = microphone([...talking(call, end), ...talking(second, stop)]);", "const edge = [[call, end], [second, stop]] as const;\n    const unsure = edge.some(([of, to]) => to && of.readings.some(({ line }) => line.t > to.from && line.t <= to.to && line.mic === false));\n    const sure = microphone([...talking(call, end), ...talking(second, stop)]);\n    const mic = sure.verdict === \"PASS\" && unsure ? unknown(\"the microphone was off near the end of a call\", AGAIN) : sure;"),
        ("const heard = known.filter((r) => r.t <= end.from);", "const heard = known.filter((r) => r.t <= end.to);"),
        # 1403: energy near the tap only
        ("const next = known.find((r) => r.t >= t);\n    if (next)", "const next = known.find((r) => r.t >= t && r.t <= t + 11_000);\n    if (next)"),
        ("const grew = late !== undefined && judged(late)!.energy! > (before(late - MINUTE_MS) ?? known[0]!).energy!;", "const around = known.filter((r) => late !== undefined && r.t >= late - MINUTE_MS && r.t <= late + 11_000);\n  const grew = around.length > 1 && around.at(-1)!.energy! > around[0]!.energy!;"),
        ("  const judged = (t: number) => known.find((r) => r.t >= t) ?? before(t);\n", ""),
    ],
    "phone-verdict.ts": [
        ("  const unclear = during", "  const begin = connected.at.from + SETTLE_MS;\n  const end = Math.min(tap?.to ?? Infinity, ended.at.to);\n  const edge = phone.dumps.filter((d) => d.to >= begin && d.from <= end && !during.includes(d));\n  // Off at the very end is how a call ends; the speaker, another mode, or off and then on again is not.\n  const odd = edge.some((d) => unread(d) || d.audio.speakerOff === \"no\" || d.audio.mode === \"other\" || (off(d) && phone.dumps.some((x) => x.from >= d.to && x.to <= to && on(x))));\n  if (odd) return unknown(\"a dump at the edge of the call shows something else\", CABLE);\n  const unclear = during"),
        ("const apart = hole(during, from, to);", "const apart = hole([...during, ...edge].sort((a, b) => a.to - b.to), begin, end);"),
        ("const rest = first ? after.filter((d) => d.from >= first.from) : [];", "const full = tap.to + MIC_WAIT_MS;\n  const rest = first ? seen.filter((d) => d.from >= first.from && d.from < full) : [];"),
        ("d.from < horizon && !unread(d));", "d.from < full && !unread(d));"),
        ("hole(clear, tap.to, horizon)", "hole(clear, tap.to, full)"),
        (": next < horizon ?", ": next < full ?"),
    ],
}


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    (HERE / "fix/package.json").write_text('{"type":"module"}\n')
    link = HERE / "fix/node_modules"
    if not link.exists():
        link.symlink_to(ROOT / "projects/yaarian/node_modules")
    for file in FILES:
        text = (SRC / file).read_text()
        for old, new in EDITS.get(file, []):
            if text.count(old) != 1:
                print(f"NOT APPLIED in {file}: {old[:60]}")
            text = text.replace(old, new)
        (OUT / file).write_text(text)
    folder = HERE / "fix/data/t"
    folder.mkdir(parents=True, exist_ok=True)
    for file in SCRATCH:
        (folder / file).write_text((HERE / file).read_text())


main()
