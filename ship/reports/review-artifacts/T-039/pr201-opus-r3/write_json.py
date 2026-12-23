"""Builds pr201-opus-r3.json from the round-2 file. Usage: python3 -I write_json.py R2_JSON OUT_JSON"""
import json
import sys
from pathlib import Path

r2 = {f["id"]: f for f in json.loads(Path(sys.argv[1]).read_text())["findings"]}
APP = "projects/yaarian/apps/mobile/"
BRIDGE, CAPTURE = APP + "src/calls/androidAudioBridge.ts", APP + "src/calls/androidCapture.ts"
ART = "data/pr201-opus-r3/"

carried = {
    "F-T-039-445": "[ordinary mistake] Round 3: carried, nativeBridges.ts and its tests are not in the delta; the suite is green.",
    "F-T-039-441": "[missing context] Round 3: carried; the last read is unchanged, and its missing case now has a test (copy M7 is red).",
    "F-T-039-442": "[ordinary mistake] Round 3: carried; the narrow case left over is closed by F-T-039-481.",
    "F-T-039-443": "[missing context] Round 3: unchanged and still open, deferred to S5 as agreed (comment at setRoute).",
    "F-T-039-444": "[missing context] Round 3: a stop that throws is still tried again, with the library's real track class.",
    "F-T-039-446": "[ordinary mistake] Round 3: carried; the tests are still there and green.",
    "F-T-039-447": "[missing context] Round 3: carried; not in the delta.",
    "F-T-039-448": "[missing context] Round 3: carried; the header note is still there after the rewrite.",
    "F-T-039-449": "[missing context] Round 3: carried; the comment is still there.",
}
closed = {
    "F-T-039-481": (BRIDGE, 162, "[ordinary mistake] Round 3: fixed. The mark is set inside the work given to bounded(), as the statement before the call, and bounded() does not run that work when no time is left. All 36 pairs of configure and start outcomes (ok, reject, throw, hang, freeze, late): the mark is there exactly when startAudioSession was entered; edge at 1,999 and 2,000 ms right. 3,000 random runs of 4 calls: 13,063 stops, all judged, no 'stopped' outside the two cases of D-307 and none with a session running in the model. The PR test is red on the old source and with the mark moved back.", ART + "bridge3.probe.test.ts"),
    "F-T-039-482": (CAPTURE, 71, "[missing context] Round 3: both orders fixed, shown with the library's real track class. A stop that throws while the track is live says nothing, the retry tells once; a track ended silently by someone else is told once. The call session loses nothing: fail and onRoomDisconnected tell their listeners themselves, and state() reads the track freshly. Left over: F-T-039-501.", ART + "capture3.probe.test.ts"),
    "F-T-039-483": (APP + "__tests__/androidAudioBridge.test.ts", 586, "[ordinary mistake] Round 3: fixed. B05, B03, B06, B07 and A08, redone as copies M4 to M8, each turn exactly one new test red. The PR text now says that A08 was not harmless.", ART + "mutate3.py"),
    "F-T-039-484": (BRIDGE, 99, "[missing context] Round 3: fixed. The header names both cases and the 250 ms read and cites D-307; the PR text does too. Both match the wording of D-307.", None),
}
new = [
    {
        "id": "F-T-039-501", "severity": "MINOR", "class": "new", "status": "open", "file": CAPTURE, "line": 71,
        "title": "After a native 'ended' event, stop tells the listener a second time",
        "evidence": "[missing context] The 'ended' event tells the listener, but does not set stopNotified, so the next stop tells it again (heard twice, both times with live false; fbc48aad told once). The comment and the PR text say 'once'. No harm: on Android the event never comes for the microphone (F-T-039-449), and the session only reads its state again. Fix, tried on a copy (all PR tests and probes green): in notify(), set stopNotified when raw.readyState is not 'live'.",
        "test": ART + "findings3.probe.test.ts (F-T-039-501, red on this head)", "decision": None,
    },
    {
        "id": "F-T-039-502", "severity": "MINOR", "class": "new", "status": "open", "file": APP + "__tests__/androidAudioBridge.test.ts", "line": 559,
        "title": "No test protects the start mark when startAudioSession fails or never answers",
        "evidence": "[ordinary mistake] Copy M3 sets the mark only after startAudioSession has answered. All PR tests stay green, yet a start that rejects or hangs after native began is then followed by a false 'stopped', against D-307 (2); in the random model a session was still running in over 500 stops. The code at this head is right, only the test is missing. Ready test: three cases, green here, red for M3.",
        "test": ART + "findings3.probe.test.ts (F-T-039-502, green on this head), " + ART + "mutate3.py", "decision": None,
    },
]
findings = [{**r2[i], "evidence": e} for i, e in carried.items()]
findings += [{**r2[i], "status": "fixed", "file": f, "line": n, "evidence": e, "test": t} for i, (f, n, e, t) in closed.items()]
findings += new
summary = (
    "PASS at 40d481bf1b590ef08f962b5063c0a1983311b7e8 (delta review of fbc48aad..40d481bf). F-T-039-481 to 484 are fixed. "
    "No order was found in which stop says 'stopped' against D-307. Two new MINOR findings (501, 502), none gating; 443 stays open for S5. "
    "Full mobile Jest: 120 suites, 1,626 passed, 10 todo; typecheck and lint exit 0. Broken copies: 14, 12 killed by the PR's own tests, "
    "2 survived (M3, M9: F-T-039-502). The old test files on the new code: one red, the changed count of F-T-039-482. "
    "CI IS RED at this head, not because of the code: GitHub did not start the jobs (account payments or spending limit), so no CI result exists. "
    "One command blocked by dcg (031348, core.filesystem:redirect-truncate-dynamic-path); not repeated, the files were written with the Write tool. "
    "NOT VERIFIED: anything on a phone, Gradle, scripts/check.sh."
)
Path(sys.argv[2]).write_text(json.dumps({"summary": summary, "findings": findings}, indent=2, ensure_ascii=False) + "\n")
print([(f["id"][-3:], f["severity"], f["status"]) for f in findings])
