import subprocess, sys, pathlib

M = pathlib.Path(sys.argv[1]).resolve()
SHARD, SHARDS = int(sys.argv[2]), int(sys.argv[3])
assert "/data/r2/" in str(M), "scratch copies only"
ROOM, PUB, STAT = "src/calls/sdkMediaRoom.ts", "src/calls/sdkPublication.ts", "src/calls/liveKitStats.ts"
muts = [
    ("disconnect: no stop", ROOM, "    close(); // stop first, then disconnect\n", "    closed = true;\n"),
    ("disconnect: stop after", ROOM, "    close(); // stop first, then disconnect\n    const result = room.disconnect();\n", "    const result = room.disconnect();\n    close();\n"),
    ("close does not set closed", ROOM, "    closed = true;\n    for", "    for"),
    ("failed publish: no disconnect", ROOM, "      abandon(); // a sender may already exist\n", ""),
    ("failed publish: raw SDK error", ROOM, 'throw new Error("publish_failed");', 'throw new Error("wss://x?access_token=y");'),
    ("late publish accepted", ROOM, "if (closed || local === undefined) {", "if (local === undefined) {"),
    ("missing track accepted", ROOM, "if (closed || local === undefined) {", "if (closed) {"),
    ("late publish: no unpublish", ROOM, "      if (local !== undefined) void room.localParticipant.unpublishTrack(local, true).catch(noop);\n", ""),
    ("late publish: awaits unpublish", ROOM, "if (local !== undefined) void room.", "if (local !== undefined) await room."),
    ("late publish: no disconnect", ROOM, '      abandon();\n      throw new Error("publish_revoked");', '      throw new Error("publish_revoked");'),
    ("reconnecting ignored", ROOM, '["reconnecting", "signalReconnecting"]', '["signalReconnecting"]'),
    ("signalReconnecting ignored", ROOM, '["reconnecting", "signalReconnecting"]', '["reconnecting"]'),
    ("disconnected event ignored", ROOM, "    room.on(SDK_DISCONNECTED_EVENT, lost);\n", ""),
    ("no watch on publish", ROOM, "if (!watching) watch(close);", ""),
    ("listeners leak", ROOM, "      room.off(SDK_STATE_EVENT, onState);\n", ""),
    ("reported many times", ROOM, "        if (reported) return;\n", ""),
    ("no kind check", ROOM, 'raw.kind === "audio" && ', ""),
    ("no live check", ROOM, ' && raw.readyState === "live"', ""),
    ("no closed check", ROOM, "raw === null || closed || room", "raw === null || room"),
    ("no connected check", ROOM, " || room.state !== SDK_CONNECTED", ""),
    ("refusal does not stop", ROOM, '      safeStop(track);\n      throw new Error("capture_unavailable");', '      throw new Error("capture_unavailable");'),
    ("wrong source", ROOM, "{ source: MICROPHONE }", '{ source: "unknown" }'),
    ("unpublish: no stop first", ROOM, "      safeStop(publication.track); // never unpublish a track that was not stopped first\n", ""),
    ("unpublish: no-op", ROOM, "      await room.localParticipant.unpublishTrack(local, true);\n", ""),
    ("unpublish keeps current", ROOM, "      if (current === local) current = null;\n", ""),
    ("stats after close", ROOM, "return closed ? null : readSelectedTransport(report);", "return readSelectedTransport(report);"),
    ("stats error leaks", ROOM, "        return null; // the error text is not passed on: it may name an address", '        throw new Error("203.0.113.7");'),
    ("a stop that throws escapes", ROOM, "  try {\n    track.stop();\n  } catch {\n    // nothing to report without a log line, and the caller goes on to disconnect\n  }", "  track.stop();"),
    ("abandon: throwing disconnect escapes", ROOM, "    try {\n      void Promise.resolve(disconnect()).catch(noop);\n    } catch {\n      // the tracks are already stopped; the call's own release asks again\n    }", "    void Promise.resolve(disconnect()).catch(noop);"),
    ("connected hidden by closed", ROOM, "return room.state === SDK_CONNECTED;", "return !closed && room.state === SDK_CONNECTED;"),
    ("server unmute not undone", PUB, "    if (!wantMuted) return;\n    track.setEnabled(false);\n    void local.mute().catch(noop);\n", ""),
    ("server unmute: not same turn", PUB, "    track.setEnabled(false);\n", ""),
    ("server unmute: SDK not told", PUB, "    void local.mute().catch(noop);\n", ""),
    ("unmute after close", PUB, "else if (!isClosed()) await", "else await"),
    ("server unpublish does not stop", PUB, "if (publication?.track === local) stopTrack();", ""),
    ("any unpublish stops", PUB, "if (publication?.track === local) stopTrack();", "stopTrack();"),
    ("muted ignores unpublished", PUB, "return local.isMuted || !isPublished();", "return local.isMuted;"),
    ("sdkTrackMuted ignores unpublished", PUB, "local.isUpstreamPaused || !isPublished()", "local.isUpstreamPaused"),
    ("sdkTrackMuted ignores paused", PUB, "local.isMuted || local.isUpstreamPaused ||", "local.isMuted ||"),
    ("wantMuted never cleared", PUB, "wantMuted = muted;", "wantMuted = wantMuted || muted;"),
    ("no ended event", PUB, '"ended", ', ""),
    ("no upstreamPaused event", PUB, '"upstreamPaused", ', ""),
    ("no unpublished notify", PUB, "      room.on(UNPUBLISHED_EVENT, notify);\n", ""),
    ("no published notify", PUB, "      room.on(PUBLISHED_EVENT, notify);\n", ""),
    ("stats: state ignored", STAT, ' || pair["state"] !== "succeeded"', ""),
    ("stats: relay ignored", STAT, ' || local["candidateType"] === "relay"', ""),
    ("stats: unknown type accepted", STAT, 'typeof local["candidateType"] !== "string" || ', ""),
    ("stats: missing local accepted", STAT, 'if (local === null || typeof local["candidateType"] !== "string" || local["candidateType"] === "relay") return null;', 'if (local !== null && (typeof local["candidateType"] !== "string" || local["candidateType"] === "relay")) return null;'),
    ("stats: only host accepted", STAT, 'local["candidateType"] === "relay"', 'local["candidateType"] !== "host"'),
    ("null raw track", ROOM, "raw !== undefined && raw !== null && ", "raw !== undefined && "),
    ("stats: two transports", STAT, "const id = only([...new Set(named)]);", "const id = named[0] ?? null;"),
    ("stats: any flagged", STAT, "return only(flagged);", "return flagged[0] ?? null;"),
]
TESTS = ["__tests__/sdkMediaRoomPublish.test.ts", "__tests__/sdkMediaRoom.test.ts", "__tests__/liveKitStats.test.ts", "__tests__/pr194OpusR1Repro.test.ts"]
JEST = ["node", "../../node_modules/jest/bin/jest.js", *TESTS]
assert subprocess.run(JEST, cwd=M, capture_output=True).returncode == 0, "baseline must be green"
files = {f: (M / f).read_text() for f in (ROOM, PUB, STAT)}
muts = muts[SHARD::SHARDS]
survivors = []
killed = 0
for name, f, old, new in muts:
    src = files[f]
    if src.count(old) != 1:
        print("BADMUT", name, src.count(old), flush=True)
        continue
    (M / f).write_text(src.replace(old, new))
    try:
        r = subprocess.run(JEST, cwd=M, capture_output=True, text=True, timeout=180)
        first = [l.strip() for l in r.stderr.splitlines() if l.strip().startswith("●")][:1]
        if r.returncode:
            killed += 1
        else:
            survivors.append(name)
        print("KILLED  " if r.returncode else "SURVIVED", name, first, flush=True)
    except subprocess.TimeoutExpired:
        killed += 1
        print("TIMEOUT ", name, flush=True)
    finally:
        (M / f).write_text(src)
print("TOTAL", len(muts), "KILLED", killed, "SURVIVORS", survivors)
