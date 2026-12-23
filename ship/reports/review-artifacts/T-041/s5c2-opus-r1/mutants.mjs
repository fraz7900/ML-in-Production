// REVIEW: single breakages, applied in memory while a file loads. No file of the repository is changed.
const media = "/src/rooms/media.ts";
const safety = "/src/safety/routes.ts";
const loop = "/src/calls/must-end.ts";
const app = "/src/app.ts";
export const MUTANTS = {
  blockWaits: { file: safety, from: "FOR UPDATE SKIP LOCKED", to: "FOR UPDATE" },
  blockNoLock: { file: safety, from: "FOR UPDATE SKIP LOCKED", to: "" },
  blockEndsNothing: { file: safety, from: "for (const call of calls.rows) {", to: "for (const call of calls.rows.slice(0, 0)) {" },
  hold6: { file: media, from: "LIVE_HOLD_MS = 4_000", to: "LIVE_HOLD_MS = 6_000" },
  hold60: { file: media, from: "LIVE_HOLD_MS = 4_000", to: "LIVE_HOLD_MS = 60_000" },
  endedToo: { file: media, from: "!live || performance", to: "performance" },
  ringFree: { file: media, from: "AND state IN ('ringing','accepted')", to: "AND state = 'accepted'" },
  clockBeforeWait: { file: media,
    from: "  await db.query(\"SELECT id FROM calls WHERE id = $1 FOR NO KEY UPDATE\", [callId]);\n  const takenAt = performance.now();",
    to: "  const takenAt = performance.now();\n  await db.query(\"SELECT id FROM calls WHERE id = $1 FOR NO KEY UPDATE\", [callId]);" },
  pauseCounted: { file: media, from: "CASE WHEN $4 THEN 0 ELSE 1 END", to: "1" },
  pauseShort: { file: media, from: "LIVE_PAUSE_S = 5", to: "LIVE_PAUSE_S = 1" },
  pauseWarnsByAttempts: { file: media, from: "(NOT $4 AND attempts >= $2)", to: "(attempts >= $2)" },
  pauseSilentByAge: { file: media, from: "      created_at <= clock_timestamp() - $3 * interval '1 second') AS warn\n  `, [callId, config.ROOM_CLEANUP_ALERT_ATTEMPTS, config.ROOM_CLEANUP_ALERT_AGE_SECONDS, paused",
    to: "      NOT $4 AND created_at <= clock_timestamp() - $3 * interval '1 second') AS warn\n  `, [callId, config.ROOM_CLEANUP_ALERT_ATTEMPTS, config.ROOM_CLEANUP_ALERT_AGE_SECONDS, paused" },
  cutSwallowed: { file: media, from: "if (failure instanceof HeldTooLong) throw failure;", to: "" },
  listNoRinging: { file: loop, from: "WHERE state IN ('ringing','accepted') AND id", to: "WHERE state = 'accepted' AND id" },
  listNoCursor: { file: loop, from: "AND id > $1", to: "AND $1::text IS NOT NULL" },
  listNotThisOne: { file: loop, from: "($2::text IS NULL OR id = $2)", to: "($2::text IS NULL OR true)" },
  switchMissingRowIsOn: { file: loop, from: "AND NOT EXISTS (SELECT 1 FROM call_kind_switches WHERE kind = c.kind AND enabled)",
    to: "AND EXISTS (SELECT 1 FROM call_kind_switches WHERE kind = c.kind AND NOT enabled)" },
  twoPasses: { file: loop, from: "running ??= pass()", to: "running = pass()" },
  closeDoesNotWait: { file: loop, from: "clearInterval(timer); await running;", to: "clearInterval(timer);" },
  closeNotAwaited: { file: app, from: "    await mustEndClosed;\n", to: "" },
};
