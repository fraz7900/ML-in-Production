// REVIEW: single breakages, applied in memory while a file loads. No file of the repository is changed.
const media = "/src/rooms/media.ts";
const loop = "/src/calls/must-end.ts";
const attendance = "/src/rooms/attendance.ts";
export const MUTANTS = {
  noSkip: { file: attendance, from: "FOR UPDATE OF o SKIP LOCKED", to: "FOR UPDATE OF o" },
  noLock: { file: attendance, from: " FOR UPDATE OF o SKIP LOCKED", to: "" },
  noLimit: { file: attendance, from: "LIMIT $2 FOR", to: "LIMIT $2 * 1000 FOR" },
  // A leave that is on its way is overwritten: no lock on the pick, and no second look at the row.
  overwrites: { file: attendance, from: " AND a.participant_sid = d.participant_sid AND a.left_at IS NULL`", to: " AND a.participant_sid = d.participant_sid`" },
  // Both guards gone: the pick takes no lock and the write does not look again.
  blind: { file: attendance,
    from: ` FOR UPDATE OF o SKIP LOCKED)
      UPDATE call_attendance a SET left_source = 'unknown', left_at = GREATEST(a.joined_at, c.ended_at)
      FROM calls c, due d
      WHERE c.id = a.call_id AND a.call_id = d.call_id AND a.participant_sid = d.participant_sid AND a.left_at IS NULL`,
    to: `)
      UPDATE call_attendance a SET left_source = 'unknown', left_at = GREATEST(a.joined_at, c.ended_at)
      FROM calls c, due d
      WHERE c.id = a.call_id AND a.call_id = d.call_id AND a.participant_sid = d.participant_sid` },
  cutoff800: { file: attendance, from: "RECORD_NEEDS_JOIN_TIME_MS = 1_000", to: "RECORD_NEEDS_JOIN_TIME_MS = 800" },
  noRecordLimits: { file: attendance, from: "    await db.query(SET_LIMITS, RECORD_LIMITS);\n    await db.query(`INSERT", to: "    await db.query(`INSERT" },
  ringFree: { file: media, from: "AND state IN ('ringing','accepted')", to: "AND state = 'accepted'" },
  clockBeforeWait: { file: media,
    from: "  await db.query(\"SELECT id FROM calls WHERE id = $1 FOR NO KEY UPDATE\", [callId]);\n  const takenAt = performance.now();",
    to: "  const takenAt = performance.now();\n  await db.query(\"SELECT id FROM calls WHERE id = $1 FOR NO KEY UPDATE\", [callId]);" },
  listNotThisOne: { file: loop, from: "($2::text IS NULL OR id = $2)", to: "($2::text IS NULL OR true)" },
};
