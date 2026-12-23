// REVIEW: single breakages, applied in memory while a file loads. No file of the repository is changed.
const loop = "/src/calls/must-end.ts";
const app = "/src/app.ts";
const races = "/src/calls-end-races.test.ts";
export const MUTANTS = {
  oneDirectionBlock: { file: loop, from: " OR (blocker = c.callee AND target = c.caller)", to: "" },
  restrictionAnyKind: { file: loop, from: "\n        AND kind = c.kind AND", to: "\n        AND" },
  restrictionPast: { file: loop, from: " OR restricted_until > clock_timestamp()", to: " OR true" },
  switchMissingRowIsOn: { file: loop, from: "AND NOT EXISTS (SELECT 1 FROM call_kind_switches WHERE kind = c.kind AND enabled)",
    to: "AND EXISTS (SELECT 1 FROM call_kind_switches WHERE kind = c.kind AND NOT enabled)" },
  calleeFirst: { file: loop, from: "x.who = c.caller DESC", to: "x.who = c.callee DESC" },
  listDecides: { file: loop, from: "const found = rows[0];", to: "const found = rows[0] ?? { cause: 'staff', by: null };" },
  noLockTimeout: { file: loop, from: "await db.query(`SET LOCAL lock_timeout = ${LOCK_TIMEOUT_MS}`);", to: "" },
  closeNow: { file: loop, from: 'closeRoom: "later"', to: 'closeRoom: "now"' },
  notLive: { file: loop, from: "lockCall(db, id, undefined, true)", to: "lockCall(db, id)" },
  lockedIsFailure: { file: loop, from: "if (!rowLocked(error)) failure = error;", to: "failure = error;" },
  noCursor: { file: loop, from: "after = rows.length === BATCH ? rows[BATCH - 1]!.id : \"\";", to: "" },
  noStopInLoop: { file: loop, from: "if (stop.aborted) break;", to: "" },
  twoPasses: { file: loop, from: "running ??= pass()", to: "running = pass()" },
  closeDoesNotWait: { file: loop, from: "clearInterval(timer); await running;", to: "clearInterval(timer);" },
  lateStart: { file: app, from: "if (!closeRequested) mustEnd = ", to: "mustEnd = " },
  closeNotAwaited: { file: app, from: "    await mustEndClosed;\n", to: "" },
  // The S5a points: 1103 and 1121, 1122, 1104.
  laterSecond: { file: "/src/calls/end.ts", from: "deliver, fresh, await dbNow(db), closeRoom)", to: "deliver, fresh, await dbNow(db))" },
  defaultCause: { file: "/src/calls/routes.ts", from: 'cause: CallEndKind = "lost"', to: 'cause: CallEndKind = "hangup"' },
  talkOtherSide: { file: "/src/safety/routes.ts", from: "((requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1))", to: "(requester = $2 AND recipient = $1)" },
  talkAll: { file: "/src/safety/routes.ts", from: "((requester = $1 AND recipient = $2) OR (requester = $2 AND recipient = $1))", to: "(requester IN ($1, $2) OR recipient IN ($1, $2))" },
  talkClosedAt: { file: "/src/safety/routes.ts", from: "GREATEST(clock_timestamp(), created_at)", to: "clock_timestamp()" },
  // Not a breakage: counts how the races of the author's test ended.
  countWins: { file: races, from: "    expect(deadlocks).toBe(0);\n  }\n", to: `    expect(deadlocks).toBe(0);
    const how = (await pool.query("SELECT id, state, end_kind FROM calls WHERE id = ANY($1)", [made.map((call) => call.id)])).rows;
    const word = (n: number) => { const r = how.find((x) => x.id === made[n]!.id); return r.end_kind ?? r.state; };
    const tally = (odd: number) => { const t: Record<string, number> = {}; made.forEach((_c, n) => { if (n % 2 === odd) t[word(n)] = (t[word(n)] ?? 0) + 1; }); return JSON.stringify(t); };
    process.stdout.write("WINS " + expect.getState().currentTestName!.split(" > ").at(-1) + " | cause first " + tally(0) + " | cause later " + tally(1) + "\\n");
  }
` },
};
