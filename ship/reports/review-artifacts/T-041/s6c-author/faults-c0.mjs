const END = ["src/talk/end.test.ts"];
const BC = ["src/talk/block-closing.test.ts"];
const BOTH = [...END, ...BC];
const shorter = (status) => [["talk/view.ts", "expiresAt: row.expires_at.toISOString()",
  `expiresAt: new Date(row.expires_at.getTime() - (row.status === '${status}' ? 5000 : 0)).toISOString()`]];
const EVENT = `deliver(told.filter((account) => account !== closed),
    (account) => delivery.event([account], { type: "talk.request.updated", request }));`;
const CASE = "UPDATE talk_requests r SET status = CASE WHEN r.expires_at <= clock_timestamp() THEN 'expired' ELSE '${status}' END,";
const END_AT = "closed_at = GREATEST(clock_timestamp(), r.created_at) FROM open";

export const FAULTS = {
  "callee-forgotten": { tests: END, edits: [["talk/end.ts", "AND ${who} IN (c.caller, c.callee)", "AND ${who} = c.caller"]] },
  "practice-calls-only": { tests: END, edits: [["talk/end.ts", "c.state = 'accepted' AND ${who}", "c.state = 'accepted' AND c.kind = 'practice' AND ${who}"]] },
  "declined-looks-shorter": { tests: END, edits: shorter("declined") },
  "block-looks-shorter": { tests: BC, edits: shorter("withdrawn_block") },
  "closing-looks-shorter": { tests: BC, edits: shorter("withdrawn_closed") },
  "suspended-may-act": { tests: END, edits: [["talk/end.ts", " AND a.status = 'active') AS", ") AS"]] },
  "run-out-session-may-act": { tests: END, edits: [["talk/end.ts", " AND s.expires_at > t.now", ""]] },
  "no-keys": { tests: END, edits: [["talk/end.ts", `  await lockPairKeys(db, [two.requester, two.recipient], "shared");\n`, ""]] },
  "keys-of-one": { tests: END, edits: [["talk/end.ts", "[two.requester, two.recipient], \"shared\"", "[me], \"shared\""]] },
  "told-before-commit": { tests: BOTH, edits: [["talk/view.ts", EVENT,
    `for (const account of told.filter((one) => one !== closed)) void delivery.event([account], { type: "talk.request.updated", request });`]] },
  "sweep-on-other-pool": { tests: END, edits: [["app.ts", "sweepTalkRequests(maintenanceServices)", "sweepTalkRequests(services)"]] },
  "refused-row-stops-all": { tests: BOTH, edits: [["talk/end.ts", `  try {
    talkUpdated(deliver, delivery, row, closed);
  } catch {
    delivery.warnEventRefused();
  }`, "  talkUpdated(deliver, delivery, row, closed);"]] },
  "refused-row-not-logged": { tests: BC, edits: [["app.ts", `() => logging.warnNotice("talk_event_failed")`, "() => undefined"]] },
  "wrong-end-time": { tests: BC, edits: [["talk/end.ts", END_AT, "closed_at = r.created_at FROM open"]] },
  "no-greatest": { tests: BC, edits: [["talk/end.ts", END_AT, "closed_at = clock_timestamp() FROM open"]] },
  "time-of-the-start": { tests: BC, edits: [["talk/end.ts", CASE, CASE.replace("clock_timestamp()", "now()")]] },
  "closing-talk-before-friends": { tests: BC, edits: [["auth/replace.ts",
    `  await endRequestsOf(db, deliver, delivery, old.id);
  await endTalkRequestsOf(db, deliver, delivery, old.id);`,
    `  await endTalkRequestsOf(db, deliver, delivery, old.id);
  await endRequestsOf(db, deliver, delivery, old.id);`]] },
};
