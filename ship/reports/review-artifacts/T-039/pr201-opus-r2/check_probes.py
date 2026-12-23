"""Run the round-2 probes against broken, repaired and older code, on the copies. Usage: python3 data/pr201-opus-r2/check_probes.py"""
import json
import shutil
import subprocess
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
APP = ROOT / "data/pr201-r2-mut/2/apps/mobile"
SRC = "projects/yaarian/apps/mobile/"
BASE = "4e4932720e33587ce9bc2f4d6d41d8c593ee5644"
HEAD = "fbc48aadff2179d35d94c2e7c70227bdfac27c11"
A, C = "src/calls/androidAudioBridge.ts", "src/calls/androidCapture.ts"
SUITES = [f"__tests__/{n}.test.ts" for n in ("androidAudioBridge", "androidCapture", "nativeBridges")]
PROBES = ["__tests__/bridge2.probe.test.ts", "__tests__/capture2.probe.test.ts"]


def at(commit: str, path: str) -> str:
    return subprocess.run(["git", "show", f"{commit}:{SRC}{path}"], cwd=ROOT, capture_output=True, text=True, check=True).stdout


def jest(label: str, files: list[str]) -> None:
    done = subprocess.run(["npx", "jest", "--runInBand", "--json", *files], cwd=APP, capture_output=True, text=True, timeout=300, check=False)
    report = json.loads(done.stdout)
    print(f"\n== {label}: {report['numPassedTests']} passed, {report['numFailedTests']} failed", flush=True)
    for suite in report["testResults"]:
        if suite["status"] == "failed" and not suite["assertionResults"]:
            print("   DID NOT RUN", suite["name"][-40:], suite["message"][:300])
        for test in suite["assertionResults"]:
            if test["status"] == "failed":
                print("   red:", test["fullName"])


def main() -> None:
    for probe in PROBES:
        shutil.copy(HERE / Path(probe).name, APP / probe)
    bridge, capture = at(HEAD, A), at(HEAD, C)
    flag = "      startDispatched = true; // F-T-039-442: set only once configureAudio succeeded and startAudioSession is dispatched\n"
    fixed = bridge.replace(flag, "").replace(
        "bounded(() => session.startAudioSession(),",
        "bounded(() => {\n        startDispatched = true;\n        return session.startAudioSession();\n      },",
    )
    assert fixed != bridge and flag in bridge
    begin = "sawOutputsSinceStart = false;\n      const deadline"
    variants = {
        "head": bridge,
        "repaired 481": fixed,
        "B03 flag not cleared by a confirmed stop": bridge.replace("confirmedActive = false;\n      startDispatched = false;", "confirmedActive = false;"),
        "B05 flag cleared by every start": bridge.replace(begin, "sawOutputsSinceStart = false;\n      startDispatched = false;\n      const deadline"),
        "B06 last read 25 s": bridge.replace("AUDIO_FINAL_READ_TIMEOUT_MS = 250", "AUDIO_FINAL_READ_TIMEOUT_MS = 25_000"),
        "B07 no last read after the poll wait": bridge.replace("if (remaining <= 0) return finalRead(predicate);", "if (remaining <= 0) return false;"),
    }
    for name, text in variants.items():
        assert name == "head" or text != bridge, name
        (APP / A).write_text(text)
        jest(f"bridge probes on {name}", PROBES[:1])
        if name == "repaired 481":
            jest("the PR's suites on repaired 481", SUITES)
    (APP / A).write_text(bridge)
    (APP / C).write_text(at(BASE, C))
    jest("capture probes on the code before the fix", PROBES[1:])
    (APP / A).write_text(at(BASE, A).replace("export const AUDIO_POLL", "export const AUDIO_FINAL_READ_TIMEOUT_MS = 250;\nexport const AUDIO_POLL"))
    jest("the PR's new tests on the code before the fix", SUITES)
    (APP / A).write_text(bridge)
    (APP / C).write_text(capture)
    for suite in SUITES:
        (APP / suite).write_text(at(BASE, suite))
    jest("the OLD tests on the fixed code", SUITES)
    for suite in SUITES:
        (APP / suite).write_text(at(HEAD, suite))


if __name__ == "__main__":
    main()
