"""Round-2 mutation run for PR #201 (head fbc48aad) on COPIES of the app (data/pr201-r2-mut/1..3), three at a time.

Usage, from the worktree root: python3 data/pr201-opus-r2/mutate2.py
"""
import json
import subprocess
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from queue import Queue

ROOT = Path(__file__).resolve().parents[2]
TESTS = ["androidAudioBridge", "androidCapture", "nativeBridges"]
A, C, N = "androidAudioBridge.ts", "androidCapture.ts", "nativeBridges.ts"
STOP_OK = "if (!stopped.ok) return ack(false, confirmedActive);"
MUTANTS = [
    ("N01 no __DEV__ check", N, "__DEV__ === true && ", ""),
    ("N02 no environment check", N, "allowsLoopback(env.environment) && ", ""),
    ("N03 no platform check", N, ' && env.platform === "android"', ""),
    ("N04 null environment allowed", N, "env.environment !== null && allowsLoopback(env.environment)", "(env.environment === null || allowsLoopback(env.environment))"),
    ("N05 never the Android parts", N, "__DEV__ === true && ", "false && "),
    ("N06 unavailable capture in dev", N, "capture: createAndroidCapture()", "capture: unavailableCapture"),
    ("N07 unavailable sound in dev", N, "audio: getAndroidAudioQueue(), capture", "audio: createAudioQueue(unavailableAudio), capture"),
    ("N08 no gate at all", N, 'if (__DEV__ === true && env.environment !== null && allowsLoopback(env.environment) && env.platform === "android")', "if (env)"),
    ("N09 only capture leaks", N, "return createUnavailableNative(parts);", "return { ...createUnavailableNative(parts), capture: createAndroidCapture() };"),
    ("N10 only sound leaks", N, "return createUnavailableNative(parts);", "return { ...createUnavailableNative(parts), audio: getAndroidAudioQueue() };"),
    ("N11 staging allowed", N, "allowsLoopback(env.environment)", '(allowsLoopback(env.environment) || env.environment === "staging")'),
    ("N12 production allowed", N, "allowsLoopback(env.environment)", '(allowsLoopback(env.environment) || env.environment === "production")'),
    ("A02 no configure check", A, "if (!configured.ok) return ack(false, confirmedActive);", ""),
    ("A04 stop ignores hadFilled", A, "if (!hadFilled) return ack(false, confirmedActive);", ""),
    ("A05 stop ignores not emptied", A, "if (!emptied) return ack(false, confirmedActive);", ""),
    ("A06 start keeps old filled flag", A, "sawOutputsSinceStart = false;\n      const deadline", "const deadline"),
    ("A08 stop ignores a failed stop call", A, STOP_OK, ""),
    ("A09 start ignores a failed start call", A, "if (!started.ok) return ack(false, confirmedActive);", ""),
    ("A10 confirmedActive stays true", A, "confirmedActive = false;\n      startDispatched", "startDispatched"),
    ("A14 limit 20 s", A, "AUDIO_CONFIRM_TIMEOUT_MS = 2_000", "AUDIO_CONFIRM_TIMEOUT_MS = 20_000"),
    ("B01 start flag set before configure", A, "sawOutputsSinceStart = false;\n      const deadline", "sawOutputsSinceStart = false;\n      startDispatched = true;\n      const deadline"),
    ("B02 start flag never set", A, "startDispatched = true;", ""),
    ("B03 start flag not cleared by a confirmed stop", A, "confirmedActive = false;\n      startDispatched = false;", "confirmedActive = false;"),
    ("B04 start flag cleared by an unconfirmed stop", A, "if (!hadFilled) return", "startDispatched = false;\n      if (!hadFilled) return"),
    ("B05 start flag cleared by every start", A, "sawOutputsSinceStart = false;\n      const deadline", "sawOutputsSinceStart = false;\n      startDispatched = false;\n      const deadline"),
    ("B06 last read 25 s", A, "AUDIO_FINAL_READ_TIMEOUT_MS = 250", "AUDIO_FINAL_READ_TIMEOUT_MS = 25_000"),
    ("B07 no last read when time is over before a read", A, "if (remaining <= 0) return finalRead(predicate);", "if (remaining <= 0) return false;"),
    ("B08 no last read after a read", A, "if (waitLeft <= 0) return finalRead(predicate);", "if (waitLeft <= 0) return false;"),
    ("B09 no last read after a read that timed out", A, "return deadline - now() <= 0 ? finalRead(predicate) : false;", "return false;"),
    ("B10 last read ignores the answer", A, "return read.ok && predicate(read.value);", "return read.ok;"),
    ("B11 last read always confirms", A, "return read.ok && predicate(read.value);", "return true;"),
    ("C06 a stop that throws ends the loop", C, "for (const track of tracks) stopSafely(track);", "for (const track of tracks) track.stop();"),
    ("C09 no notify on stop", C, "stopNotified = true;\n          notify();", "stopNotified = true;"),
    ("C13 stop has no early return", C, 'if (raw.readyState !== "live") return;', ""),
    ("C15 told on every stop", C, "if (!stopNotified) {", "{"),
    ("C16 a stop that throws escapes", C, "stopSafely(raw);", "raw.stop();"),
]


def run(copy: Path) -> tuple[bool, list[str]]:
    done = subprocess.run(
        ["npx", "jest", "--runInBand", "--json", *(f"__tests__/{name}.test.ts" for name in TESTS)],
        cwd=copy / "apps/mobile", capture_output=True, text=True, timeout=180, check=False,
    )
    report = json.loads(done.stdout)
    red = [t["fullName"] for s in report["testResults"] for t in s["assertionResults"] if t["status"] == "failed"]
    if not red and not report["success"]:
        red = ["SUITE DID NOT RUN"]
    return report["success"], red


def main() -> None:
    copies: Queue[Path] = Queue()
    for index in (1, 2, 3):
        copies.put(ROOT / f"data/pr201-r2-mut/{index}")
    print("BASE", run(ROOT / "data/pr201-r2-mut/1"), flush=True)

    def one(mutant: tuple[str, str, str, str]) -> str:
        name, file, old, new = mutant
        copy = copies.get()
        path = copy / "apps/mobile/src/calls" / file
        source = path.read_text()
        try:
            if source.count(old) < 1 or old == new:
                return f"NOT APPLIED {name}"
            path.write_text(source.replace(old, new, 1))
            ok, red = run(copy)
        finally:
            path.write_text(source)
            copies.put(copy)
        lines = "".join(f"\n      red: {item}" for item in red[:9])
        return f"{'SURVIVED' if ok else f'killed ({len(red)})'} {name}{lines}"

    with ThreadPoolExecutor(3) as pool:
        for line in pool.map(one, MUTANTS):
            print(line, flush=True)


if __name__ == "__main__":
    main()
