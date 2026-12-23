"""Copies of the app at HEAD, each with one rule taken out. "PR-red" counts the PR's own tests, "probe-red" mine.

Usage: python3 -I mutate3.py WORKTREE OUT_DIR [ID...]   At most 3 copies run at once, each with one in-band Jest.
"""
import json
import shutil
import subprocess
import sys
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

W, OUT = Path(sys.argv[1]), Path(sys.argv[2])
APP = W / "projects/yaarian/apps/mobile"
NM = W / "projects/yaarian/node_modules"
B, C = "src/calls/androidAudioBridge.ts", "src/calls/androidCapture.ts"
MARK = "          startDispatched = true; // F-T-039-481: set only when startAudioSession is actually called\n"
NOTE = 'if (raw.readyState !== "live" && !stopNotified) {'
STARTED = "      if (!started.ok) return ack(false, confirmedActive);\n"
M = {
    "HEAD": [],
    "HEAD_src_old_tests": [],
    "HEAD_with_501_fix": [
        (C, "    for (const listener of listeners) listener();", "    if (raw.readyState !== \"live\") stopNotified = true;\n    for (const listener of listeners) listener();"),
    ],
    "OLD_src_new_tests": "old",
    "M1_mark_before_bounded": [
        (B, MARK, ""),
        (B, "      const started = await bounded(\n", "      startDispatched = true;\n      const started = await bounded(\n"),
    ],
    "M2_mark_never_set": [(B, MARK, "")],
    "M3_mark_after_start_answers": [(B, MARK, ""), (B, STARTED, STARTED + "      startDispatched = true;\n")],
    "M4_mark_cleared_at_start": [(B, "    start: async () => {\n", "    start: async () => {\n      startDispatched = false;\n")],
    "M5_mark_kept_after_stop": [(B, "      startDispatched = false;\n      return ack(true, false);", "      return ack(true, false);")],
    "M6_final_read_25s": [(B, "AUDIO_FINAL_READ_TIMEOUT_MS = 250;", "AUDIO_FINAL_READ_TIMEOUT_MS = 25_000;")],
    "M7_no_final_read_after_wait": [(B, "if (remaining <= 0) return finalRead(predicate);", "if (remaining <= 0) return false;")],
    "M8_failed_stop_ignored": [(B, "      if (!stopped.ok) return ack(false, confirmedActive);\n", "")],
    "M9_mark_after_call_in_work": [
        (
            B,
            MARK + "          return session.startAudioSession();",
            "          const pending = session.startAudioSession();\n          startDispatched = true;\n          return pending;",
        )
    ],
    "C1_notify_while_live": [(C, NOTE, "if (!stopNotified) {")],
    "C2_notify_every_stop": [(C, NOTE, 'if (raw.readyState !== "live") {')],
    "C3_silent_if_ended_elsewhere": [
        (C, '      if (raw.readyState === "live") stopSafely(raw);', '      if (raw.readyState !== "live") return;\n      stopSafely(raw);')
    ],
    "C4_never_notify": [(C, NOTE, "if (false) {")],
    "C5_stop_not_guarded_by_live": [(C, 'if (raw.readyState === "live") stopSafely(raw);', "stopSafely(raw);")],
}


def build(name, edits):
    root = OUT / name
    app = root / "apps/mobile"
    app.mkdir(parents=True)
    for d in ("src", "__tests__", "test-support"):
        shutil.copytree(APP / d, app / d)
    for f in ("package.json", "tsconfig.json", "app.json"):
        shutil.copy(APP / f, app / f)
    (app / "node_modules").symlink_to(APP / "node_modules")
    (root / "node_modules").symlink_to(NM)
    for p in Path(__file__).parent.glob("*.probe.test.ts"):
        shutil.copy(p, app / "__tests__" / p.name)
    if name == "HEAD_src_old_tests":
        for f in ("androidAudioBridge", "androidCapture"):
            spec = f"fbc48aad:projects/yaarian/apps/mobile/__tests__/{f}.test.ts"
            (app / f"__tests__/{f}.test.ts").write_bytes(subprocess.check_output(["git", "-C", str(W), "show", spec]))
    if edits == "old":
        for f in (B, C):
            spec = f"fbc48aad:projects/yaarian/apps/mobile/{f}"
            (app / f).write_bytes(subprocess.check_output(["git", "-C", str(W), "show", spec]))
        return app
    for f, a, b in edits:
        text = (app / f).read_text()
        assert text.count(a) == 1, (name, text.count(a), a)
        (app / f).write_text(text.replace(a, b))
    return app


def run(name):
    app = build(name, M[name])
    out = app / "out.json"
    cmd = [str(NM / ".bin/jest"), "--runInBand", "--json", f"--outputFile={out}"]
    cmd += ["androidAudioBridge", "androidCapture", "nativeBridges", "[.]probe[.]"]
    p = subprocess.run(cmd, cwd=app, capture_output=True, text=True, timeout=300)
    if not out.exists():
        return name, "NO RESULT", [(p.stderr or p.stdout)[-1500:]], [], []
    r = json.loads(out.read_text())
    red = {"pr": [], "probe": []}
    for s in r["testResults"]:
        kind = "probe" if ".probe." in s["name"] else "pr"
        if s["status"] == "failed" and not s["assertionResults"]:
            red[kind].append("SUITE " + s["message"][:600])
        for a in s["assertionResults"]:
            if a["status"] == "failed":
                first = (a.get("failureMessages") or [""])[0].splitlines()[:1]
                red[kind].append(a["title"] + (f"  <{first[0][:90]}>" if kind == "probe" and first else ""))
    info = [line for line in (p.stdout + p.stderr).splitlines() if line.startswith(("RANDOM", "INFO"))]
    return name, f"passed={r['numPassedTests']} total={r['numTotalTests']}", info, red["pr"], red["probe"]


names = sys.argv[3:] or list(M)
with ThreadPoolExecutor(3) as ex:
    for name, head, info, pr, probe in ex.map(run, names):
        print(f"== {name}: {head} PR-red={len(pr)} probe-red={len(probe)}")
        for line in info:
            print("  ", line)
        for t in pr[:6]:
            print("   PR   ", t[:230])
        for t in probe[:4]:
            print("   probe", t[:260])
