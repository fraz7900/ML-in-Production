"""Round-2 reviewer mutations for F-T-015-601/602/605. Restores every file it touches."""
import subprocess
import sys
from pathlib import Path

ROOT = Path(sys.argv[1])  # projects/yaarian/apps/mobile
SCRATCH = Path(sys.argv[2])

LK = "src/calls/liveKitMedia.ts"
RT = "src/calls/refreshTriggers.ts"
APP = "src/SignedInApp.tsx"
LAYER = "src/ui/CallLayer.tsx"
IDX = "index.ts"

T601 = ["__tests__/p2-opus-repro-601.test.ts", "__tests__/liveKitMediaLate.test.ts", "__tests__/liveKitMedia.test.ts"]
T602 = ["__tests__/callRefreshWiring.test.ts", "__tests__/p2-opus-repro-602.test.ts"]

MUTATIONS = [
    ("M1 revert 601 fix (no finally)", LK,
     "    try {\n      await publication.setMuted(muted);\n    } finally {\n      if (this.released) await this.stopLate(publication); // a late (un)mute result after teardown must leave nothing running\n    }",
     "    await publication.setMuted(muted);", T601),
    ("M2 stopLate without unpublish", LK,
     "    await this.room.unpublish(publication).catch(noop);\n    this.track?.stop();\n  }\n\n  private async runCapture",
     "    this.track?.stop();\n  }\n\n  private async runCapture", T601),
    ("M3 stopLate without any track stop", LK,
     "    this.track?.stop();\n    await this.room.unpublish(publication).catch(noop);\n    this.track?.stop();",
     "    await this.room.unpublish(publication).catch(noop);", T601),
    ("M4 late cleanup only on success (catch path skipped)", LK,
     "    try {\n      await publication.setMuted(muted);\n    } finally {\n      if (this.released) await this.stopLate(publication);",
     "    {\n      await publication.setMuted(muted);\n      if (this.released) await this.stopLate(publication);", T601),
    ("M5 late cleanup also when not released", LK,
     "      if (this.released) await this.stopLate(publication);",
     "      await this.stopLate(publication);", T601),
    ("M6 refresh on connecting instead of open", RT,
     'if (status === "open")', 'if (status === "connecting")', T602),
    ("M7 SignedInApp socket handler drops the refresh", APP,
     "          refreshOnSocketStatus(runtimeRef.current, status);",
     "          void refreshOnSocketStatus;", T602),
    ("M8 CallLayer does not subscribe to foreground", LAYER,
     "  useEffect(() => (runtime === null ? undefined : watchForeground(appState, () => runtime.controller.refresh())), [runtime, appState]);",
     "  useEffect(() => undefined, [runtime, appState]); void watchForeground;", T602),
    ("M9 foreground on background state", RT,
     'if (state === "active") onForeground();', 'if (state === "background") onForeground();', T602),
    ("M10 foreground cleanup does not remove", RT,
     "  return () => subscription.remove();", "  return () => void subscription;", T602),
    ("M11 refresh ignores the runtime (no-op)", RT,
     "runtime?.controller.refresh();", "void runtime;", T602),
    ("M12 index.ts registers globals before the guard", IDX,
     "createCallNativeInit({ installGuard: installFetchGuard, registerGlobals })();",
     "registerGlobals(); createCallNativeInit({ installGuard: installFetchGuard, registerGlobals: () => undefined })();",
     ["__tests__/entryPoint.test.ts"]),
]


def run(tests):
    proc = subprocess.run(["npx", "jest", "--silent", *tests], cwd=ROOT, capture_output=True, text=True)
    tail = [line for line in proc.stderr.splitlines() if line.startswith(("Tests:", "Test Suites:"))]
    return proc.returncode, " | ".join(tail)


def main():
    results = []
    for name, rel, old, new, tests in MUTATIONS:
        path = ROOT / rel
        original = path.read_text()
        if original.count(old) != 1:
            results.append(f"{name}: SKIPPED (pattern count {original.count(old)})")
            continue
        try:
            path.write_text(original.replace(old, new))
            code, tail = run(tests)
        finally:
            path.write_text(original)
        results.append(f"{name}: {'KILLED' if code != 0 else 'SURVIVED'} ({tail})")
        print(results[-1], flush=True)
    (SCRATCH / "mutations.txt").write_text("\n".join(results) + "\n")


if __name__ == "__main__":
    main()
