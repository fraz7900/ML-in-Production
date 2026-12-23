"""Mutation run for PR #201 on a COPY of the app (data/mut). Never touches the reviewed files.

Usage: python3 data/pr201-opus-r1/mutate.py   (from the worktree root)
"""
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
COPY = ROOT / "data/mut/apps/mobile"
CALLS = COPY / "src/calls"
TESTS = ["androidAudioBridge", "androidCapture", "nativeBridges"]

A, C, N = "androidAudioBridge.ts", "androidCapture.ts", "nativeBridges.ts"
MUTANTS = [
    ("A01 speaker before earpiece", A, '"earpiece", "speaker"] as const', '"speaker", "earpiece"] as const'),
    ("A02 no configure", A, "if (!configured.ok) return ack(false, confirmedActive);", ""),
    ("A03 start ignores unfilled", A, "if (!filled) return ack(false, confirmedActive);", ""),
    ("A04 stop ignores hadFilled", A, "if (!stopped.ok || !hadFilled)", "if (!stopped.ok)"),
    ("A05 stop ignores not emptied", A, "if (!emptied) return ack(false, confirmedActive);", ""),
    ("A06 start keeps old filled flag", A, "sawOutputsSinceStart = false;\n      const deadline", "const deadline"),
    ("A07 route claims applied", A, "return ack(false, confirmedActive);\n    },\n  };", "return ack(true, confirmedActive);\n    },\n  };"),
    ("A08 stop ignores failed stop call", A, "if (!stopped.ok || !hadFilled)", "if (!hadFilled)"),
    ("A09 start ignores failed start call", A, "if (!started.ok) return ack(false, confirmedActive);", ""),
    ("A10 confirmedActive stays true", A, "confirmedActive = false;\n      return ack(true, false);", "return ack(true, false);"),
    ("A11 route not bounded", A, 'await bounded(() => session.selectAudioOutput(route === "speaker" ? "speaker" : "earpiece"), timeoutMs, schedule);', 'await session.selectAudioOutput(route === "speaker" ? "speaker" : "earpiece");'),
    ("A12 filled flag kept after stop", A, "sawOutputsSinceStart = false;\n      confirmedActive = false;", "confirmedActive = false;"),
    ("A13 audioTypeOptions dropped", A, "audioTypeOptions: { ...COMMUNICATION_AUDIO_TYPE },", ""),
    ("A14 limit 20 s", A, "AUDIO_CONFIRM_TIMEOUT_MS = 2_000", "AUDIO_CONFIRM_TIMEOUT_MS = 20_000"),
    ("A15 new queue each time", A, "if (sharedAndroidAudioQueue === null) {", "{"),
    ("A16 wall clock default", A, "performance.now()", "Date.now()"),
    ("A17 timer not cancelled", A, "cancel();\n      resolve(result);", "resolve(result);"),
    ("C01 no abort check before", C, "if (signal.aborted) return null;", ""),
    ("C02 no abort check after", C, "if (signal.aborted || tracks.length", "if (tracks.length"),
    ("C03 no count check", C, "tracks.length !== 1 || ", "tracks.length === 0 || "),
    ("C04 no kind check", C, ' || tracks.some((track) => track.kind !== "audio")', ""),
    ("C05 refusal stops only first", C, "for (const track of tracks) stopSafely(track);", "if (tracks[0]) stopSafely(tracks[0]);"),
    ("C06 a stop that throws ends the loop", C, "for (const track of tracks) stopSafely(track);", "for (const track of tracks) track.stop();"),
    ("C07 any answer is granted", C, '=== "granted" ? "granted" : "denied"', '!== "denied" ? "granted" : "denied"'),
    ("C08 permission throw escapes", C, 'return "denied";\n      }', 'throw new Error("x");\n      }'),
    ("C09 no notify on stop", C, "} finally {\n        notify();\n      }", "} finally {\n      }"),
    ("C10 no notify on setEnabled", C, "raw.enabled = enabled;\n      notify();", "raw.enabled = enabled;"),
    ("C11 ended not heard", C, '["ended", "mute", "unmute"]', '["mute", "mute", "unmute"]'),
    ("C12 unmute not heard", C, '["ended", "mute", "unmute"]', '["ended", "mute", "mute"]'),
    ("C13 stop not idempotent", C, "if (stopped) return;", ""),
    ("C14 live always true", C, 'raw.readyState === "live"', "true"),
    ("N01 no __DEV__ check", N, "__DEV__ === true && ", ""),
    ("N02 no environment check", N, "allowsLoopback(env.environment) && ", ""),
    ("N03 no platform check", N, ' && env.platform === "android"', ""),
    ("N04 null environment allowed", N, "env.environment !== null && allowsLoopback(env.environment)", "(env.environment === null || allowsLoopback(env.environment))"),
    ("N05 never the Android parts", N, "__DEV__ === true && ", "false && "),
    ("N06 unavailable capture in dev", N, "capture: createAndroidCapture()", "capture: unavailableCapture"),
]


def run() -> tuple[bool, str]:
    done = subprocess.run(
        ["npx", "jest", "--runInBand", *(f"__tests__/{name}.test.ts" for name in TESTS)],
        cwd=COPY, capture_output=True, text=True, timeout=120, check=False,
    )
    text = done.stdout + done.stderr
    names = [line.strip() for line in text.splitlines() if line.strip().startswith("●")]
    return done.returncode == 0, names[0] if names else text[-200:]


def main() -> None:
    ok, detail = run()
    print("BASE", "green" if ok else f"RED {detail}", flush=True)
    if not ok:
        return
    for name, file, old, new in MUTANTS:
        path = CALLS / file
        source = path.read_text()
        if old not in source:
            print("NOT APPLIED", name, flush=True)
            continue
        path.write_text(source.replace(old, new, 1))
        try:
            ok, detail = run()
        finally:
            path.write_text(source)
        print("SURVIVED" if ok else "killed  ", name, "" if ok else f"<- {detail[:90]}", flush=True)


if __name__ == "__main__":
    main()
