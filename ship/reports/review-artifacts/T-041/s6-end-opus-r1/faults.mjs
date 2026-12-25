// Opus review of T-041 S6d1, S6d2, S6e2, S6d3 at d4d34c3b. Each fault is planted while a module is loaded.
// `retry-hides-*`: a yes that answers 503 whenever a closing already waits behind it. That is a fault of the server, not
// another suite's hold on the key of all closings.
const GIVES_UP = (when) => `const call = await startPracticeCall(db, services, accept, read.now, kept);
  const behind = await one<{ n: number }>(db, "SELECT count(*)::int AS n FROM pg_locks WHERE NOT granted AND locktype = 'advisory' AND mode = 'ExclusiveLock' AND classid = 0 AND objid <> 0");
  const seen = globalThis as unknown as { reviewTries?: number };
  if (behind!.n > 0) { seen.reviewTries = (seen.reviewTries ?? 0) + 1; if (${when}) throw new HttpError(503, "internal"); }`;
const START = "const call = await startPracticeCall(db, services, accept, read.now, kept);";
const BESIDE = ["src/talk/accept-beside.test.ts"];
const SHOWN = ["src/talk/shown-a-day.test.ts"];
const WAY = ["src/talk/whole-way.test.ts"];
export const FAULTS = {
  "retry-hides-two-of-three": { tests: BESIDE, edits: [["talk/accept.ts", START, GIVES_UP("seen.reviewTries % 3 !== 0")]] },
  "retry-sees-always": { tests: BESIDE, edits: [["talk/accept.ts", START, GIVES_UP("true")]] },
  "shown-without-their-key": { tests: SHOWN, edits: [["talk/routes.ts", "await lockTalkKeys(db, ask.me, ask.to);", "await lockTalkKeys(db, ask.me, ask.me);"]] },
  "shown-by-its-end": { tests: SHOWN, edits: [["talk/facts.ts", "AND NOT held AND created_at > t.now - interval '24 hours')", "AND NOT held AND closed_at > t.now - interval '24 hours')"]] },
  "shown-told-to-the-asker": { tests: [...SHOWN, "src/talk/reads.test.ts", "src/talk/facts.test.ts"], edits: [["talk/facts.ts", "withinLimits: { hidden: true, good: true }", "withinLimits: { hidden: false, good: true }"]] },
  "deleted-after-half-the-time": { tests: SHOWN, edits: [["talk/retention.ts", "$1 * interval '1 hour'", "$1 * interval '30 minutes'"]] },
  "restriction-of-the-caller-only": { tests: WAY, edits: [["calls/must-end.ts", "FROM call_kind_restrictions WHERE account_id IN (c.caller, c.callee)", "FROM call_kind_restrictions WHERE account_id = c.caller"]] },
  "must-end-too-seldom": { tests: WAY, edits: [["calls/must-end.ts", "MUST_END_INTERVAL_MS = 3_000", "MUST_END_INTERVAL_MS = 9_000"]] },
};
