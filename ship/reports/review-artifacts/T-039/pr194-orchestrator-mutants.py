"""Orchestrator's own mutation check of #194 at 8cbaaebc (the Opus r4 reviewer could not run one).

Usage: python3 pr194-orchestrator-mutants.py APP_DIR SCRATCH_DIR
APP_DIR is projects/yaarian/apps/mobile of a clean worktree; SCRATCH_DIR is a new folder under that worktree's data/.
"""
import json
import pathlib
import shutil
import subprocess
import sys

TESTS = ["pr194AstraR2", "pr194OpusR3Break", "pr194OpusR3Timing", "sdkMediaRoomPublish"]
ROOM = "src/calls/sdkMediaRoom.ts"
PUB = "src/calls/sdkPublication.ts"
MUTANTS = [
    ("control", ROOM, "", ""),
    ("gate ignores the user's mute", ROOM, "() => !muteIntent.wantMuted && !closed", "() => !closed"),
    ("gate ignores a closed room", ROOM, "() => !muteIntent.wantMuted && !closed", "() => !muteIntent.wantMuted"),
    ("gate never installed", ROOM, "      defineEnabledGate(raw,", "      if (raw === null) defineEnabledGate(raw,"),
    ("revoked forgotten on rejection", ROOM, 'throw new Error(revoked ? "publish_revoked" : "publish_failed");', 'throw new Error("publish_failed");'),
    ("revoke after the timer counts", ROOM, "if (!timerFired) revoked = true;", "revoked = true;"),
    ("engine revoke does not stop at once", ROOM, "if (!timerFired) revoked = true;\n      safeStop(track);\n      abandon();", "if (!timerFired) revoked = true;"),
    ("timer not cancelled", ROOM, "      settled = true;\n      cancelTimer();", "      settled = true;"),
    ("timer not cancelled and no settled check", ROOM, "      settled = true;\n      cancelTimer();", ""),
    ("late answer not cleaned up", ROOM, "        if (!timerFired) return;\n", "        return;\n"),
    ("duplicate stops the owner", ROOM, "    if (claimedTracks.has(raw)) {\n", "    if (claimedTracks.has(raw)) {\n      safeStop(track);\n"),
    ("mute does not switch off at once", PUB, "        track.setEnabled(false);\n        await local.mute();", "        await local.mute();"),
    ("unmute gate removed", PUB, "if (muteIntent.wantMuted || isClosed()) return local;", ""),
    ("stats: current-track check removed", ROOM, "if (closed || current !== local || !isLocalTrackPublished", "if (closed || !isLocalTrackPublished"),
    ("stats: publication check removed", ROOM, "|| !isLocalTrackPublished(room, local)) return null;", ") return null;"),
]


def main() -> int:
    app, scratch = pathlib.Path(sys.argv[1]).resolve(), pathlib.Path(sys.argv[2]).resolve()
    scratch.mkdir(parents=True, exist_ok=False)
    for name in ("src", "__tests__", "test-support"):
        shutil.copytree(app / name, scratch / name)
    for name in ("package.json", "tsconfig.json", "app.json"):
        shutil.copyfile(app / name, scratch / name)
    (scratch / "node_modules").symlink_to(app.parent.parent / "node_modules", target_is_directory=True)
    originals = {name: (app / name).read_text() for name in (ROOM, PUB)}
    for label, target, old, new in MUTANTS:
        if old and originals[target].count(old) != 1:
            print(f"NOT APPLIED  {label}: {originals[target].count(old)} matches", flush=True)
            continue
        for name, text in originals.items():
            (scratch / name).write_text(text.replace(old, new) if old and name == target else text)
        run = subprocess.run(
            [str(scratch / "node_modules/.bin/jest"), "--runInBand", "--json", "--silent", *TESTS],
            cwd=scratch, capture_output=True, text=True, timeout=240, check=False,
        )
        result = json.loads(run.stdout[run.stdout.index("{"):])
        failed = [t["title"] for s in result["testResults"] for t in s["assertionResults"] if t["status"] == "failed"]
        broken = [s["name"].split("/")[-1] for s in result["testResults"] if s["status"] == "failed" and not s["assertionResults"]]
        print(f"{'ok      ' if run.returncode == 0 else 'CAUGHT  '} {label}: {result['numPassedTests']} passed, "
              f"{len(failed)} failed {broken or ''} {failed[:2]}", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
