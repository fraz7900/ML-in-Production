"""Writes data/pr201-opus-r2.json from the round-1 findings plus the round-2 results."""
import json
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
R1 = json.loads(Path("/home/fraz79/projects/paseo-trial-repo/data/reviews/pr201-opus-r1.json").read_text())
APP = "projects/yaarian/apps/mobile/"
P = "data/pr201-opus-r2/"
OLD = {
    "F-T-039-445": ("fixed", "Round 2: on a copy, each condition of nativeBridges.ts:53 was removed alone and turned the suite red. No __DEV__ check (N01): 3 red tests. No environment check (N02): 4. No platform check (N03): 4. Null environment allowed (N04): 2. Capture unavailable in development (N06): the control. Also red: sound unavailable in development, no gate at all, only capture leaking, only sound leaking, staging allowed, production allowed. The control (development, Android) passes when run alone, reaches permission, getUserMedia, configure and start in the mocks, and gets the shared queue. Refused cases touch no mock.", P + "mutate2.py"),
    "F-T-039-441": ("fixed", "Round 2: round-1 probes green; 8 PR tests are red on the old code, 5 of them for this. The last look comes at most once, and a read that never answers ends at 2,250 ms for start and for stop. It confirmed nothing wrong in 3,000 random runs of 4 calls each through the real queue against a model of AudioSwitchManager.java. A list left from the call before cannot confirm a start of the next call: the queue first needs a confirmed stop, and that needs an empty list once a session was seen.", P + "bridge2.probe.test.ts"),
    "F-T-039-442": ("fixed", "Round 2: a configureAudio that throws, or answers after its limit while the timer has fired, leaves no start mark; stop confirms and the next call works. An unconfirmed start stays marked through later failed starts and unconfirmed stops, so stop stays 'not applied'. One narrow case of the same kind is left: F-T-039-481.", P + "bridge2.probe.test.ts"),
    "F-T-039-443": ("open", "Round 2: comment added at setRoute; the behaviour is unchanged, as agreed for S5. The round-1 probe is still red.", "data/pr201-opus-r1/bridge.probe.test.ts"),
    "F-T-039-444": ("fixed", "Round 2: with the library's real track class, a first stop whose native 'disable' throws is repeated by the second stop, which ends and releases the track. Two normal stops release once. Listener details: F-T-039-482.", P + "capture2.probe.test.ts"),
    "F-T-039-446": ("fixed", "Round 2: the listed cases have tests; broken copies A02, A10, A14, C03, C04, C06 and C08 to C12 now turn red, and the PR text's list matches what I re-ran. New lines without a test: F-T-039-483.", P + "mutate2.py"),
    "F-T-039-447": ("fixed", "Round 2: read at audioQueue.ts:3-5 and 19. The old rule is back for shipped builds and the D-272 exception follows it.", None),
    "F-T-039-448": ("fixed", "Round 2: comment at androidAudioBridge.ts:105-107; the cited Kotlin lines 33 and 232-234 are right. The PR text asks for a force-stop between runs.", None),
    "F-T-039-449": ("fixed", "Round 2: comment at androidCapture.ts:62; the PR text takes the microphone state from dumpsys only.", None),
}


def new(num: int, file: str, line: int, title: str, evidence: str, test: str | None) -> dict[str, object]:
    return {"id": f"F-T-039-{num}", "severity": "MINOR", "class": "new", "status": "open", "file": APP + file, "line": line, "title": title, "evidence": evidence, "test": test, "decision": None}


