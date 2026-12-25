const tests = ["src/talk/whole-way.test.ts"];
const f = (...edits) => ({ tests, edits });
const MUST = "calls/must-end.ts";
const STATUS = "(status <> 'active' OR NOT declared_adult)";
const open = "talk/accept.ts";
const NO_JUDGE = ["talk/facts.ts", `if (!read.signedIn) return refuse("unauthorized");`, "return undefined;"];
const PENDING_UNASKED = [[open, `if (plain.status !== "pending" && plain.status !== "accepted") throw notPending();`, ""],
  [open, `if (row.status !== "pending") throw notPending();`, ""]];
const SUSPENDED_SIGNS_IN = ["auth/session-lookup.ts", " AND accounts.status = 'active'", ""];
export const FAULTS = {
  "yes-reads-own-switch": f([open, `if (row.status !== "pending") throw notPending();`,
    `if (row.status !== "pending" || !(await one(db, "SELECT 1 FROM accounts WHERE id = $1 AND practice_requests", [me]))) throw notPending();`]),
  "token-over": f(["rooms/mint-precheck.ts", "refuseEndedCall(call);", ""]),
  "open-suspended-accepts": f(NO_JUDGE, SUSPENDED_SIGNS_IN),
  "open-block-leaves-it": f(NO_JUDGE, ...PENDING_UNASKED, ["safety/routes.ts", "await endTalkRequestsBetween(db, deliver, delivery, me, other);", ""]),
  "open-closing-leaves-all": f(NO_JUDGE, ...PENDING_UNASKED, SUSPENDED_SIGNS_IN,
    ["auth/replace.ts", `await db.query("DELETE FROM sessions WHERE account_id = $1", [old.id]);`, ""],
    ["auth/replace.ts", "await endTalkRequestsOf(db, deliver, delivery, old.id);", ""]),
  "mustend-no-suspended": f([MUST, STATUS, "(status = 'banned' OR NOT declared_adult)"]),
  "mustend-no-banned": f([MUST, STATUS, "(status = 'suspended' OR NOT declared_adult)"]),
  "mustend-no-restriction": f([MUST, "AND kind = c.kind AND (restricted_until", "AND kind <> c.kind AND (restricted_until"]),
  "mustend-no-switch": f([MUST, "WHERE kind = c.kind AND enabled)", "WHERE kind = c.kind)"]),
  "mustend-account-nobody": f([MUST, "ELSE 'staff' END, id FROM accounts", "ELSE 'staff' END, NULL::text FROM accounts"]),
  "mustend-restriction-nobody": f([MUST, "'staff', account_id FROM call_kind_restrictions", "'staff', NULL::text FROM call_kind_restrictions"]),
  "block-kind": f(["safety/routes.ts", `cause: "blocked", by: me`, `cause: "hangup", by: me`]),
  "block-nobody": f(["safety/routes.ts", `cause: "blocked", by: me`, `cause: "blocked", by: null`]),
  "closing-nobody": f(["auth/replace.ts", `cause: "hangup", by: accountId`, `cause: "hangup", by: null`]),
  "time-lost": f(["calls/routes.ts", `plannedPassed ? "time_up" : "lost"`, `plannedPassed ? "lost" : "lost"`]),
  "hangup-lost": f(["calls/routes.ts", `{ cause: "hangup", by: me, closeRoom: "now" }`, `{ cause: "lost", by: me, closeRoom: "now" }`]),
  "token-ended": f(["rooms/eligibility.ts", `context.precheck === true || row.state === "accepted"`, "true"]),
  "join-ended": f(["rooms/join-check.ts", `let allowed = isParty && decision.eligible && live.state === "accepted" && currentGeneration;`, "let allowed = true;"]),
  "cleanup-not-recorded-later": f(["calls/routes.ts", "await recordRoomCleanup(db, callId);\n  return Boolean", "return Boolean"]),
  "cleanup-not-recorded-now": f(["calls/routes.ts", `if (closeRoom === "now") return queueRoomCleanup(db, deliver, services, callId);`, `if (closeRoom === "now") return false;`]),
  "ended-still-live": f(["talk/facts.ts", "FROM calls WHERE state IN ('ringing','accepted')\n  AND ${who}", "FROM calls WHERE state IN ('ringing','accepted','ended')\n  AND ${who}"]),
  "yes-unjudged": f(["talk/facts.ts", `if (!read.signedIn) return refuse("unauthorized");`, "return undefined;"]),
  "yes-unjudged-and-ended": f(["talk/facts.ts", `if (!read.signedIn) return refuse("unauthorized");`, "return undefined;"],
    [open, `if (plain.status !== "pending" && plain.status !== "accepted") throw notPending();`, ""],
    [open, `if (row.status !== "pending") throw notPending();`, ""]),
};
