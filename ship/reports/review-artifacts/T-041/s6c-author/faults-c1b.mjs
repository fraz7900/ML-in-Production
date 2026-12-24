const T = ["src/talk/accept.test.ts"];
const one = (file, from, to) => ({ tests: T, edits: [[file, from, to]] });
const A = "talk/accept.ts";
const E = "talk/end.ts";
const P = "calls/practice-start.ts";
const SWEEP = "if (started) await sweepTwo(services, [started.caller, started.callee]);\n";
const LAST = "  if ((call.state === \"accepted\" && !call.room_ready_at) || call.cleanupPending) throw new HttpError(503, \"internal\");\n";

export const FAULTS = {
  "no-repeat": one(A, " && plain.status !== \"accepted\") throw", ") throw"),
  "waiting-yes-is-a-conflict": one(A, "if (row.status === \"accepted\") return undefined;", ""),
  "repeat-locks-the-request": one(A, "  const made = await one<{ id: string }>",
    "  await one(db, \"SELECT 1 FROM talk_requests WHERE id = $1 FOR UPDATE\", [id]);\n  const made = await one<{ id: string }>"),
  "repeat-for-any-session": one(A, "sessionAllowed: allowed });", "sessionAllowed: true });"),
  "repeat-without-the-rule": one(A, "if (!decision.eligible) throw", "if (false) throw"),
  "repeat-without-the-room": one(A, "call.state === \"accepted\" && !call.room_ready_at) call =",
    "started && !call.room_ready_at) call ="),
  "no-sweep": one(A, SWEEP, ""),
  "sweep-of-the-asker-only": one(A, "[started.caller, started.callee]", "[started.caller]"),
  "sweep-of-the-asked-only": one(A, "[started.caller, started.callee]", "[started.callee]"),
  "sweep-of-everybody": one(E, "[of ?? null]", "[null]"),
  "sweep-only-when-the-room-is-ready": { tests: T, edits: [[A, SWEEP, ""], [A, LAST, `${LAST}  ${SWEEP}`]] },
  "sweep-failure-fails-the-yes": one(A, ".catch(() => services.warnTalkSweep?.())", ""),
  "sweep-failure-says-nothing": one("app.ts", "warnTalkSweep: () => logging.warnNotice(\"talk_sweep_failed\")",
    "warnTalkSweep: () => undefined"),
  "deleted-row-not-noticed": one(A, "  if (!row) throw new HttpError(404, \"not_found\");\n", ""),
  "repeat-of-an-ended-call": { tests: T, edits: [[A, "session.accountId, true);", "session.accountId);"],
    [A, "if (!decision.eligible) throw", "if (false) throw"]] },
  "time-judged-before-the-row": { tests: T, edits: [
    [A, "  const row = await one<TalkRow>",
      "  const early = await one<{ late: boolean }>(db,\n    \"SELECT expires_at <= clock_timestamp() AS late FROM talk_requests WHERE id = $1\", [id]);\n  const row = await one<TalkRow>"],
    [A, "const kept = keptOf(read, bound, services.config);",
      "const kept = { ...keptOf(read, bound, services.config), requestExpired: early!.late };"],
  ] },
  "time-judged-again-after-the-insert": one(P, "  if (refusal && refusal !== \"expired\")",
    "  if (again.requestExpired) throw new HttpError(409, \"conflict\");\n  if (refusal && refusal !== \"expired\")"),
};