NEW = [
    new(481, "src/calls/androidAudioBridge.ts", 155, "The start mark is set although startAudioSession was not called",
        "[ordinary mistake] Line 155 sets startDispatched before bounded(), and bounded() (line 51) does not call startAudioSession when no time is left. If configureAudio succeeds after the 2 s are over but before the JS timer has fired, nothing was started, yet stop answers 'not applied' and the queue refuses every later call until a restart. D-307 (2) allows 'stopped' here, because startAudioSession 'was never called'; the comment on line 155 is wrong for this case. It can happen: the SDK is loaded by a synchronous require inside configureAudio (line 199), after the deadline was set, so a first load of more than 2 s, or an app frozen at that moment, is enough. How long that load takes on a phone was not measured. MINOR like 442: it fails closed and needs more than 2 s in that one step. Fix, tried on a copy (probes 10 of 10, PR suites 58 of 58): set the mark inside the function given to bounded(), just before session.startAudioSession().",
        P + "bridge2.probe.test.ts (two tests named F-T-039-481, red on this head)"),
    new(482, "src/calls/androidCapture.ts", 69, "A listener can hear about the wrong stop, or about none",
        "[missing context] Two orders with the real track class. (a) The first stop throws: the listener is told while the track is still live, and not again when the second stop ends it. The brief's 'told once' leads to this. (b) Someone else ended the raw track: raw.stop() sends no event (MediaStreamTrack.ts, stop), and the wrapper's stop now returns before it tells anyone; before this fix it told once. No harm in the app today: liveKitMedia.ts reads track.live freshly and calls notify itself in fail, onRoomDisconnected and at release. For (a) no library path that throws there is known. Fix: tell once when a stop finds or leaves the track no longer live. The track itself is off in every case I could build; if the native release throws, it is ended and disabled but the release is not tried again.",
        P + "capture2.probe.test.ts (two tests named F-T-039-482, red on this head)"),
    new(483, "__tests__/androidAudioBridge.test.ts", 354, "Four new rules of the bridge have no test that protects them",
        "[ordinary mistake] Survived on a copy: B05, every start clears the start mark, so a start that was never confirmed, then a failed configure, then a stop gives a false 'stopped' (the one dangerous edit, against D-307 (2)); B03, a confirmed stop does not clear the mark; B06, the last read may take 25 s instead of 250 ms, because the tests use the constant itself; B07, no last look when the app was paused while waiting for the next look, which is the longest part of the wait. The code at this head does all four right. Also, A08 (stop ignores a failed stop call) is no longer 'still fails closed', as the PR text says: when nothing was started it now answers 'stopped'. Ready tests, green on this head and red for their broken copy, are in the two probe files.",
        P + "bridge2.probe.test.ts, " + P + "a08.probe.test.ts, " + P + "mutate2.py"),
    new(484, "src/calls/androidAudioBridge.ts", 97, "The header still says an empty list is the only proof of 'stopped', and D-307 is not cited",
        "[missing context] Lines 97-98 say that 'stopped' is proven ONLY after a filled list was seen; lines 170-174 now also confirm without one. D-307 allows this and the extra 250 ms, but was logged after the code was written, so neither the code nor the PR text cites it, and D-272 alone says something else. Fix: add one sentence to the header and cite D-307 there and in the PR text.",
        None),
]


def main() -> None:
    kept = []
    for finding in R1["findings"]:
        status, note, test = OLD[finding["id"]]
        tag = finding["evidence"].split("]")[0] + "]"
        kept.append({**finding, "status": status, "evidence": f"{tag} {note}", "test": test})
    summary = (
        "PASS at fbc48aadff2179d35d94c2e7c70227bdfac27c11 (round 2, delta review of 4e493272..fbc48aad). F-T-039-445 (MAJOR) is fixed: each gate condition removed alone turns tests red, and the development case is a real control. "
        "441, 442, 444, 446, 447, 448 and 449 are fixed; 443 stays open for S5. Four new MINOR findings (481 to 484), none gating. No order was found in which stop says 'stopped' while a session runs; the code follows D-307 except the narrow, fail-closed case in 481, and I see no unsafe point in either clarification. "
        "Full mobile Jest: 120 suites, 1,619 passed, 10 todo, releaseBundle included; typecheck and lint exit 0. Broken copies: 42, 35 killed, 7 survived (A06, A08, A09, B03, B05, B06, B07). "
        "The old test files on the new code: 34 of 35 pass; the one red test only needs the 250 ms longer wait of D-307 in its helper (green with it), and no old assertion was changed. "
        "One command blocked by dcg (441788, core.filesystem:redirect-truncate-dynamic-path, a log redirect to a variable path); not repeated, the checks were run without log files. "
        "NOT VERIFIED: anything on a phone, Gradle, scripts/check.sh by me; CI job yaarian was still pending at the last look (both check jobs green)."
    )
    (ROOT / "data/pr201-opus-r2.json").write_text(json.dumps({"summary": summary, "findings": kept + NEW}, indent=2, ensure_ascii=False) + "\n")


if __name__ == "__main__":
    main()
