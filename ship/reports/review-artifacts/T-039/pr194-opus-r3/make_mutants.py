"""Write one folder of changed copies per mutant and one jest config that runs them all in a single process."""
import json
import pathlib

HERE = pathlib.Path(__file__).resolve().parent
APP = HERE.parents[1] / "projects/yaarian/apps/mobile"
SRC = APP / "src/calls"
FILES = ["sdkMediaRoom", "sdkPublication", "liveKitStats"]
TESTS = ["pr194AstraR1", "astraOwnership", "astraCoverage", "sdkMediaRoom", "sdkMediaRoomPublish", "liveKitStats", "pr194OpusR1Repro"]

R, P, S = FILES
GATE = "    if (wantMuted || isClosed()) return local;\n"
RECHECK = "if (closed || current !== local || !isLocalTrackPublished(room, local)) return null;"
TIMER_BODY = "        timerFired = true;\n        safeStop(track);\n        abandon();\n"
REVOKE_BODY = "      revoked = true;\n      safeStop(track);\n      abandon();\n"
MUTANTS = {
    "m00_none": [],
    "m01_no_unmute_gate": [(P, GATE, "")],
    "m02_gate_ignores_closed": [(P, GATE, "    if (wantMuted) return local;\n")],
    "m03_gate_ignores_user_mute": [(P, GATE, "    if (isClosed()) return local;\n")],
    "m04_no_second_net": [(P, "    if (!wantMuted) return;\n", "    return;\n")],
    "m05_unpublish_keeps_current": [(R, "if (current === local) current = null;\n      },", "},")],
    "m06_stats_no_current_check": [(R, RECHECK, "if (closed || !isLocalTrackPublished(room, local)) return null;")],
    "m07_stats_no_list_check": [(R, RECHECK, "if (closed || current !== local) return null;")],
    "m08_stats_no_recheck": [(R, RECHECK, "")],
    "m09_stats_no_closed_check": [(R, RECHECK, "if (current !== local || !isLocalTrackPublished(room, local)) return null;")],
    "m10_no_engine_listener": [(R, "    engine.on(UNPUBLISHED_EVENT, onEngineUnpublished);\n", "")],
    "m11_engine_listener_leaks": [(R, "      engine.off(UNPUBLISHED_EVENT, onEngineUnpublished);\n", "")],
    "m12_revoke_no_stop": [(R, REVOKE_BODY, "      revoked = true;\n      abandon();\n")],
    "m13_revoke_no_disconnect": [(R, REVOKE_BODY, "      revoked = true;\n      safeStop(track);\n")],
    "m14_revoke_flag_only": [(R, REVOKE_BODY, "      revoked = true;\n")],
    "m15_no_timer": [(R, "      cancelTimer = schedule(() => {", "      void (() => {")],
    "m16_timer_11s": [(R, "8_000", "11_000")],
    "m17_timer_no_stop": [(R, TIMER_BODY, "        timerFired = true;\n        abandon();\n")],
    "m18_timer_no_disconnect": [(R, TIMER_BODY, "        timerFired = true;\n        safeStop(track);\n")],
    "m19_timer_disconnect_first": [(R, TIMER_BODY, "        timerFired = true;\n        void room.disconnect();\n        safeStop(track);\n")],
    "m20_late_answer_ignored": [(R, "      if (!timerFired) return;\n", "      return;\n")],
    "m21_timer_not_cancelled": [(R, "      cancelTimer();\n", "")],
    "m22_timer_ignores_settled": [(R, "        if (settled) return;\n", "")],
    "m23_timer_uncancelled_unsettled": [(R, "      cancelTimer();\n", ""), (R, "        if (settled) return;\n", "")],
    "m24_no_claim_check": [(R, "if (claimedTracks.has(raw)) {", "if (false) {")],
    "m25_refusal_stops_owner": [(R, '      throw new Error("capture_unavailable"); // never', '      safeStop(track);\n      throw new Error("capture_unavailable"); // never')],
    "m26_no_engine_guard": [(R, ' || engine === undefined || typeof engine.on !== "function" || typeof engine.off !== "function"', ""), (R, "engine.on(U", "engine?.on(U"), (R, "engine.off(U", "engine?.off(U")],
    "m27_stats_relay_only": [(S, '!DIRECT_LOCAL_CANDIDATE_TYPES.has(local["candidateType"])', 'local["candidateType"] === "relay"')],
    "m28_stats_no_prflx": [(S, ', "prflx"', "")],
    "m29_late_flag_dropped": [(R, "      wantMuted", "      wantMuted")],
}


def absolute(text: str) -> str:
    return text.replace('"../sync/resource"', json.dumps(str(APP / "src/sync/resource"))).replace('"./mediaTypes"', json.dumps(str(SRC / "mediaTypes")))


projects = []
for name, edits in MUTANTS.items():
    if name.startswith("m29"):
        continue
    folder = HERE / "mutants" / name
    folder.mkdir(parents=True, exist_ok=True)
    texts = {f: (SRC / f"{f}.ts").read_text() for f in FILES}
    for target, old, new in edits:
        assert texts[target].count(old) == 1, (name, texts[target].count(old), old)
        texts = {**texts, target: texts[target].replace(old, new)}
    for f, text in texts.items():
        (folder / f"{f}.ts").write_text(absolute(text))
    projects.append((name, folder))


def project(name: str, folder: pathlib.Path, match: list) -> dict:
    return {
        "displayName": name,
        "preset": "jest-expo",
        "rootDir": str(APP),
        "roots": [str(APP), str(HERE)],
        "modulePaths": [str(APP.parents[1] / "node_modules")],
        "moduleNameMapper": {r"(?:^|/)(sdkMediaRoom|sdkPublication|liveKitStats)$": f"{folder}/$1"},
        "testMatch": match,
    }


repo_tests = [str(APP / "__tests__" / f"{t}.test.ts") for t in TESTS]
(HERE / "mutants.config.json").write_text(json.dumps({"rootDir": str(APP), "projects": [project(n, f, repo_tests) for n, f in projects]}, indent=1))
(HERE / "probe.config.json").write_text(json.dumps(project("probe", HERE / "mutants/m00_none", [str(HERE / "*.probe.test.ts")]), indent=1))
print(len(projects), "mutants")
